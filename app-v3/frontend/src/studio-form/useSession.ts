/* Which results are on the screen. The address says it (/?batch=…&item=…), so a reload,
   a link from Historia and the "back" button all lead to the same picture. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useBatch, useBatches } from "@/api/hooks";
import type { BatchSummary } from "@/api/types";

export type Mode = "preview" | "colours" | "series";
export type Tab = Mode | "json";
export type PageKind = "studio" | "lab";

/** "studio", "lab-frames" → preview, "studio-colours" → colours, "lab-series" → series */
export function modeOf(kind: string): Mode {
  if (kind.endsWith("-colours")) return "colours";
  return kind.endsWith("-series") ? "series" : "preview";
}

const unfinished = (b: BatchSummary) =>
  b.status !== "cancelled" && ["queued", "running", "paused"].some((s) => (b.step_counts[s] ?? 0) > 0);

/** A batch on the screen. Each finished picture also refreshes the gallery. */
export function useOpenBatch(id: string | null) {
  const client = useQueryClient();
  const query = useBatch(id);
  const done = query.data?.step_counts.done;
  const before = useRef(done);
  useEffect(() => {
    if (before.current !== undefined && done !== before.current)
      client.invalidateQueries({ queryKey: ["batches"] });
    before.current = done;
  }, [client, done]);
  return query;
}

export function useSession(page: PageKind) {
  const [params, setParams] = useSearchParams();
  const id = params.get("batch");
  const itemId = params.get("item");
  const kinds = useMemo(() => [page, `${page}-frames`, `${page}-colours`, `${page}-series`], [page]);
  const recent = useBatches({ kind: kinds, mine: true, limit: 30 });
  const addressed = useBatch(id);
  const mode = addressed.data && modeOf(addressed.data.kind);

  /** the tab a person clicked; until then the open batch decides */
  const [chosen, setChosen] = useState<Tab | null>(null);
  /** what was open on the other tabs */
  const [opened, setOpened] = useState<Partial<Record<Mode, string>>>({});
  const tab: Tab = chosen ?? (itemId ? "preview" : mode) ?? "preview";

  const show = useCallback(
    (batch: string | null, item?: string, replace = false) => {
      setChosen(null);
      setParams(batch ? { batch, ...(item ? { item } : {}) } : {}, { replace });
    },
    [setParams],
  );

  function idFor(wanted: Mode): string | null {
    if (wanted === "preview" && itemId) return id;
    if (mode === wanted) return id;
    const latest = recent.data?.find((b) => modeOf(b.kind) === wanted);
    return opened[wanted] ?? (wanted === "preview" ? null : (latest?.id ?? null));
  }

  function openTab(next: Tab) {
    const now = { ...opened, ...(mode && id && !itemId ? { [mode]: id } : {}) };
    const target = next === "json" ? id : idFor(next);
    setOpened(now);
    if (next !== "json") setParams(target ? { batch: target } : {}, { replace: true });
    setChosen(next);
  }

  /** "2/4" on the tab of a mode that is still making several pictures */
  const working: Partial<Record<Mode, string>> = {};
  for (const b of recent.data ?? []) {
    if (b.item_count > 1 && unfinished(b))
      working[modeOf(b.kind)] ??= `${b.step_counts.done ?? 0}/${b.item_count}`;
  }

  // Back on the page while something is still being made: show it.
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !recent.isFetchedAfterMount || !recent.data) return;
    looked.current = true;
    const running = recent.data.find(unfinished);
    if (!id && running) show(running.id, undefined, true);
  }, [recent.isFetchedAfterMount, recent.data, id, show]);

  return {
    tab,
    openTab,
    show,
    idFor,
    itemId,
    kinds,
    working,
    /** the open batch came from the address or an order, not from a click on a tab */
    arrived: !!id && chosen === null,
    loading: !!id && addressed.isPending,
    error: id ? addressed.error : null,
  };
}

export type Session = ReturnType<typeof useSession>;
