import { expect, test } from "vitest";
import { dayInPoland, rangeDays, roundTop, withEmptyPeriods } from "./periods";

const line = (key: string, cost: number) => ({ key, label: key, cost, renders: 1, failed: 0 });

test("days and months without renders are drawn as empty", () => {
  const days = withEmptyPeriods([line("2026-02-27", 1), line("2026-03-02", 2)]);
  expect(days.map((d) => [d.key, d.cost])).toEqual([
    ["2026-02-27", 1],
    ["2026-02-28", 0],
    ["2026-03-01", 0],
    ["2026-03-02", 2],
  ]);
  expect(withEmptyPeriods([line("2026-12", 1)], "2026-11", "2027-01").map((m) => m.key)).toEqual([
    "2026-11",
    "2026-12",
    "2027-01",
  ]);
  expect(withEmptyPeriods([])).toEqual([]);
});

test("ranges end today", () => {
  const today = new Date(2026, 2, 3);
  expect(rangeDays("30", today)).toEqual({ first_day: "2026-02-02", last_day: "2026-03-03" });
  expect(rangeDays("month", today).first_day).toBe("2026-03-01");
  expect(rangeDays("year", today).first_day).toBe("2026-01-01");
  expect(rangeDays("all", today)).toEqual({});
});

test("a new day starts when it starts in Poland", () => {
  const today = (now: string) => rangeDays("30", dayInPoland(new Date(now))).last_day;
  expect(today("2026-12-22T22:59:00Z")).toBe("2026-12-22");
  expect(today("2026-12-22T23:01:00Z")).toBe("2026-12-23");
  expect(today("2026-07-31T22:01:00Z")).toBe("2026-08-01"); // summer time
});

test("the chart ends at a round number", () => {
  expect([0, 0.034, 0.7, 1, 12, 480].map(roundTop)).toEqual([1, 0.05, 1, 1, 20, 500]);
});
