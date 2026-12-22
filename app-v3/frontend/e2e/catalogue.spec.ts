import type { Page } from "@playwright/test";
import { expect, photo, test } from "./helpers";

test.use({ admin: true });

const catalogue = async (app: Page) => (await app.request.get("/api/app-config")).json();
const saved = (app: Page) => expect(app.getByText("Szkic zapisany na serwerze.")).toBeVisible();
const tab = (app: Page, name: string) =>
  app.getByRole("navigation", { name: "Części katalogu" }).getByRole("button", { name }).click();

/** Every test starts from the same published catalogue and without a draft. */
test.beforeEach(async ({ app }) => {
  const state = await (await app.request.get("/api/catalogue")).json();
  if (state.revision) await app.request.delete(`/api/catalogue/draft?revision=${state.revision}`);
});

// There is one shared draft, so these tests take turns.
test.describe.configure({ mode: "serial" });

test("change a fabric, add a new one, try it, publish it and take it back", async ({ app }) => {
  test.setTimeout(90_000);
  await app.goto("/admin");
  await expect(app.getByRole("heading", { name: "Tkaniny" })).toBeVisible();

  // An old fabric gets a new text.
  const boucle = app.getByRole("article", { name: "bouclé" });
  await boucle.getByLabel("Opis faktury dla modelu (EN)").fill("Chunky bouclé with loops of 6 mm.");
  await saved(app);

  // A fabric nobody programmed.
  await app.getByRole("button", { name: "+ Dodaj tkaninę" }).click();
  await app.getByLabel("Nazwa", { exact: true }).fill("Wełna Jodełka");
  await expect(app.getByLabel("ID", { exact: true })).toHaveValue("welna-jodelka");
  await app.getByRole("button", { name: "Dodaj", exact: true }).click();
  const wool = app.getByRole("article", { name: "Wełna Jodełka" });
  await expect(wool.getByText("Nazwa dla modelu: pole nie może być puste")).toBeVisible();
  await wool.getByLabel("Krótki opis").fill("tkana, dwa odcienie");
  await wool.getByLabel("Nazwa dla modelu (EN)").fill("herringbone wool upholstery fabric");
  await wool.getByLabel("Opis faktury dla modelu (EN)").fill("Heavy herringbone wool, ribs 5 mm wide.");
  const swatch = wool.getByRole("region", { name: "Wzorzec faktury" });
  await swatch.locator("input[type=file]").setInputFiles(await photo(app, "welna.png", 40));
  await expect(swatch.getByRole("img")).toBeVisible();
  await saved(app);
  expect((await catalogue(app)).catalog.materials).toHaveLength(9);

  // The test: an old fabric is rendered twice, side by side.
  await app.getByRole("button", { name: "Wypróbuj" }).click();
  await app
    .getByTestId("test-photo")
    .locator("input[type=file]")
    .setInputFiles(await photo(app));
  await app.getByRole("button", { name: "bouclé", exact: true }).click();
  await app.getByRole("button", { name: /Zrób próbę · ok\. \$0\.067/ }).click();
  const now = app.getByRole("figure", { name: "Opublikowany" });
  const next = app.getByRole("figure", { name: "Szkic" });
  await expect(now.getByRole("img")).toBeVisible({ timeout: 20_000 });
  await expect(next.getByRole("img")).toBeVisible({ timeout: 20_000 });
  await app.reload();
  await expect(next.getByRole("img")).toBeVisible();
  // The same again costs one render, because the published one is there already.
  await expect(app.getByText("Obecna wersja ma już taki render")).toBeVisible();
  // A new fabric has nothing to compare with.
  await app.getByRole("button", { name: "Wełna Jodełka", exact: true }).click();
  await expect(app.getByText("powstanie tylko render ze szkicu")).toBeVisible();

  // Publish: the changes are listed in words first.
  await app.getByRole("button", { name: "Zobacz zmiany i opublikuj" }).click();
  const dialog = app.getByRole("dialog", { name: "Opublikować zmiany?" });
  await dialog.getByText("bouclé: zmieniony opis faktury").click();
  await expect(dialog.getByText("Chunky bouclé with loops of 6 mm.")).toBeVisible();
  await expect(dialog.getByText("nowa tkanina Wełna Jodełka")).toBeVisible();
  await dialog.getByLabel("Notatka do historii").fill("Jodełka od dostawcy");
  await dialog.getByRole("button", { name: "Opublikuj" }).click();
  await expect(app.getByText("Opublikowano.")).toBeVisible();
  const published = await catalogue(app);
  expect(published.catalog.materials.map((m: { id: string }) => m.id)).toContain("welna-jodelka");
  expect(published.files["material-references/welna-jodelka.jpg"]).toBeTruthy();

  // Undo, and the history knows both.
  await app.getByRole("button", { name: "Cofnij publikację" }).click();
  await expect(app.getByText("Cofnięto publikację.")).toBeVisible();
  expect((await catalogue(app)).catalog.materials).toHaveLength(9);
  await tab(app, "Historia");
  const versions = app.getByRole("article", { name: /^Wersja/ });
  await expect(versions.nth(0)).toContainText("Przywrócono wersję");
  await expect(versions.nth(1)).toContainText("Jodełka od dostawcy");
});

test("a failed test says why and can be repeated", async ({ app }) => {
  await app.goto("/admin");
  const boucle = app.getByRole("article", { name: "bouclé" });
  await boucle.getByLabel("Krótki opis").fill("pętelkowy");
  await saved(app);
  await app.getByRole("button", { name: "Wypróbuj" }).click();
  await app
    .getByTestId("test-photo")
    .locator("input[type=file]")
    .setInputFiles(await photo(app, "[[fail-once:SAFETY_NO_IMAGE]].png", 90));
  await app.getByRole("button", { name: /Zrób próbę/ }).click();
  // The two renders run side by side, so either of them may be the one that fails.
  const sides = app.getByRole("figure", { name: /^(Opublikowany|Szkic)$/ });
  await expect(sides.getByRole("alert")).toHaveCount(1);
  await expect(sides.getByRole("img")).toHaveCount(1);
  await sides.getByRole("button", { name: "Ponów" }).click();
  await expect(sides.getByRole("img")).toHaveCount(2);
  await expect(sides.getByRole("alert")).toHaveCount(0);
});

test("a change made by somebody else in the meantime is not lost", async ({ app, context }) => {
  await app.goto("/admin?widok=kolekcje");
  const velutto = app.getByRole("article", { name: "Kolekcja Velutto" });
  await expect(velutto).toBeVisible();
  const other = await context.newPage();
  await other.goto("/admin?widok=kolory");
  await other.getByRole("article").first().getByLabel("Nazwa po polsku").fill("perła Oli");
  await saved(other);

  await velutto.getByLabel("Opis / notatka").fill("Opis Jana");
  await expect(app.getByText("Szkic zmienił się w międzyczasie")).toBeVisible();
  await expect(velutto.getByLabel("Opis / notatka")).toHaveValue("Opis Jana");
  await app.getByRole("button", { name: "Dołącz moje zmiany" }).click();
  await saved(app);
  const { payload } = await (await app.request.get("/api/catalogue")).json();
  expect(payload.catalog.colors[0].name_pl).toBe("perła Oli");
  expect(payload.catalog.collections[0].description_pl).toBe("Opis Jana");
  await other.close();
});

test("a mistake stops publishing and leads to the field", async ({ app }) => {
  await app.goto("/admin?widok=tla");
  const grey = app.getByRole("article", { name: "Cyklorama szara" });
  await grey.getByRole("button").first().click();
  await grey.getByLabel("HEX", { exact: true }).fill("szary");
  await expect(app.getByText("Do poprawy przed publikacją: 1.")).toBeVisible();
  await tab(app, "Tkaniny");
  await app.getByRole("button", { name: "Zobacz zmiany i opublikuj" }).click();
  const dialog = app.getByRole("dialog", { name: "Opublikować zmiany?" });
  await expect(dialog.getByRole("button", { name: "Opublikuj" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Tło Cyklorama szara" }).click();
  await expect(grey.getByText("kolor musi mieć format #RRGGBB")).toBeInViewport();

  await app.getByRole("button", { name: "Odrzuć zmiany" }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Odrzuć zmiany" }).click();
  await expect(app.getByText("szkic nie ma zmian")).toBeVisible();
  await expect(grey.getByLabel("HEX", { exact: true })).toHaveValue("#DCDCDC");
});

test("the catalogue can be downloaded", async ({ app }) => {
  await app.goto("/admin");
  const download = app.waitForEvent("download");
  await app.getByRole("link", { name: "Pobierz kopię" }).click();
  expect((await download).suggestedFilename()).toMatch(/^nano-sofa-katalog-\d+\.zip$/);
});
