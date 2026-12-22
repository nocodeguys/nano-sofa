import { expect, test } from "vitest";
import { sameSettings, shortTitle } from "./useRenderPage";

test("settings are the same in any order of fields", () => {
  const form = { prompt: "sofa", refs: [{ id: "a", name: "x" }] };
  expect(sameSettings(form, { refs: [{ name: "x", id: "a" }], prompt: "sofa" })).toBe(true);
  expect(sameSettings(form, { ...form, refs: [] })).toBe(false);
  expect(sameSettings(form, { ...form, seed: "1" })).toBe(false);
});

test("a long description becomes a short name", () => {
  expect(shortTitle("  Sofa \n w ogrodzie ")).toBe("Sofa w ogrodzie");
  const long = shortTitle("Przytulna sypialnia o świcie, tapicerowane łóżko z baldachimem z lnu i mgła");
  expect(long.length).toBeLessThanOrEqual(61);
  expect(long.endsWith("…")).toBe(true);
});
