import { expect, test } from "vitest";
import { fileSlug, money, plural, stem } from "./format";

test("Polish plurals", () => {
  const photos = (n: number) => plural(n, "zdjęcie", "zdjęcia", "zdjęć");
  expect([1, 2, 5, 12, 22, 112].map(photos)).toEqual([
    "1 zdjęcie",
    "2 zdjęcia",
    "5 zdjęć",
    "12 zdjęć",
    "22 zdjęcia",
    "112 zdjęć",
  ]);
});

test("file names from Polish words", () => {
  expect(fileSlug("Aria 160", undefined, "Dąb miodowy", "Łóżko")).toBe("aria-160-dab-miodowy-lozko");
  expect(stem("Łóżko 1.2.jpg")).toBe("Łóżko 1.2");
  expect([money(0), money(0.0384), money(1.5)]).toEqual(["$0.00", "$0.038", "$1.50"]);
});
