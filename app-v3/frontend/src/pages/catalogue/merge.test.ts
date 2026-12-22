import { describe, expect, it } from "vitest";
import { merge, same } from "./merge";

const start = {
  colors: [
    { id: "a", name: "A", hex: "#111111" },
    { id: "b", name: "B", hex: "#222222" },
    { id: "c", name: "C", hex: "#333333" },
  ],
  models: { studio: "x", meli: "y" },
};

describe("merge", () => {
  it("keeps the changes of both people", () => {
    const mine = structuredClone(start);
    const theirs = structuredClone(start);
    Object.assign(mine.colors[0] ?? {}, { name: "Moje A" });
    mine.colors.push({ id: "m", name: "Mój", hex: "#444444" });
    Object.assign(theirs.colors[0] ?? {}, { hex: "#AAAAAA" });
    theirs.colors.splice(1, 1);
    theirs.models.meli = "z";
    expect(merge(start, mine, theirs)).toEqual({
      colors: [
        { id: "a", name: "Moje A", hex: "#AAAAAA" },
        { id: "c", name: "C", hex: "#333333" },
        { id: "m", name: "Mój", hex: "#444444" },
      ],
      models: { studio: "x", meli: "z" },
    });
  });

  it("takes mine when both changed the same field, and keeps an entry somebody still edits", () => {
    const mine = structuredClone(start);
    const theirs = structuredClone(start);
    mine.models.studio = "moje";
    theirs.models.studio = "ich";
    mine.colors = mine.colors.filter((c) => c.id !== "b");
    Object.assign(theirs.colors[1] ?? {}, { name: "B po zmianie" });
    const result = merge(start, mine, theirs);
    expect(result.models.studio).toBe("moje");
    expect(result.colors.map((c) => c.name)).toEqual(["A", "B po zmianie", "C"]);
  });

  it("never drops an entry when two have the same id for a moment", () => {
    const mine = structuredClone(start);
    const theirs = { ...structuredClone(start), models: { studio: "x", meli: "z" } };
    Object.assign(mine.colors[1] ?? {}, { id: "a" });
    expect(merge(start, mine, theirs).colors).toHaveLength(3);
  });
});

it("same ignores the order of keys", () => {
  expect(same({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1 })).toBe(true);
  expect(same({ a: 1 }, { a: 1, b: null })).toBe(false);
});
