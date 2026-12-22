import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./helpers";

test.use({ admin: true });

const SHOTS = process.env.SHOTS; // a folder: also save pictures of the page there

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

/** Another person on another computer. */
async function signIn(browser: Browser, email: string, password: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/account");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  return page;
}

test("an administrator adds a person, who changes the password and is switched off again", async ({
  app,
  browser,
}, info) => {
  const email = `ola-${info.retry}-${Date.now()}@example.com`;
  await app.goto("/account");
  const people = app.getByRole("region", { name: "Osoby" });
  await people.getByRole("button", { name: "Dodaj osobę" }).click();
  await app.getByLabel("E-mail (służy do logowania)").fill(email);
  await app.getByRole("dialog").getByLabel("Imię i nazwisko").fill("Ola Nowak");
  await app.getByRole("button", { name: "Dodaj i pokaż hasło" }).click();
  const password = (await app.getByLabel("Hasło startowe").last().textContent()) ?? "";
  expect(password).toMatch(/^\w{4}(-\w{4}){3}$/);
  await shot(app, "account-password");
  await app.getByRole("button", { name: "Hasło przekazane" }).click();
  const row = people.getByRole("listitem").filter({ hasText: email });
  await expect(row).toContainText("jeszcze bez logowania");

  const ola = await signIn(browser, email, password);
  await expect(ola.getByRole("region", { name: "Moje konto" })).toBeVisible();
  await expect(ola.getByRole("region", { name: "Osoby" })).toHaveCount(0); // not for her
  await ola.getByLabel("Obecne hasło").fill(password);
  await ola.getByLabel(/^Nowe hasło/).fill("nowe-haslo-ola");
  await ola.getByLabel("Powtórz nowe hasło").fill("nowe-haslo-olaa");
  await expect(ola.getByText("Hasła są różne.")).toBeVisible();
  await expect(ola.getByRole("button", { name: "Zmień hasło" })).toBeDisabled();
  await ola.getByLabel("Powtórz nowe hasło").fill("nowe-haslo-ola");
  await ola.getByRole("button", { name: "Zmień hasło" }).click();
  await expect(ola.getByText("Hasło zmienione.")).toBeVisible();

  await row.getByRole("button", { name: "Wyłącz" }).click();
  await app.getByRole("button", { name: "Wyłącz konto" }).click();
  await expect(row).toContainText("konto wyłączone");
  await shot(app, "account-people");
  await ola.reload();
  await expect(ola.getByRole("button", { name: "Zaloguj się" })).toBeVisible();
  await ola.context().close();
});

test("the last administrator cannot give the role away", async ({ app }) => {
  await app.goto("/account");
  const own = app.getByRole("listitem").filter({ hasText: "(Ty)" });
  await own.getByRole("combobox").selectOption("user");
  await expect(app.getByText("To jedyny administrator.")).toBeVisible();
  await expect(own.getByRole("combobox")).toHaveValue("admin");
});

test("the own name and the state of the server", async ({ app }) => {
  await app.goto("/account");
  const name = app.getByRole("region", { name: "Moje konto" }).getByLabel("Imię i nazwisko");
  await name.fill("Administratorka");
  await app.getByRole("button", { name: "Zapisz imię" }).click();
  await expect(app.locator(".user-menu summary")).toContainText("Administratorka");

  const server = app.getByRole("region", { name: "Serwer" });
  await expect(server).toContainText("działa");
  await expect(server).toContainText("tryb próbny");
  await expect(server).toContainText("Zdjęcia są tylko na tym serwerze"); // no storage is set up here
  await app.setViewportSize({ width: 1440, height: 1000 });
  await shot(app, "account-top");
  await server.scrollIntoViewIfNeeded();
  await shot(app, "account-server");
  await app.setViewportSize({ width: 390, height: 844 });
  await shot(app, "account-phone");
  await server.scrollIntoViewIfNeeded();
  await shot(app, "account-phone-server");
  const wide = await app.locator(".account").evaluate((page) => page.scrollWidth > page.clientWidth);
  expect(wide).toBe(false);
});
