import { expect, test } from "vitest";
import type { Item, Step } from "@/api/types";
import {
  canRestore,
  countStage,
  estimate,
  finalStage,
  isLost,
  matches,
  missingFiles,
  priceOf,
  type Stage,
  stepOf,
} from "./model";
import { placeNow, widthLimit } from "./place";

let id = 0;
function step(key: Stage, status: Step["status"], superseded = false): Step {
  const result = { image_url: key === "mask" ? null : `/${key}.jpg`, mask_url: `/${key}.png` };
  return { id: `s${id++}`, key, status, superseded, result: status === "done" ? result : null } as Step;
}
function photo(steps: Step[], more: Partial<Item> = {}): Item {
  return { id: `i${id++}`, name: "aria.jpg", verdict: "", params: {}, steps, ...more } as Item;
}

test("a new mask makes the background out of date", () => {
  const item = photo([step("mask", "done", true), step("background", "done", true), step("mask", "done")]);
  expect(stepOf(item, "background")).toBeUndefined();
  expect(isLost(item, "background")).toBe(true);
  expect(isLost(item, "fill")).toBe(false);
  expect(finalStage(item)).toBeNull();
});

test("a failed redo can be undone, a first failure cannot", () => {
  expect(canRestore(photo([step("mask", "done", true), step("mask", "failed")]), "mask")).toBe(true);
  expect(canRestore(photo([step("mask", "failed")]), "mask")).toBe(false);
});

test("filters: only finished photos without a verdict wait for review", () => {
  const ready = [step("mask", "done"), step("background", "done")];
  expect(matches(photo(ready), "check")).toBe(true);
  expect(matches(photo(ready, { verdict: "accepted" }), "check")).toBe(false);
  expect(matches(photo([...ready, step("fill", "running")]), "check")).toBe(false);
  expect(matches(photo([step("mask", "failed")]), "failed")).toBe(true);
});

test("stopped steps are not counted", () => {
  const items = ["done", "queued", "running", "failed", "cancelled"].map((s) =>
    photo([step("mask", s as Step["status"])]),
  );
  expect(countStage(items, "mask")).toEqual({ done: 1, running: 1, waiting: 1, paused: 0, failed: 1 });
});

test("the estimate; small photos cost as 1K also when 2K is chosen", () => {
  const model = { id: "m", label: "M", prices: { "1K": 0.03, "2K": 0.05 } };
  const of = (width: number) => photo([], { upload: { width, height: 800 } as Item["upload"] });
  expect(priceOf(of(1000), model, "2K")).toBe(0.03);
  expect(priceOf(of(2000), model, "2K")).toBe(0.05);
  expect(priceOf(of(2000), model, "1K")).toBe(0.03);
  expect(estimate(Array(48).fill(0.05))).toBe("48 zdjęć × ~$0.05 = ~$2.40");
  expect(estimate([0.03, 0.05])).toBe("2 zdjęcia = ~$0.08");
});

test("a folder chosen again sends only what is missing", () => {
  const file = (name: string, size: number) => new File(["x".repeat(size)], name);
  const files = [file("a.jpg", 3), file("a.jpg", 5), file("b.jpg", 3)];
  expect(missingFiles(files, [])).toHaveLength(3);
  expect(missingFiles(files, [{ name: "a.jpg", bytes: 3 }]).map((f) => `${f.name} ${f.size}`)).toEqual([
    "a.jpg 5",
    "b.jpg 3",
  ]);
});

test("the common place never lets the tallest bed out of the room", () => {
  const low = { x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.9, aspect: 2 };
  const tall = { ...low, aspect: 0.8 };
  const settings = { background: { width: 1500, height: 1000 } } as Parameters<typeof placeNow>[0];
  const place = placeNow({ ...settings, place: { width: 0.9, centre: 0.5, feet: 0.9 } }, undefined, [
    low,
    tall,
  ]);
  expect(place?.width).toBeCloseTo(widthLimit([tall], 1.5, 0.9));
  expect((place?.width ?? 1) * 1.5).toBeLessThanOrEqual(0.9 * 0.8);
  expect(placeNow({ ...settings, place: null }, undefined, [low])).toBeNull();
});
