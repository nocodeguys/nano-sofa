import { expect, test } from "vitest";
import { diffLines } from "./diff";

test("only the changed lines belong to one side", () => {
  const a = "SCENE: studio\n\nCOLOR: sand\nLIGHT: soft";
  const b = "SCENE: studio\nCOLOR: sage\nLIGHT: soft\nSEED: 7";
  expect(diffLines(a, b)).toEqual([
    { text: "SCENE: studio", side: "both" },
    { text: "COLOR: sand", side: "a" },
    { text: "COLOR: sage", side: "b" },
    { text: "LIGHT: soft", side: "both" },
    { text: "SEED: 7", side: "b" },
  ]);
  expect(diffLines("", "x")).toEqual([{ text: "x", side: "b" }]);
  expect(diffLines(a, a).every((l) => l.side === "both")).toBe(true);
});
