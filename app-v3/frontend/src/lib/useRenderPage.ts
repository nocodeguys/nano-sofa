/* A page that makes one render at a time (Editorial, Wideo): the batch on the
   screen is in the address, so a reload or a copied link shows the same thing. */
import { useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router";
import { isWorking, useBatch, useBatches, useOrder } from "@/api/hooks";
import type { Batch, BatchSummary, JobItem } from "@/api/types";
import { currentStep } from "./batch";

const TITLE_LENGTH = 60;

export type RenderPage = ReturnType<typeof useRenderPage>;

/** "Przytulna sypialnia o świcie, łóżko z baldachimem…" */
export function shortTitle(prompt: string): string {
  const line = prompt.trim().replace(/\s+/g, " ");
  return line.length <= TITLE_LENGTH ? line : `${line.slice(0, TITLE_LENGTH).replace(/\s+\S*$/, "")}…`;
}

export function useRenderPage(kind: string, path: string) {
  const id = useParams()["*"] || null;
  const navigate = useNavigate();
  const batch = useBatch(id);
  const recent = useBatches({ kind: [kind], mine: true, limit: 12 });
  const order = useOrder();

  // coming back through the menu shows the render that is still being made
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !recent.data) return;
    looked.current = true;
    const working = recent.data.find(isBusy);
    if (!id && working) navigate(`${path}/${working.id}`, { replace: true });
  }, [id, recent.data, navigate, path]);

  const item = batch.data?.items[0];
  const step = item && currentStep(item);

  function send(title: string, job: Omit<JobItem, "name" | "key">, settings: Record<string, unknown>) {
    order.mutate(
      { kind, title, settings, items: [{ ...job, name: title, key: "render" }], use_draft: false },
      { onSuccess: (made: Batch) => navigate(`${path}/${made.id}`) },
    );
  }
  return {
    path,
    id,
    batch: batch.data,
    error: batch.error,
    item,
    step,
    // the open batch is asked for more often than the list
    recent: (recent.data ?? []).map((b) => (b.id === batch.data?.id ? batch.data : b)),
    send,
    sending: order.isPending,
    sendError: order.error,
    working: isWorking(batch.data),
  };
}

export function isBusy(batch: BatchSummary): boolean {
  return (batch.step_counts.queued ?? 0) + (batch.step_counts.running ?? 0) > 0;
}

/** The same settings? The database does not keep the order of the fields, so text cannot be compared. */
export function sameSettings(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return a === b;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => sameSettings(left[key], right[key]));
}
