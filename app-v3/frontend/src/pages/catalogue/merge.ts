/* Two people changed the same draft: join both sets of changes. */

type Json = unknown;
type Entry = Record<string, Json>;

const isObject = (v: Json): v is Entry => typeof v === "object" && v !== null && !Array.isArray(v);

/** Equal content; the order of keys does not matter (the database changes it). */
export function same(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => same(a[key], b[key]));
}

/** Entries by id (colour codes: by code), or null when that is not possible. */
function byName(list: Json): Map<string, Entry> | null {
  if (!Array.isArray(list)) return null;
  const found = new Map<string, Entry>();
  for (const entry of list) {
    const name = isObject(entry) ? (entry.id ?? entry.code) : null;
    if (typeof name !== "string" || !name || found.has(name)) return null;
    found.set(name, entry as Entry);
  }
  return found;
}

/**
 * `before` = what both started from. A field changed by one person keeps that
 * change; a field changed by both gets mine.
 */
export function merge<T>(before: T, mine: T, theirs: T): T {
  return join(before, mine, theirs) as T;
}

function join(before: Json, mine: Json, theirs: Json): Json {
  if (same(mine, before) || same(mine, theirs)) return theirs;
  if (same(theirs, before)) return mine;
  if (isObject(mine) && isObject(theirs)) {
    const old = isObject(before) ? before : {};
    const result: Entry = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = join(old[key], mine[key], theirs[key]);
      if (value !== undefined) result[key] = value;
    }
    return result;
  }
  const lists = [before, mine, theirs].map(byName);
  const [old, ours, others] = lists;
  if (!old || !ours || !others) return mine;
  const names = [...others.keys(), ...[...ours.keys()].filter((name) => !others.has(name))];
  return names
    .map((name) => {
      const [was, my, their] = [old.get(name), ours.get(name), others.get(name)];
      // Removed by one person: it stays only if the other one changed it.
      if (was && !my) return same(was, their) ? undefined : their;
      if (was && !their) return same(was, my) ? undefined : my;
      return join(was, my, their);
    })
    .filter((entry) => entry !== undefined);
}
