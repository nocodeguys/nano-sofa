/* Days and months for the costs page. */
import type { CostLine } from "@/api/history";

export type Range = "30" | "month" | "year" | "all" | "own";

function isoDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The day it is in Poland: the server counts days there, whatever the clock of this computer says. */
export function dayInPoland(now: Date): Date {
  const [year = 0, month = 1, day = 1] = now
    .toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }) // 2026-12-05
    .split("-")
    .map(Number);
  return new Date(year, month - 1, day);
}

export function rangeDays(range: Range, today: Date): { first_day?: string; last_day?: string } {
  const start = new Date(today);
  if (range === "30") start.setDate(start.getDate() - 29);
  else if (range === "month") start.setDate(1);
  else if (range === "year") start.setMonth(0, 1);
  else return {};
  return { first_day: isoDay(start), last_day: isoDay(today) };
}

const next = (period: string): string => {
  const [year = 0, month = 1, day] = period.split("-").map(Number);
  if (day) return isoDay(new Date(year, month - 1, day + 1));
  return isoDay(new Date(year, month, 1)).slice(0, 7);
};

/** The server skips days without renders; a chart must show them as empty. */
export function withEmptyPeriods(lines: CostLine[], first?: string, last?: string): CostLine[] {
  const known = new Map(lines.map((line) => [line.key, line]));
  const from = first ?? lines[0]?.key;
  const to = last ?? lines.at(-1)?.key;
  const all: CostLine[] = [];
  for (let key = from; key && to && key <= to && all.length < 5000; key = next(key))
    all.push(known.get(key) ?? { key, label: key, cost: 0, renders: 0, failed: 0 });
  return all;
}

export function periodLabel(key: string, long = false): string {
  const [year = 0, month = 1, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day ?? 1);
  if (!day) return date.toLocaleDateString("pl-PL", { month: long ? "long" : "short", year: "numeric" });
  return date.toLocaleDateString("pl-PL", {
    day: "numeric",
    month: long ? "long" : "short",
    ...(long && { year: "numeric" }),
  });
}

/** A round number at or above the highest bar: 1, 2 or 5 times a power of ten. */
export function roundTop(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5, 10].find((step) => step * power >= value) ?? 10) * power;
}
