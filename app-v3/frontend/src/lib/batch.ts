/* Small readers for batches, photos and renders. No React, no network. */
import type { Batch, Item, Step, StepResult } from "@/api/types";

/** The render that counts for this photo: the newest one that was not replaced. */
export function currentStep(item: Item, key = "render"): Step | undefined {
  return item.steps.findLast((s) => s.key === key && !s.superseded);
}

export function resultOf(step: Step | undefined): StepResult | null {
  return step?.status === "done" ? ((step.result ?? null) as StepResult | null) : null;
}

export function isOpen(step: Step | undefined): boolean {
  return step?.status === "queued" || step?.status === "running" || step?.status === "paused";
}

/** "/api/outputs/x.jpg" → "x.jpg", the name used for `output` file references. */
export function outputName(url: string): string {
  return url.split("/").pop() ?? "";
}

/** A small preview of any upload or render (240, 480 or 960 px). */
export function thumb(url: string, width: 240 | 480 | 960 = 480): string {
  if (url.startsWith("/api/outputs/")) return `${url}/thumb?w=${width}`;
  if (url.startsWith("/api/uploads/")) return `${url.replace(/\/(file|thumb)$/, "")}/thumb?w=${width}`;
  return url;
}

export function downloadUrl(url: string, name: string): string {
  return `${url}?download=${encodeURIComponent(name)}`;
}

export function progress(batch: Batch): { done: number; open: number; failed: number; total: number } {
  const c = batch.step_counts;
  const open = (c.queued ?? 0) + (c.running ?? 0) + (c.paused ?? 0);
  const done = c.done ?? 0;
  const failed = c.failed ?? 0;
  return { done, open, failed, total: done + open + failed };
}
