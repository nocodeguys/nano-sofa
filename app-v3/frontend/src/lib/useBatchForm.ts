import { useCallback, useMemo } from "react";
import type { Batch } from "@/api/types";
import { useStored } from "./useStored";

/** New values, or a function that makes them from the present ones (when several changes come in a row). */
export type Change<T> = (change: Partial<T> | ((now: T) => Partial<T>)) => void;

/** What a person set on a page. It stays in this browser. Opening another batch shows
    what that batch was made with (`saved`), as far as the batch knows. */
export function useBatchForm<T extends object>(
  key: string,
  initial: T,
  batch: Batch | undefined,
  saved: (batch: Batch) => Partial<T> | undefined,
): [T, Change<T>] {
  const [stored, setStored] = useStored<{ batch: string; form: Partial<T> }>(key, { batch: "", form: {} });
  if (batch && batch.id !== stored.batch) {
    setStored({ batch: batch.id, form: { ...stored.form, ...saved(batch) } });
  }
  // `initial` first: a form stored by an older version of the page may miss new fields
  const form = useMemo(() => ({ ...initial, ...stored.form }), [initial, stored.form]);
  const change = useCallback<Change<T>>(
    (part) =>
      setStored((old) => {
        const now = { ...initial, ...old.form };
        return { ...old, form: { ...now, ...(typeof part === "function" ? part(now) : part) } };
      }),
    [setStored, initial],
  );
  return [form, change];
}
