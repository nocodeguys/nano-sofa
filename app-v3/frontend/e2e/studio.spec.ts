import type { Page } from "@playwright/test";
import { expect, photo, test } from "./helpers";

// One person, one order after the other: a running order opens by itself on the next visit.
test.describe.configure({ mode: "default" });

const FAIL_ONCE = "[[fail-once:SAFETY_NO_IMAGE]]";
const tile = (page: Page, name: string) => page.getByRole("figure", { name });
const done = (page: Page) => page.locator('figure[data-status="done"]');

async function open(page: Page, address: string) {
  await page.goto(address);
  await expect(page.locator(".form-foot")).toBeVisible();
}

async function addBasePhoto(page: Page, name = "lozko.png") {
  await page
    .getByTestId("base-photo")
    .locator("input")
    .setInputFiles(await photo(page, name));
  await expect(page.getByTestId("base-photo")).toContainText("900 × 675 px");
}

test("a photo becomes a render that is still there after a reload", async ({ app }) => {
  await open(app, "/");
  await expect(app.getByTestId("drawing")).toBeVisible();
  // without a photo nothing is ordered, and the page says what is missing
  await app.keyboard.press("Control+Enter");
  await expect(app.getByText("Wgraj zdjęcie bazowe (sekcja 02).")).toBeVisible();

  await addBasePhoto(app);
  await app.getByLabel("model produktu").fill("Aria 160");
  await app.keyboard.press("Control+Enter");
  await expect(app.getByTestId("rendering")).toBeVisible();
  await expect(app.getByTestId("result")).toBeVisible({ timeout: 30_000 });
  await expect(app).toHaveURL(/\/\?batch=/);
  await expect(app.getByRole("link", { name: "Pobierz JPG" })).toHaveAttribute("href", /aria-160-greige/);

  await app.reload();
  await expect(app.getByTestId("result")).toBeVisible();
  // the gallery comes from the server too
  await app.goto("/");
  await app.getByRole("navigation", { name: "Twoje ostatnie rendery" }).getByRole("button").first().click();
  await expect(app.getByTestId("result")).toBeVisible();
});

test("a failed render says why and is repeated with one click", async ({ app }) => {
  await open(app, "/");
  await addBasePhoto(app);
  await app.getByLabel("Notatka o materiale").fill(`grube pętelki ${FAIL_ONCE}`);
  await app
    .getByRole("button", { name: /^Generuj wariant/ })
    .first()
    .click();
  const reason = app.getByLabel("Podgląd", { exact: true }).getByRole("alert");
  await expect(reason).toContainText("Model nie zwrócił obrazu", { timeout: 30_000 });
  await reason.getByRole("button", { name: "Ponów" }).click();
  await expect(app.getByTestId("result")).toBeVisible({ timeout: 30_000 });
});

test("three colours: one fails and is repeated alone", async ({ app }) => {
  // the third colour gets a request that fails once
  await app.route("**/api/colour-sets", async (route) => {
    const body = route.request().postDataJSON();
    body.others[1].fields.mat_notes = `trzeci kolor ${FAIL_ONCE}`;
    await route.continue({ postData: JSON.stringify(body) });
  });
  await open(app, "/");
  await addBasePhoto(app);
  await app.getByRole("tab", { name: "Warianty" }).click();
  const panel = app.getByTestId("colours");
  await expect(panel.getByRole("button", { name: "Generuj zestaw" })).toBeDisabled();
  for (const name of ["Cremona 38", "Barrel 39", "Lincoln D 57"])
    await panel.getByRole("button", { name, exact: true }).click();
  await panel.getByRole("button", { name: "Generuj zestaw" }).click();

  await expect(done(app)).toHaveCount(2, { timeout: 40_000 });
  const failed = tile(app, "Lincoln D 57");
  await expect(failed.getByRole("alert")).toContainText("Model nie zwrócił obrazu", { timeout: 30_000 });
  await failed.getByRole("button", { name: "Ponów" }).click();
  await expect(done(app)).toHaveCount(3, { timeout: 30_000 });
  await expect(panel.getByRole("button", { name: "Pobierz 3 (ZIP)" })).toBeVisible();
});

test("a series of 2 photos × 2 colours goes on while the page is closed", async ({ app }) => {
  await open(app, "/");
  await app.getByRole("tab", { name: "Seria" }).click();
  const panel = app.getByTestId("series");
  await app
    .getByTestId("series-photos")
    .setInputFiles([await photo(app, "przod.png", 10), await photo(app, "bok.png", 40)]);
  await expect(panel.getByRole("img", { name: "bok.png" })).toBeVisible();
  for (const name of ["Cremona 38", "Barrel 39"]) {
    await panel.getByRole("button", { name, exact: true }).click();
    await panel.getByRole("button", { name: "+ Dodaj parę" }).click();
  }
  await panel.getByRole("button", { name: /Generuj warianty 2×2 = 4/ }).click();
  await expect(app).toHaveURL(/batch=/);

  await app.goto("/help");
  // back on the plain address the running series opens by itself
  await app.goto("/");
  await expect(app.getByRole("tab", { name: "Seria" })).toHaveAttribute("aria-selected", "true");
  await expect(done(app)).toHaveCount(4, { timeout: 40_000 });
  await expect(panel).toContainText("Wgrane zdjęcie · przod.png");
  await expect(panel).toContainText("Wgrane zdjęcie · bok.png");
});

test("a preset is saved, used, and survives a colour that is gone", async ({ app }) => {
  await open(app, "/");
  const colours = app.locator("#section-03");
  const presets = app.getByLabel("Wczytaj preset");
  await colours.getByRole("button", { name: /^grafitowy/ }).click();
  await app.getByRole("button", { name: "Zapisz bieżące" }).click();
  await app.getByLabel("Nazwa presetu").fill("Grafit");
  await app.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(app.getByText("Zapisano „Grafit”.")).toBeVisible();

  // another preset, with a colour the catalogue no longer has
  await app.evaluate(() => {
    const key = "nano-sofa-v2-presets";
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    const gone = structuredClone(list[0]);
    gone.name = "Stary";
    gone.params.color = "kolor-ktorego-nie-ma";
    localStorage.setItem(key, JSON.stringify([...list, gone]));
  });
  await app.reload();
  await expect(colours.getByRole("button", { name: /^greige/ })).toHaveAttribute("aria-pressed", "true");
  await presets.selectOption("Grafit");
  await expect(colours.getByRole("button", { name: /^grafitowy/ })).toHaveAttribute("aria-pressed", "true");
  await presets.selectOption("Stary");
  await expect(app.getByText(/Nie ma już w katalogu:.*kolor-ktorego-nie-ma/)).toBeVisible();
  await expect(colours.getByRole("button", { name: /^grafitowy/ })).toHaveAttribute("aria-pressed", "true");
});

test("Lab makes a render with its own models", async ({ app }) => {
  await open(app, "/lab");
  await expect(app.getByText("każdy model idzie przez OpenRouter")).toBeVisible();
  await addBasePhoto(app);
  await app.locator("summary", { hasText: "Ustawienia techniczne" }).click();
  await expect(app.getByLabel("model", { exact: true })).toContainText("GPT Image");
  await app
    .getByRole("button", { name: /^Generuj wariant/ })
    .first()
    .click();
  await expect(app.getByTestId("result")).toBeVisible({ timeout: 30_000 });
  await expect(app).toHaveURL(/\/lab\?batch=/);
  await app.reload();
  await expect(app.getByTestId("result")).toBeVisible();
});

test("a double click pays once, and the form waits while the person looks at another page", async ({
  app,
}) => {
  await open(app, "/lab");
  await addBasePhoto(app);
  const product = `Klik ${Date.now()}`;
  await app.getByLabel("model produktu").fill(product);
  await app.getByText("Ustawienia techniczne").click();
  await app.getByLabel("proporcje").selectOption("4:5"); // the server turns it into what the model knows
  const order = app.getByRole("button", { name: /^Generuj wariant/ }).first();
  await order.evaluate((button: HTMLElement) => {
    for (const ms of [0, 90, 250, 500]) setTimeout(() => button.click(), ms);
  });
  await expect(app.getByTestId("result")).toBeVisible({ timeout: 30_000 });

  const answer = await app.request.get("/api/batches?kind=lab&mine=true&limit=20");
  const batches = (await answer.json()) as { id: string; title: string }[];
  const mine = batches.filter((b) => b.title.startsWith(product));
  expect(mine).toHaveLength(1);
  const batch = await (await app.request.get(`/api/batches/${mine[0]?.id}`)).json();
  expect(batch.items[0].steps[0].fields.aspect).toBe("4:5");

  await app.getByRole("link", { name: "Historia" }).click();
  await expect(app).toHaveURL(/\/history/);
  await app.getByRole("link", { name: "Lab", exact: true }).click();
  await expect(app.getByLabel("model produktu")).toHaveValue(product);
  await expect(app.getByTestId("base-photo")).toContainText("900 × 675 px");
});

test("an order waits for the photo that is still being sent", async ({ app }) => {
  await open(app, "/");
  await addBasePhoto(app, "stare.png");
  await app.route("**/api/uploads", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500)); // a big photo on a slow line
    await route.continue();
  });
  await app
    .getByTestId("base-photo")
    .locator("input")
    .setInputFiles(await photo(app, "nowe.png", 200));
  const order = app.locator(".form-foot .foot-gen");
  await expect(order).toBeDisabled();
  await app.keyboard.press("Control+Enter"); // nothing leaves this way either
  const sent = app.waitForRequest("**/api/jobs");
  await order.click(); // possible again when the new photo is there
  expect((await sent).postDataJSON().items[0].name).toBe("nowe.png");
  await expect(app.getByTestId("result")).toBeVisible({ timeout: 30_000 });
});
