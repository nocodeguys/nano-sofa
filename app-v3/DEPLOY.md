# How to put the new app on a server with Coolify

For Coolify **version 4.1.2 or newer**. Look at the version in your Coolify first and update it if
it is older: versions before 4.1.2 have known security holes, and versions before 4.1.0 cannot
give the worker time to finish a film. Plan about two hours. The old site is **not touched** by any
step except the last one (15), and that one is your choice.

You will create three things in one Coolify project:

| Name | What it is | Memory limit |
|---|---|---|
| `nano-db` | PostgreSQL: people, orders, history, costs | 512 MB |
| `nano-web` | the pages | 1 GB |
| `nano-worker` | makes the photos, cleans up at night | 4 GB |

`nano-web` and `nano-worker` are built from the same code. They share one folder on
the server, `/data/nano-sofa`, where all photos are.

**About the names of buttons.** They come from the Coolify documentation of December
2026. Your version may use slightly different words. A **[?]** means: I could not
confirm this detail, so look twice. Nobody has tried this guide on a real Coolify yet. The image
itself is tried on GitHub after every push: it is built, web and worker start together on an empty
database, and they make a pretend photo.

**Undo.** Each step says how to go back. Until step 15 people use the old site, so you
can stop at any point and nothing is lost.

---

## 1. Check the server

Open a terminal on the new server (`ssh root@NEW-SERVER`):

```bash
free -h        # look at "available"
df -h /        # look at "Avail"
nproc          # number of processors
```

You need **6 GB of free memory** and **40 GB of free disk** (20 GB is enough to try it).
Two processors work, four are better.

Only 5 GB free? Set `BATCH_CONCURRENCY=1` and `SINGLE_CONCURRENCY=1` in step 5 and give the
worker `3g` in step 7. It works, only slower. Do not go below 3 GB: a worker without memory is
killed in the middle of a photo that you already paid for.

(Measured with pretend 4K photos made from 24-megapixel originals: 2.5 GB with the normal
settings, 2.1 GB with one at a time. Real 4K photos are bigger, so leave some room.)

## 2. Point the new address to the server

At the company where you manage your domain, add a DNS record:

| Type | Name | Value |
|---|---|---|
| A | `new-sofa` | the IP address of the **new** server |

(for the address `new-sofa.testonix.pl`)

**It worked when** `ping new-sofa.testonix.pl` shows the IP address of the new server. This
can take from a few minutes to some hours. You can go on with steps 3 to 5 meanwhile.

**Undo:** delete the record.

## 3. Create the database

1. Coolify → **Projects** → **Add** → name `nano-sofa` → open it.
2. **New** → **Databases** → **PostgreSQL** → choose version **16**. (Coolify may
   suggest a newer one. The app is tested with 16.)
3. Name: `nano-db`. Do **not** switch on "Make it publicly available".
4. **Resource Limits** → Maximum Memory Limit `512m` → **Save**.
5. **Start**.
   The normal settings of PostgreSQL are enough: the app opens about 20 connections, at
   the most about 75, and PostgreSQL allows 100.
6. On the **General** page copy the **internal** URL. It looks like
   `postgres://postgres:long-password@abc123:5432/postgres`. You need it in step 5.

**It worked when** the status is green: *Running (healthy)*.

**Undo:** delete `nano-db`.

## 4. Create the web app

1. In the same project and on the **same server**: **New** → **Public Repository**.
2. Repository URL: `https://github.com/nocodeguys/nano-sofa` → **Check repository**.
3. **Branch**: the branch that has the folder `app-v3` (in December 2026:
   `claude/focused-euler-fy3ycl`). Do not use `main` before the new app is there.

   > Do not merge into `main` just for this guide. Every push to `main` also builds the
   > **old** app again, and the old site updates itself a few minutes later.
4. **Build Pack**: `Dockerfile`.
5. **Base Directory**: `/`   **Dockerfile Location**: `/app-v3/Dockerfile`
6. **Port** (or **Ports Exposes**): `8000`
7. Name it `nano-web`.
8. **Domains**: `https://new-sofa.testonix.pl` (with `https://`).
9. **Save**. Do **not** deploy yet.

**Undo:** delete `nano-web`.

## 5. Environment variables

1. Open `nano-web` → **Environment Variables** → **Developer view**.
2. Paste the text of [`.env.example`](.env.example).
3. Fill in the values:

| Name | What to write | Secret |
|---|---|---|
| `APP_ROLE` | `web` here, `worker` in step 7 | no |
| `DATABASE_URL` | the internal URL from step 3 | **yes** |
| `ADMIN_EMAIL` | your e-mail; you log in with it | no |
| `ADMIN_PASSWORD` | a new password, at least 10 characters | **yes** |
| `FAKE_AI` | `1` for now: pretend photos, no cost | no |
| `GEMINI_API_KEY` | your Google AI Studio key | **yes** |
| `OPENROUTER_API_KEY` | your OpenRouter key, if you have one | **yes** |
| `OPENAI_API_KEY` | your OpenAI key, if you have one | **yes** |
| `BACKUP_S3_…` | leave empty until step 11 | the two keys: **yes** |
| all others | leave them as they are | no |

4. **Save**.
5. Look at the secret ones in the normal view: "available at build time" must be **off**.
   The lines `# coolify: …` in the text do that in a new Coolify. In an older one, switch
   it off by hand.

Both apps get the **same** variables. Only `APP_ROLE` is different.

**Undo:** delete the variables.

## 6. Folder, memory and health check of the web app

Still in `nano-web`:

1. **Configuration** → **Persistent Storage** → **Add** → **Directory Mount**
   - Source Directory: `/data/nano-sofa`
   - Destination Directory: `/data`
2. **Resource Limits** → Maximum Memory Limit: `1g`
3. **Healthcheck**: switch it **off**. The app brings its own check, and Coolify uses that
   one. (If you want Coolify's own: path `/healthz`, port `8000`.)
4. **Save**, then **Deploy**. The first build takes 5 to 10 minutes.

> **Careful, later:** deleting this Directory Mount in Coolify can delete the folder
> **with all photos** (the documentation says so). Never delete it without a copy of
> `/data/nano-sofa`. When you delete an app, untick every option about volumes and files.

**It worked when**

- the status is *Running (healthy)*,
- `https://new-sofa.testonix.pl/healthz` shows `{"ok":true,…}`,
- `https://new-sofa.testonix.pl` shows the login page with a lock in the address bar.

**Undo:** **Stop**.

## 7. Create the worker

Repeat steps 4, 5 and 6 with these differences:

| | `nano-worker` |
|---|---|
| Name | `nano-worker` |
| Domains | **empty**. Delete the address that Coolify suggests. |
| `APP_ROLE` | `worker` |
| Directory Mount | exactly the same: `/data/nano-sofa` → `/data` |
| Maximum Memory Limit | `4g` |
| **Advanced** → **Operations** → **Stop Grace Period (seconds)** | `660` (the normal value is 30) |

**Why 660 seconds?** When you deploy, the old worker first finishes the photos and films it is
making. A film can take 10 minutes. With a shorter time Coolify stops it in the middle: the
photo or film is made again, and **you pay twice**. If your Coolify has no such field, deploy
only when the top bar of the app does not say **„w toku”** (in progress).

Then **Deploy**.

**It worked when** the status is *Running (healthy)* (after about one minute) and the log ends
with `worker is ready`.

**Undo:** **Stop**. The pages keep working, but no photos are made.

## 8. First login

1. Open `https://new-sofa.testonix.pl` and log in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
2. Click your name (top right) → **Konto i zespół**.
3. Part **Serwer**: „Serwer zdjęć” must say **działa**, and „Dysk” **w porządku**.
4. Change your password there. The one in Coolify is not used any more after this.
5. Add the other people: **Dodaj osobę**. The app shows a starting password **once**. Give it
   to the person yourself; the app sends no e-mails.

„Serwer zdjęć” says **inny folder**? Then the Source Directory is not the same in both apps. Go
back to step 6.

## 9. A pretend photo, then a real one

1. **Zdjęcia** → choose a product photo → generate. After some seconds you see a *drawn* sofa.
   The top bar says „tryb próbny”. This proves that all parts work together.
   (Pretend photos also count in **Historia → Koszty**, a few cents each. Make only one or two.)
2. In Coolify delete the variable `FAKE_AI` in **both** apps → **Restart** both.
3. Generate one real photo with 1K. It costs a few cents. Compare it with the old site.

**It worked when** „tryb próbny” is gone and the photo is real.

**Undo:** add `FAKE_AI=1` in both apps again → **Restart**.

## 10. Copy of the database every night

The database holds people, history and costs. Coolify copies it; the app does not.

1. Coolify → **S3 Storages** → **Add**: endpoint, bucket, access key and secret key of your
   storage (Cloudflare R2, Hetzner or Backblaze) → **Validate**.
2. `nano-db` → **Backups** → **Add**
   - Frequency: `0 4 * * *` (every night at four, in the time of the server; the worker
     copies the photos before that, so both copies fit together)
   - switch on **S3** and choose the storage
   - keep the last 14
3. Click **Backup now** once.

**It worked when** the list shows a green *Success* and the file is in your storage.

**Bring it back:** `nano-db` → **Backups** → **Import**. Try this once on a second, empty
database. A backup that nobody has tried is only a hope.

## 11. Copy of the photos

Every night the worker can copy photos to the same storage. They are normal files with
readable names, so you can open them without this app.

| Copied | **Not** copied |
|---|---|
| every photo you uploaded | rejected photos |
| every finished photo and film, also the ones from the old app | photos that were made again (only the newest is copied) |
| fabric and scene photos of the catalogue | masks, middle steps, tests of the catalogue |

1. Make a **private** bucket and a key that may read **and** write.
2. Fill in the variables in **both** apps:

| | Cloudflare R2 | Hetzner | Backblaze |
|---|---|---|---|
| `BACKUP_S3_ENDPOINT` | `https://ACCOUNT-ID.r2.cloudflarestorage.com` | `https://fsn1.your-objectstorage.com` | the "Endpoint" of the bucket |
| `BACKUP_S3_REGION` | `auto` | `fsn1` | the part after `s3.` in the endpoint |
| `BACKUP_S3_BUCKET` | name of the bucket | name | name |
| `BACKUP_S3_ACCESS_KEY` and `…_SECRET_KEY` | from the API token | from the credentials | "keyID" and "applicationKey" |

3. **Restart** both apps.
4. `nano-worker` → **Terminal** → connect → type:

```bash
python -m nano.backup --check     # must say OK
python -m nano.backup             # copy everything now; or wait for the night
```

**It worked when** the first line says `OK`, and **Konto i zespół** says „Kopia zdjęć:
zrobiona” after the copy. A problem is shown there too, with the reason.

**Bring lost photos back** (first bring back the database, step 10):
`python -m nano.backup --restore`

**Undo:** empty the variables. The files in the storage stay.

## 12. Bring the photos of the old site

These commands only **read** on the old server.

**a) On the old server** (`ssh root@OLD-SERVER`), find the app and its folder:

```bash
docker ps --format '{{.Names}}   {{.Image}}'
docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}' NAME
```

`NAME` is the name of the line with `nano-sofa`. In the answer, the path **before**
`-> /app/outputs` is the folder. See how big it is: `du -sh THAT-FOLDER`

**b) On the new server** (`ssh root@NEW-SERVER`), check with `df -h /` that **twice** that size
is free, then copy. Mind the `/` at the end of both paths:

```bash
mkdir -p /data/nano-sofa/import/outputs
rsync -av --chmod=D755,F644 root@OLD-SERVER:THAT-FOLDER/ /data/nano-sofa/import/outputs/
ssh root@OLD-SERVER "docker exec NAME cat /app/app/state/costs.db" > /data/nano-sofa/import/costs.db
```

It asks for the password of the old server. If the copy stops, run the same line again; it goes
on where it stopped. The last line brings the list of costs. If it fails, go on without it:
prices are then estimated.

**c) In Coolify**: `nano-worker` → **Terminal** → first a rehearsal:

```bash
python -m nano.import_old /data/import/outputs --costs /data/import/costs.db --dry-run
```

It writes nothing and says how many photos it found, and which files are broken. Then do it:

```bash
python -m nano.import_old /data/import/outputs --costs /data/import/costs.db
```

Leave the page open until it says `Imported`. If the window closes, run the line again. A photo
never comes in twice.

**It worked when** **Historia** shows the old photos with their old dates.

The catalogue of the old site comes along when it is different. If somebody already changed the
catalogue in the new app, the import leaves it alone and says so.

**d) Clean up**, some days later, on the new server. Check the path before you press Enter:

```bash
rm -r /data/nano-sofa/import
```

## 13. New versions of the app

A push to GitHub does **not** change your server by itself. You decide when.

1. Look at the top bar: nothing „w toku” is best.
2. `nano-web` → **Deploy** (or **Redeploy**).
3. When it is green: `nano-worker` → **Deploy**. This can take up to 11 minutes, because the
   old worker finishes its photos first. For a short time both run.
4. **Konto i zespół** → „Wersja” must say **zgodna**.

Keep automatic deployment **off** (**Advanced** → Auto Deploy). A photo app for a small team
should not restart in the middle of a big batch because somebody pushed a small change.

**Go back to the version before:** `nano-web` → **Rollback** → choose the former image → do the
same for `nano-worker`. This changes the program, not the data. If the new version changed the
database and the old one does not start, bring the database back from last night (step 10).
Photos made since then stay in the folder, but the history does not know them.

## 14. Work side by side

Use both sites for a week or two. Compare photos, costs and speed. Every site keeps its own
photos. Before you switch, run step 12 again: it brings only the new ones.

**Presets** (saved settings on the page Zdjęcia) are kept in each person's browser, so nobody can
copy them for you. Old site: **Presety** → **Eksport**. New app: **Presety** → **Import**, with the
same file. After step 15 this happens by itself, because the address is the same again.

## 15. Switch the old address (optional, the only step that changes the old site's address)

1. One day before: set the **TTL** of the old DNS record to 300 seconds.
2. Write down the old IP address.
3. `nano-web` → **Domains**: `https://new-sofa.testonix.pl,https://OLD-ADDRESS` → **Save** → **Deploy**.
4. DNS: change the A record of the old address to the IP address of the **new** server.
5. Wait 10 minutes, open the old address and log in.

Leave the old server running for a month.

**Undo:** put the old IP address back in DNS. After some minutes everybody is on the old site.

---

## What happens by itself every night

| Polish time (winter / summer) | What |
|---|---|
| 2:40 / 3:40 | Removes files that are not needed: masks, rejected and replaced photos after 30 days, test photos of the catalogue after 7 days, uploads nobody used |
| 3:20 / 4:20 | Copies new photos to the storage (when step 11 is done) |

Uploaded originals, accepted photos and photos nobody has judged stay until you delete their
batch. History and costs always stay.

See what the next night would remove: `python -m nano.cleanup --dry-run` in the Terminal.

## When something is wrong

| You see | What to do |
|---|---|
| Log: `CANNOT START: …` | The rest of the line says what is missing. Correct it → **Restart**. |
| `no folder of the server is mounted at /data` | Step 6, point 1 is missing in this app. |
| `the database does not answer` | Is `nano-db` green? Is it the **internal** URL? Are all three on the same server and in the same project? |
| The page says "No available server" or 404 | The app is not healthy yet, or the Port is not `8000`. Wait two minutes, then read the log. |
| No lock in the address bar | DNS does not point here yet (step 2), or the ports 80 and 443 are closed in the firewall. Correct it → **Redeploy**. |
| Top bar: „serwer zdjęć nie działa” | `nano-worker` is stopped or not healthy. Read its log. |
| Top bar: „serwer zdjęć ma inny folder” | The Source Directory is not the same in both apps (step 6). |
| The worker restarts again and again, and the log just ends | Too little memory. Give it a higher limit, or set `BATCH_CONCURRENCY=1` and `SINGLE_CONCURRENCY=1`. |
| A batch is paused | The message says why: mostly a wrong key, no credit, or less than 500 MB free on the disk. Correct it, then resume the batch on its page. |
| Top bar: „dysk zajęty w …%” | Delete old batches in **Historia**, or make the disk bigger. Old Docker images: Coolify → server → **Docker Cleanup**. |
| Forgot a password | An administrator gives a new one: **Konto i zespół** → **Nowe hasło**. |
| The only administrator forgot the password | `nano-web` → Terminal → see below. |

```bash
python -m nano.reset_password YOUR-EMAIL
```

## Not confirmed

I could read the Coolify documentation only through a search engine. Please look twice at these
points, and correct the guide when you know better:

- whether deleting a whole app also deletes the shared folder (assume **yes**; deleting the
  Directory Mount itself can),
- whether the dashboard's Healthcheck is on or off at the beginning,
- whether the memory limit accepts `4g` or wants another form, such as `4096m`,
- the exact names of the buttons in your version.
