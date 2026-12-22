import { useCallback, useState } from "react";

/** State that stays in this browser. Broken or missing storage just means the start value. */
export function useStored<T>(key: string, initial: T): [T, (next: T | ((old: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? initial : (JSON.parse(saved) as T);
    } catch {
      return initial;
    }
  });
  const store = useCallback(
    (next: T | ((old: T) => T)) =>
      setValue((old) => {
        const fresh = typeof next === "function" ? (next as (old: T) => T)(old) : next;
        try {
          localStorage.setItem(key, JSON.stringify(fresh));
        } catch {
          // private window or full storage: works until the page is closed
        }
        return fresh;
      }),
    [key],
  );
  return [value, store];
}
