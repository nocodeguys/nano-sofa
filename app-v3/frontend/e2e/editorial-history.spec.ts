import { expect, photo, test } from "./helpers";

/** Every test names its own renders, so the tests do not see each other's. */
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 8)}`;

async function makeEditorial(
  app: import("@playwright/test").Page,
  prompt: string,
  light = "brak",
  moodboard?: string,
) {
  await app.goto("/editorial");
  const fresh = app.getByRole("navigation", { name: "Ostatnie" }).getByRole("link", { name: "Nowy" });
  if (app.url().includes("/editorial/")) await fresh.click();
  if (moodboard) {
    await app.getByLabel("Moodboard", { exact: true }).setInputFiles(await photo(app, moodboard, 40));
    await expect(app.getByRole("img", { name: moodboard })).toBeVisible();
  }
  await app.getByLabel("Opis zdjęcia").fill(prompt);
  await app.getByRole("group", { name: "światło" }).getByRole("button", { name: light }).click();
  await app.getByRole("button", { name: /Generuj kadr/ }).click();
  await expect(app).toHaveURL(/\/editorial\/.+/);
  await expect(app.getByRole("img", { name: "wygenerowany kadr" })).toBeVisible();
}

test("an editorial picture with a moodboard is still there after a reload", async ({ app }) => {
  const prompt = unique("Sypialnia w lesie");
  await makeEditorial(app, prompt, "brak", "nastroj.png");
  await expect(app.getByRole("link", { name: /Pobierz JPG/ })).toBeVisible();
  await app.reload();
  await expect(app.getByRole("img", { name: "wygenerowany kadr" })).toBeVisible();
  await expect(app.getByLabel("Opis zdjęcia")).toHaveValue(prompt);
  await expect(app.getByRole("img", { name: "nastroj.png" })).toBeVisible();

  // the settings of an older picture go back into the form
  await app.getByLabel("Opis zdjęcia").fill("coś innego");
  await app.getByRole("button", { name: /Użyj tych ustawień/ }).click();
  await expect(app.getByLabel("Opis zdjęcia")).toHaveValue(prompt);

  // a new visit starts afresh: nothing of this order may go out with the next one
  await app.goto("/editorial");
  await expect(app.getByLabel("Opis zdjęcia")).toHaveValue("");
  await expect(app.getByRole("img", { name: "nastroj.png" })).toBeHidden();
});

test("a failed picture says why and can be tried again", async ({ app }) => {
  await app.goto("/editorial");
  await app.getByLabel("Opis zdjęcia").fill(unique("Odmowa [[fail:SAFETY_NO_IMAGE]]"));
  await app.getByRole("button", { name: /Generuj kadr/ }).click();
  const failure = app.getByLabel("Podgląd").getByRole("alert");
  await expect(failure).toBeVisible();
  await failure.getByRole("button", { name: "Ponów" }).click();
  await expect(failure).toHaveCount(0);
  await expect(failure).toBeVisible();
});

test("models without a company key are shown as not available", async ({ app }) => {
  await app.route("**/api/system", async (route) => {
    const status = await (await route.fetch()).json();
    const keys = { gemini: true, openrouter: false, openai: false };
    await route.fulfill({ json: { ...status, fake_ai: false, keys } });
  });
  await app.goto("/editorial");
  const missing = app.getByLabel("model").locator("option", { hasText: "brak klucza OpenRouter" });
  await expect(missing.first()).toBeAttached();
  await expect(missing.first()).toBeDisabled();
  await app.getByLabel("Opis zdjęcia").fill("Salon");
  await expect(app.getByRole("button", { name: /Generuj kadr/ })).toBeEnabled();
});

test("a film is made, plays, and waits in the list of recent ones", async ({ app }) => {
  await app.goto("/video");
  await app.getByRole("button", { name: "1080p" }).click();
  await expect(app.getByRole("button", { name: "4 s", exact: true })).toBeDisabled();
  await app.getByRole("button", { name: /pionowo/ }).click(); // only 720p can be vertical
  await expect(app.getByRole("button", { name: "720p" })).toHaveAttribute("aria-pressed", "true");
  const prompt = unique("Najazd kamery");
  await app.getByLabel("opis (prompt)").fill(prompt);
  await app.getByRole("button", { name: /Generuj wideo/ }).click();
  const film = app.locator("video");
  await expect(film).toBeVisible();
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await app.goto("/video");
  await app.getByRole("link", { name: prompt }).click();
  await expect(film).toBeVisible();
});

test("history finds a render, shows its settings and adds its cost", async ({ app }) => {
  const prompt = unique("Kadr do historii");
  await makeEditorial(app, prompt, "złota godzina — ciepłe");
  await app.goto("/history");
  await app.getByLabel("Szukaj w nazwach").fill(prompt);
  await expect(app.getByText("1 wynik", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: prompt }).click();
  const details = app.getByRole("dialog", { name: prompt });
  await expect(details.getByText("złota godzina — ciepłe")).toBeVisible();
  await details.getByText("Pokaż rzeczywisty prompt").click();
  await expect(details.locator("pre")).toContainText(prompt);
  await app.goBack(); // closes the picture, not the page
  await expect(details).toBeHidden();
  await expect(app.getByLabel("Szukaj w nazwach")).toHaveValue(prompt);
  await app.getByRole("button", { name: prompt }).click();
  await details.getByRole("link", { name: "Otwórz partię" }).click();
  await expect(app).toHaveURL(/\/editorial\/.+/);

  await app.goto(`/history?szukaj=${encodeURIComponent(prompt)}&stan=failed`);
  await expect(app.getByText("Nic nie pasuje do tych filtrów.")).toBeVisible();

  await app.goto("/history/koszty?strona=editorial");
  await expect(app.getByTestId("cost-totals")).toContainText(/Razem\$0\.[0-9]*[1-9]/);
  await expect(app.getByRole("table", { name: "Osoby" })).toContainText("$0.");
  await expect(app.getByRole("table", { name: "Strony" })).toContainText("Editorial");
});

test("two renders are compared: pictures, settings and prompts", async ({ app }) => {
  const word = unique("para");
  await makeEditorial(app, `${word} pierwszy`);
  await makeEditorial(app, `${word} drugi`, "wieczór — lampy");
  await app.goto(`/experiments?szukaj=${encodeURIComponent(word)}`);
  await app.getByRole("button", { name: `${word} pierwszy` }).click();
  await expect(app.getByText("1 / 2")).toBeVisible();
  await app.getByRole("button", { name: `${word} drugi` }).click();
  const comparison = app.getByRole("region", { name: "Porównanie" });
  await expect(comparison.getByRole("row", { name: "Światło — wieczór — lampy" })).toBeVisible();
  await expect(comparison.locator(".prompt-diff li")).not.toHaveCount(0);
  await comparison.getByRole("button", { name: "suwak" }).click();
  await comparison.getByLabel("Granica między A i B").fill("20");
  await app.reload(); // the pair is in the address
  await expect(comparison.getByText("A kontra B")).toBeVisible();
});

test("the manual lists what every option tells the model", async ({ app }) => {
  await app.goto("/help");
  await expect(app.getByRole("heading", { name: "Kolejka i partie" })).toBeVisible();
  await expect(app.getByRole("rowheader", { name: /złota godzina/ })).toBeVisible();
  await expect(app.getByRole("heading", { name: "Kolor obicia" })).toBeVisible();
});
