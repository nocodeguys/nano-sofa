import { useCallback, useState } from "react";

const kept = new Map<string, unknown>();

/** State that waits while the person looks at another page of the app. Loading the app again
    starts afresh: a seed or a photo from last week must not go out with a new order. */
export function useKept<T>(key: string, initial: T): [T, (next: T | ((old: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  const keep = useCallback(
    (next: T | ((old: T) => T)) =>
      setValue((old) => {
        const fresh = typeof next === "function" ? (next as (old: T) => T)(old) : next;
        kept.set(key, fresh);
        return fresh;
      }),
    [key],
  );
  return [value, keep];
}
