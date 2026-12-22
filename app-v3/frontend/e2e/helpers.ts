import { test as base, expect, type Page } from "@playwright/test";

export const EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.com";
export const PASSWORD = process.env.ADMIN_PASSWORD ?? "probne-haslo-1";

async function signIn(page: Page, email: string, password: string) {
  const answer = await page.request.post("/api/auth/login", { data: { email, password } });
  expect(answer.ok()).toBe(true);
}

/** A signed-in page. A script error or a broken server answer (500…) fails the test.
 *  Every test is a new person: a page opens what its person is still making, and the
 *  tests run side by side. `test.use({ admin: true })` for what only the administrator may do. */
export const test = base.extend<{ admin: boolean; app: Page }>({
  admin: [false, { option: true }],
  app: async ({ page, admin }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => r.status() >= 500 && errors.push(`${r.status()} ${r.url()}`));
    await signIn(page, EMAIL, PASSWORD);
    if (!admin) {
      const data = { email: `${crypto.randomUUID()}@example.com`, name: "Ola Próbna", role: "user" };
      const { password } = await (await page.request.post("/api/users", { data })).json();
      await signIn(page, data.email, password);
    }
    await use(page);
    expect(errors).toEqual([]);
  },
});

/** A drawn product photo: a dark bed on white. Every number gives a different picture. */
export async function photo(
  page: Page,
  name = "bed.png",
  shade = 0,
): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  if (page.url() === "about:blank") await page.goto("/");
  const data = await page.evaluate((extra) => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 675;
    const c = canvas.getContext("2d") as CanvasRenderingContext2D;
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 900, 675);
    c.fillStyle = `rgb(${120 + extra}, ${90 + extra}, 60)`;
    c.fillRect(180, 260, 540, 260);
    c.fillRect(180, 180, 540, 90);
    return canvas.toDataURL("image/png").split(",")[1] as string;
  }, shade);
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

export { expect };
