import { expect, test } from "vitest";
import type { Upload } from "@/api/types";
import type { MeliModel } from "./form";
import { estimate, sizeFor } from "./price";

const photo = (width: number, height: number) => ({ width, height }) as Upload;
const model = { id: "m", resolutions: ["1K", "2K", "4K"] } as MeliModel;
const prices: Record<string, number> = { "1K": 0.03, "2K": 0.05, "4K": 0.11 };

test("the size follows the photo", () => {
  expect(sizeFor(photo(1000, 800), model.resolutions)).toBe("1K");
  expect(sizeFor(photo(2000, 1500), model.resolutions)).toBe("2K");
  expect(sizeFor(photo(9000, 6000), model.resolutions)).toBe("4K");
  expect(sizeFor(photo(9000, 6000), ["auto"])).toBe("auto");
});

test("the estimate adds up photo by photo, and real costs win", () => {
  const photos = [photo(1000, 800), photo(2000, 1500)];
  const price = (size: string) => prices[size] ?? null;
  expect(estimate(photos, model, price, null)).toBeCloseTo(0.08);
  expect(estimate(photos, model, price, 0.2)).toBeCloseTo(0.4);
  expect(estimate(photos, model, () => null, null)).toBeNull();
});
