import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, photo, test } from "./helpers";

const tiles = (page: Page) => page.getByTestId("tile");
const tile = (page: Page, name: string) => page.getByRole("figure", { name, exact: true });
const step = (page: Page, name: string) => page.getByRole("region", { name });
const files = (page: Page) => page.getByLabel("Zdjęcia", { exact: true });
const view = (page: Page, name: string, count: number) =>
  expect(page.getByRole("button", { name: `${name} ${count}`, exact: true })).toBeVisible();

async function photos(page: Page, names: string[]) {
  const made = [];
  for (const [i, name] of names.entries()) made.push(await photo(page, name, i * 12));
  return made;
}

/** A folder on the disk, chosen the way a person does it. */
async function folder(page: Page, names: string[]): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "packshoty-"));
  for (const p of await photos(page, names)) await writeFile(join(path, p.name), p.buffer);
  return path;
}

async function zipNames(page: Page, link: Locator): Promise<string[]> {
  const waiting = page.waitForEvent("download");
  await link.click();
  const bytes = await readFile(await (await waiting).path());
  const names: string[] = [];
  // the list of files at the end of a ZIP
  for (let at = bytes.indexOf("PK\x01\x02"); at >= 0; at = bytes.indexOf("PK\x01\x02", at + 46))
    names.push(bytes.toString("utf8", at + 46, at + 46 + bytes.readUInt16LE(at + 28)));
  return names.sort();
}

test("a folder: masks on three, the rest, a background, one redo, four accepted, a ZIP", async ({ app }) => {
  const path = await folder(app, ["a1.png", "a2.png", "a3.png", "a4.png", "a5.png"]);
  await app.goto("/meli-scene");
  await app.getByLabel("Folder ze zdjęciami").setInputFiles(path);
  await expect(tiles(app)).toHaveCount(5);
  await expect(app).toHaveURL(/meli-scene\/\w+/);

  const masks = step(app, "Zdjęcia i maski");
  await expect(masks.getByText(/^5 zdjęć × ~\$0\.03 = ~\$0\.17$/)).toBeVisible();
  await masks.getByRole("button", { name: /Wypróbuj na 3/ }).click();
  await view(app, "maska", 3);
  await masks.getByRole("button", { name: /Zrób resztę \(2\)/ }).click();
  await app.reload(); // in the middle of the work
  await expect(tiles(app)).toHaveCount(5);
  await view(app, "maska", 5);

  const background = step(app, "Tło");
  await background.getByRole("button", { name: /Zastosuj tło/ }).click();
  await expect(background.getByRole("alert")).toContainText("zdjęcie tła");
  await app
    .getByTestId("background")
    .locator("input")
    .setInputFiles(await photo(app, "pokój.png", 90));
  await expect(app.getByRole("img", { name: "Podgląd ustawienia łóżka" })).toHaveAttribute("data-ready", "");
  await app.getByLabel("lewo / prawo").fill("0.4");
  await background.getByRole("button", { name: /Zastosuj tło \(5\)/ }).click();
  await view(app, "tło", 5);
  await app.reload();
  await expect(app.getByLabel("lewo / prawo")).toHaveValue("0.4");

  await tile(app, "a2.png").getByRole("button", { name: "Zrób ponownie" }).click();
  await view(app, "tło", 4);
  await view(app, "tło", 5);

  // the review, from the keyboard; a slow line must not leave the last one out of the ZIP
  await app.route("**/api/batches/*/items/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await app.getByRole("button", { name: "Otwórz a1.png" }).click();
  for (const key of ["a", "a", "r", "a", "a"]) {
    const before = await app.getByRole("dialog").getAttribute("aria-label");
    await app.keyboard.press(key);
    if (before !== "a5-tlo.jpg")
      await expect(app.getByRole("dialog")).not.toHaveAttribute("aria-label", before ?? "");
  }
  await app.keyboard.press("Escape");
  await view(app, "zaakceptowane", 4);
  await view(app, "odrzucone", 1);
  expect(await zipNames(app, app.getByRole("link", { name: /Zaakceptowane \(4\)/ }))).toEqual([
    "a1-tlo.jpg",
    "a2-tlo.jpg",
    "a4-tlo.jpg",
    "a5-tlo.jpg",
  ]);
});

test("one photo fails with its reason, the others finish", async ({ app }) => {
  await app.goto("/meli-scene");
  const bad = "b2 [[fail:SAFETY_NO_IMAGE]].png";
  const heic = { name: "z telefonu.heic", mimeType: "image/heic", buffer: Buffer.from("x") };
  await files(app).setInputFiles([...(await photos(app, ["b1.png", bad, "b3.png"])), heic]);
  await expect(tiles(app)).toHaveCount(3);
  await expect(app.getByText("Pominięto 1 plik — działają tylko JPG, PNG i WEBP.")).toBeVisible();
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await view(app, "maska", 2);
  await expect(tile(app, bad)).toContainText("Model nie zwrócił obrazu");
  await expect(tile(app, bad).getByRole("button", { name: "Ponów" })).toBeVisible();
  await app.getByRole("button", { name: "nieudane 1" }).click();
  await expect(tiles(app)).toHaveCount(1);
  // the next step takes the good ones and says that one is left out
  await expect(step(app, "Tło")).toContainText("1 zdjęcie bez gotowej maski");
});

test("no credit: the batch pauses itself, says why, and goes on after the click", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["c1 [[fail-once:CREDITS_DEPLETED]].png", "c2.png"]));
  await expect(tiles(app)).toHaveCount(2);
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await expect(app.getByRole("alert")).toContainText("Partia zatrzymała się sama");
  await expect(app.getByRole("alert")).toContainText("środki");
  await app.getByRole("button", { name: "Wznów" }).click();
  await view(app, "maska", 2);
  await expect(app.getByRole("alert")).toHaveCount(0);
});

test("an answer that was on its way during a click does not bring the old state back", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["s1.png", "s2.png", "s3.png", "s4.png", "s5.png"]));
  await expect(tiles(app)).toHaveCount(5);
  let resumed: () => void = () => undefined;
  const click = new Promise<void>((done) => {
    resumed = done;
  });
  let paused = false;
  let late = false;
  await app.route("**/api/batches/*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const batch = await response.json();
    // "paused, nothing running", or "nothing new" since the page knew exactly that
    if (paused && !late && (batch.unchanged || !batch.step_counts.running)) {
      late = true;
      await click;
      await new Promise((done) => setTimeout(done, 500));
    }
    await route.fulfill({ response });
  });
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await app.getByRole("button", { name: "Wstrzymaj" }).click();
  await expect(app.getByRole("alert")).toContainText("Partia wstrzymana");
  paused = true;
  await expect.poll(() => late, { timeout: 25_000 }).toBe(true); // an idle batch is asked for every 15 s
  await app.getByRole("button", { name: "Wznów" }).click();
  resumed();
  await app.waitForTimeout(1000);
  await expect(app.getByRole("alert")).toHaveCount(0, { timeout: 100 });
  await view(app, "maska", 5);
  await app.unrouteAll({ behavior: "ignoreErrors" });
});

test("a passing trouble of the model is tried again without a click", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["r1 [[fail-once:MODEL_OVERLOADED]].png", "r2.png"]));
  await expect(tiles(app)).toHaveCount(2);
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await view(app, "maska", 2);
  await expect(app.getByRole("button", { name: "Ponów" })).toHaveCount(0);
});

test("the tab closes while sending: sent photos stay, the same folder sends the rest", async ({ app }) => {
  const names = ["d1.png", "d2.png", "d3.png", "d4.png", "d5.png"];
  const all = await photos(app, names);
  await app.goto("/meli-scene");
  let sent = 0;
  await app.route("**/api/uploads", (route) => (++sent > 2 ? undefined : route.continue())); // the rest hangs
  await files(app).setInputFiles(all);
  await expect(tiles(app)).toHaveCount(2);
  await expect(app.getByText(/Wysyłam zdjęcia: 2 z 5/)).toBeVisible();
  const address = app.url();
  await app.unroute("**/api/uploads");
  await app.goto("about:blank");
  await app.goto(address);
  await expect(tiles(app)).toHaveCount(2);
  await files(app).setInputFiles(all);
  await expect(tiles(app)).toHaveCount(5);
  await expect(app.getByText(/2 zdjęcia są już w partii/)).toBeVisible();
});

test("an own mask and an own place; a new mask puts the background out of date", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["e1.png", "e2.png"]));
  await expect(tiles(app)).toHaveCount(2);
  await app.getByRole("button", { name: /^maska/ }).click();
  const mask = await app.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 675;
    const c = canvas.getContext("2d") as CanvasRenderingContext2D;
    c.fillRect(0, 0, 900, 675);
    c.fillStyle = "#fff";
    c.fillRect(180, 180, 540, 340);
    return canvas.toDataURL("image/png").split(",")[1] as string;
  });
  const own = { name: "maska.png", mimeType: "image/png", buffer: Buffer.from(mask, "base64") };
  for (const [i, name] of ["e1.png", "e2.png"].entries()) {
    const chooser = app.waitForEvent("filechooser");
    await tile(app, name).getByRole("button", { name: "Wgraj własną maskę" }).click();
    await (await chooser).setFiles(own);
    await view(app, "maska", i + 1);
  }
  await app
    .getByTestId("background")
    .locator("input")
    .setInputFiles(await photo(app, "pokoj.png", 90));
  await step(app, "Tło")
    .getByRole("button", { name: /Zastosuj tło \(2\)/ })
    .click();
  await view(app, "tło", 2);

  await tile(app, "e1.png").getByRole("button", { name: "Własne ustawienie" }).click();
  await app.getByRole("dialog").getByLabel("lewo / prawo").fill("0.35");
  await app
    .getByRole("dialog")
    .getByRole("button", { name: /Zapisz i zrób tło/ })
    .click();
  await expect(app.getByRole("dialog")).toHaveCount(0);
  await expect(tile(app, "e1.png")).toContainText("własne ustawienie łóżka");
  await view(app, "tło", 2);
  await app.getByLabel("lewo / prawo").fill("0.6"); // for all but the one with its own place
  await expect(tile(app, "e2.png")).toContainText("zrobione przy innych ustawieniach");
  await expect(tile(app, "e1.png")).not.toContainText("zrobione przy innych ustawieniach");

  await app.getByRole("button", { name: /^maska/ }).click();
  await tile(app, "e1.png").getByRole("button", { name: "Zrób ponownie" }).click();
  await view(app, "tło", 1);
  await app.getByRole("button", { name: "tło 1", exact: true }).click();
  await expect(tile(app, "e1.png")).toContainText("wcześniejszy krok zmieniono");
});

test("the beds stand as on a pattern photo, and automatically again", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["g1.png"]));
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await view(app, "maska", 1);
  await app
    .getByTestId("background")
    .locator("input")
    .setInputFiles(await photo(app, "pokoj.png", 90));
  const floor = app.getByLabel("linia podłogi");
  await expect(floor).toBeVisible();
  const automatic = await floor.inputValue();
  await app
    .getByTestId("pattern")
    .locator("input")
    .setInputFiles(await photo(app, "wzor.png", 40));
  await app.getByRole("button", { name: /ustaw jak na wzorze/ }).click();
  // on the drawn photo the bed ends at 520 of 675 px
  await expect.poll(async () => Math.abs(Number(await floor.inputValue()) - 520 / 675)).toBeLessThan(0.02);
  await app.getByRole("button", { name: "ustaw automatycznie" }).click();
  await expect(floor).toHaveValue(automatic);
});

test("filling with separate photos, then renaming and deleting the batch", async ({ app }) => {
  await app.goto("/meli-scene");
  await files(app).setInputFiles(await photos(app, ["f1.png"]));
  await step(app, "Zdjęcia i maski")
    .getByRole("button", { name: /Zaznacz maski/ })
    .click();
  await view(app, "maska", 1);
  const fill = step(app, "Wypełnienie łóżek");
  await fill.getByRole("button", { name: "osobne zdjęcia" }).click();
  await app
    .getByTestId("layout-bedding")
    .locator("input")
    .setInputFiles(await photo(app, "posciel.png", 50));
  await expect(fill.getByLabel("pościel", { exact: true })).toBeChecked();
  await fill.getByRole("button", { name: /Wypełnij łóżka/ }).click();
  await view(app, "wypełnienie", 1);

  const title = `Do usunięcia ${Date.now()}`;
  await app.getByLabel("Nazwa partii").fill(title);
  await app.getByLabel("Nazwa partii").press("Enter");
  await app.getByRole("link", { name: "← partie" }).click();
  const row = app.getByRole("listitem").filter({ hasText: title });
  await row.getByRole("button", { name: "Usuń" }).click();
  await expect(app.getByRole("dialog")).toContainText("1 zdjęcie oraz wszystkie maski, tła i wypełnienia");
  await app.getByRole("button", { name: "Usuń partię" }).click();
  await expect(row).toHaveCount(0);
});
