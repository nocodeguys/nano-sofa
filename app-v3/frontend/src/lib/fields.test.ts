import { expect, test } from "vitest";
import type { Catalogue } from "@/api/types";
import { compareFields, describeFields } from "./fields";
import { batchAddress, kindLabel } from "./kinds";

const catalog = {
  color_index: [
    { id: "sand", name_pl: "Piasek" },
    { id: "sage", name_pl: "Szałwia" },
  ],
  materials: [{ id: "boucle", name_pl: "bouclé" }],
  backdrops: [{ id: "white", name_pl: "Studio białe" }],
  scenes: [],
} as unknown as Catalogue;

test("settings are named in Polish, in reading order, without empty ones", () => {
  const fields = { model: "m1", tod: "golden_hour", seed: "", color: "sand", prompt: "sofa", nowe_pole: "x" };
  expect(describeFields(fields, catalog).map((s) => `${s.label}: ${s.value}`)).toEqual([
    "Opis: sofa",
    "Kolor: Piasek",
    "Światło: złota godzina — ciepłe",
    "Model: m1",
    "nowe_pole: x",
  ]);
  expect(describeFields({ colors_csv: "sand,sage,x1" }, catalog)[0]?.value).toBe("Piasek, Szałwia, x1");
  expect(describeFields({ color: "sand" }, undefined)[0]?.value).toBe("sand");
});

test("only what differs is listed", () => {
  const a = { color: "sand", mat: "boucle", seed: "7" };
  const b = { color: "sage", mat: "boucle", env: "white" };
  expect(compareFields(a, b, catalog)).toEqual({
    same: 1,
    different: [
      { key: "color", label: "Kolor", a: "Piasek", b: "Szałwia" },
      { key: "env", label: "Scena", a: "", b: "Studio białe" },
      { key: "seed", label: "Seed", a: "7", b: "" },
    ],
  });
});

test("every batch kind leads back to its page", () => {
  expect(batchAddress("studio-frames", "b1")).toBe("/?batch=b1");
  expect(batchAddress("editorial", "b1")).toBe("/editorial/b1");
  expect(batchAddress("import", "b1")).toBeNull();
  expect([kindLabel("lab-series"), kindLabel("cos-nowego")]).toEqual(["Lab · Seria", "cos-nowego"]);
});
