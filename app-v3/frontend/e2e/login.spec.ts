import { EMAIL, expect, PASSWORD, test } from "./helpers";

test.use({ admin: true });

test("a person signs in, sees the studio and signs out", async ({ page }) => {
  await page.goto("/retusz");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Hasło").fill("zle-haslo-123");
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Hasło").fill(PASSWORD);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("navigation", { name: "Lab" })).toBeVisible(); // still on the page they asked for
  await page.locator(".user-menu summary").click();
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await expect(page.getByRole("button", { name: "Zaloguj się" })).toBeVisible();
});

test("every page opens without an error", async ({ app }) => {
  const paths = [
    "/",
    "/video",
    "/lab",
    "/experiments",
    "/editorial",
    "/meli",
    "/meli-batch",
    "/meli-scene",
    "/retusz",
  ];
  for (const path of [...paths, "/history", "/admin", "/help", "/account"]) {
    await app.goto(path);
    await expect(app.locator(".topbar")).toBeVisible();
    await expect(app.getByText("Wczytuję…")).toHaveCount(0);
    await expect(app.getByText("Coś się zepsuło")).toHaveCount(0);
  }
});
