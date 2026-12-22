/* What changed between two texts, line by line. */
export interface DiffLine {
  text: string;
  side: "both" | "a" | "b";
}

/** Keeps the longest common run of lines; the rest belongs to A or to B. */
export function diffLines(a: string, b: string): DiffLine[] {
  const left = lines(a);
  const right = lines(b);
  // common[i][j] = how many lines left[i…] and right[j…] share, in order
  const common = Array.from({ length: left.length + 1 }, () => new Array<number>(right.length + 1).fill(0));
  const at = (i: number, j: number) => common[i]?.[j] ?? 0;
  for (let i = left.length - 1; i >= 0; i--)
    for (let j = right.length - 1; j >= 0; j--)
      (common[i] as number[])[j] =
        left[i] === right[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && left[i] === right[j]) {
      result.push({ text: left[i] as string, side: "both" });
      i++;
      j++;
    } else if (j >= right.length || (i < left.length && at(i + 1, j) >= at(i, j + 1)))
      result.push({ text: left[i++] as string, side: "a" });
    else result.push({ text: right[j++] as string, side: "b" });
  }
  return result;
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
