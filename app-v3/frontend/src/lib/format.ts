export function money(usd: number): string {
  return `$${usd.toFixed(usd > 0 && usd < 0.1 ? 3 : 2)}`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** plural(3, "zdjęcie", "zdjęcia", "zdjęć") → "3 zdjęcia" */
export function plural(n: number, one: string, few: string, many: string): string {
  const tens = n % 100;
  const units = n % 10;
  const word = n === 1 ? one : units >= 2 && units <= 4 && !(tens >= 12 && tens <= 14) ? few : many;
  return `${n} ${word}`;
}

/** "Aria 160", "Dąb miodowy" → "aria-160-dab-miodowy" */
export function fileSlug(...parts: (string | undefined | null | false)[]): string {
  return parts
    .filter(Boolean)
    .join("-")
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "Łóżko 12.jpg" → "Łóżko 12" */
export function stem(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}
