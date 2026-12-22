import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { expect, photo, test } from "./helpers";

type Photo = Awaited<ReturnType<typeof photo>>;

/** The names in a ZIP, from its list of contents at the end. */
async function zipNames(download: Download): Promise<string[]> {
  const data = await readFile(await download.path());
  const names: string[] = [];
  for (let at = data.indexOf("PK\x01\x02"); at >= 0; at = data.indexOf("PK\x01\x02", at + 46))
    names.push(data.toString("utf8", at + 46, at + 46 + data.readUInt16LE(at + 28)));
  return names;
}

const results = (app: Page) => app.getByRole("list", { name: "Wyniki tego zdjęcia" }).getByRole("button");
const setPhoto = (app: Page, file: Photo) => app.getByTestId("photo").locator("input").setInputFiles(file);
const addPhotos = (app: Page, files: Photo[]) =>
  app.getByLabel("Zdjęcia", { exact: true }).setInputFiles(files);

test("retusz: one mask, two colours, a cutout, and a reload keeps it all", async ({ app }) => {
  const picture = await photo(app, "Łóżko Aria.png");
  await app.goto("/retusz");
  const recolour = app.getByRole("button", { name: "Zmień w masce" });
  await recolour.click();
  await expect(app.getByRole("alert")).toBeVisible(); // nothing to edit yet

  await setPhoto(app, picture);
  await expect(app.getByAltText("przed")).toBeVisible();
  await app.getByRole("button", { name: "łóżko", exact: true }).click();
  await app.getByRole("button", { name: /Zaznacz automatycznie/ }).click();
  await expect(app.getByAltText("maska")).toBeVisible();
  await expect(app).toHaveURL(/\/retusz\/[0-9a-f]+$/);

  await app.getByLabel("albo własny HEX").fill("#336699");
  await recolour.click();
  await expect(app.getByAltText("po edycji")).toBeVisible();
  await app.getByLabel("albo własny HEX").fill("#993333");
  await recolour.click();
  await expect(results(app)).toHaveCount(3); // the mask was made once
  await expect(app.getByRole("button", { name: /#993333/ })).toBeVisible();

  await app.getByRole("button", { name: "Packshot bez tła" }).click();
  await app.getByRole("button", { name: "Wytnij produkt" }).click();
  await expect(app.getByRole("button", { name: "bez tła", exact: true })).toBeVisible();
  await expect(app.getByRole("link", { name: /Pobierz PNG/ })).toBeVisible();

  await app.reload();
  await expect(results(app)).toHaveCount(4);
  await expect(app.getByRole("link", { name: /Pobierz PNG/ })).toBeVisible();
  await app.getByRole("button", { name: /#336699/ }).click();
  await expect(app.getByRole("link", { name: /Pobierz JPG/ })).toBeVisible();
  await app.getByRole("button", { name: "maska", exact: true }).first().click();
  await expect(app.getByAltText("maska")).toBeVisible();
});

test("meli: an own colour with a sample gives a result", async ({ app }) => {
  const bed = await photo(app, "sypialnia.png", 7);
  const sample = await photo(app, "probka.png", 60);
  await app.goto("/meli");
  await setPhoto(app, bed);
  const send = app.getByRole("button", { name: /Zmień kolor drewna/ });
  await send.click();
  await expect(app.getByRole("alert")).toContainText("Wybierz kolor");

  await app.getByLabel("model produktu").fill("Meli 160");
  await app.getByLabel("nazwa / opis koloru").fill("ciepły orzech");
  await app.getByLabel("HEX (opcjonalnie)").fill("#7A4B");
  await send.click();
  await expect(app.getByRole("alert")).toContainText("HEX");
  await app.getByLabel("HEX (opcjonalnie)").fill("#7A4B2A");
  await app.getByRole("button", { name: "Dodaj zdjęcie próbki" }).locator("+ input").setInputFiles(sample);
  await expect(app.getByAltText("próbka 1")).toBeVisible();
  await app.getByRole("button", { name: "kryjący", exact: true }).click();
  await send.click();
  await expect(app.getByAltText("po zmianie koloru")).toBeVisible();
  await expect(app.getByText("ciepły orzech · krycie kryjący 80%")).toBeVisible();
  const href = await app.getByRole("link", { name: /Pobierz JPG/ }).getAttribute("href");
  expect(decodeURIComponent(href ?? "")).toContain("meli-meli-160-cieply-orzech.jpg");

  await app.reload();
  await expect(app.getByAltText("po zmianie koloru")).toBeVisible();
  await expect(app.getByLabel("nazwa / opis koloru")).toHaveValue("ciepły orzech");
});

test("meli: a provider without a key on the server cannot be chosen", async ({ app }) => {
  const system = await (await app.request.get("/api/system")).json();
  const keys = { gemini: true, openrouter: false };
  await app.route("**/api/system", (route) => route.fulfill({ json: { ...system, fake_ai: false, keys } }));
  await app.goto("/meli");
  await expect(app.getByRole("button", { name: "OpenRouter", exact: true })).toBeDisabled();
  await expect(app.getByText(/OpenRouter niedostępny/)).toBeVisible();
});

test("meli batch: four photos, one fails for good, one fails once", async ({ app }) => {
  const once = `[[fail-once:MODEL_OVERLOADED]]${Date.now()}`;
  const files = [
    await photo(app, "a.png", 1),
    await photo(app, `b ${once}.png`, 2),
    await photo(app, "c [[fail:SAFETY_NO_IMAGE]].png", 3),
    await photo(app, "d.png", 4),
  ];
  await app.goto("/meli-batch");
  await addPhotos(app, files);
  const tile = (name: string) => app.getByRole("figure", { name });
  await expect(app.getByRole("figure")).toHaveCount(4);
  await expect(app).toHaveURL(/\/meli-batch\/[0-9a-f]+$/);
  await app.reload(); // the photos are on the server already
  await expect(app.getByRole("figure")).toHaveCount(4);

  await app.getByLabel("model produktu").fill("Meli 160");
  await app.getByLabel("nazwa / opis koloru").fill("biel kredowa");
  await app.getByRole("button", { name: "Wypróbuj na 3" }).click();
  await expect(app.getByTestId("count")).toContainText("2/4 gotowych · 1 z błędem");
  await expect(tile("c [[").getByRole("alert")).toBeVisible();
  await app.getByRole("button", { name: /Zmień kolor na pozostałych \(1\)/ }).click();
  await expect(app.getByTestId("count")).toContainText("3/4 gotowych · 1 z błędem");

  await app.getByRole("button", { name: "ponów nieudane (1)" }).click();
  await expect(tile("c [[").getByRole("alert")).toBeHidden();
  await expect(app.getByTestId("count")).toContainText("1 z błędem");

  await app.getByRole("button", { name: "Akceptuj a.png" }).click();
  await app.getByRole("button", { name: "Powiększ d.png" }).click();
  const zoom = app.getByRole("dialog");
  await zoom.getByRole("button", { name: "Akceptuj" }).click();
  await zoom.getByRole("button", { name: "Zamknij" }).click();
  await app.getByRole("button", { name: /^Odrzuć b / }).click();
  const accepted = app.waitForEvent("download");
  await app.getByRole("button", { name: /Pobierz zaakceptowane \(2\)/ }).click();
  expect((await accepted).suggestedFilename()).toBe("meli-meli-160-biel-kredowa.zip");
  expect((await zipNames(await accepted)).sort()).toEqual(["a-biel-kredowa.jpg", "d-biel-kredowa.jpg"]);
  const all = app.waitForEvent("download");
  await app.getByRole("button", { name: /Pobierz wszystkie \(3\)/ }).click();
  expect(await zipNames(await all)).toHaveLength(3);

  await app.reload();
  await expect(app.getByTestId("count")).toContainText("3/4 gotowych · 1 z błędem · 2 zaakceptowanych");
  await app.goto("/meli-batch");
  await app.getByRole("link", { name: /Meli 160 · biel kredowa/ }).click();
  await expect(app.getByRole("figure")).toHaveCount(4);
});

test("meli batch: pause, go on, cancel, and the rest in a new batch", async ({ app }) => {
  const files: Photo[] = [];
  for (let i = 0; i < 14; i++) files.push(await photo(app, `${i + 1}.png`, 20 + i));
  await app.goto("/meli-batch");
  await app.getByLabel("nazwa / opis koloru").fill("dąb");
  await addPhotos(app, files);
  await expect(app.getByRole("figure")).toHaveCount(14);
  await app.getByRole("button", { name: /Zmień kolor na wszystkich \(14\)/ }).click();
  await app.getByRole("button", { name: "Wstrzymaj" }).click();
  await expect(app.getByRole("button", { name: "Wznów partię" })).toBeVisible();
  await app.getByRole("button", { name: "Anuluj", exact: true }).click();
  await app.getByRole("button", { name: "Anuluj partię" }).click();
  const goOn = app.getByRole("button", { name: /Nowa partia z pozostałych/ });
  await expect(goOn).toBeVisible();
  const old = app.url();
  await goOn.click();
  await expect(app).not.toHaveURL(old);
  await expect(app.getByRole("button", { name: /Zmień kolor na wszystkich/ })).toBeEnabled();
});
