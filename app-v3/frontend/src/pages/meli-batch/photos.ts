/* Reading a Meli Batch: where every photo is and what can be downloaded. No React here. */
import type { Item, Step, StepResult } from "@/api/types";
import { currentStep, outputName } from "@/lib/batch";
import { fileSlug, stem } from "@/lib/format";
import type { ZipFile } from "@/lib/zip";

/** "new" = in the batch, nothing ordered yet (or the order was cancelled) */
export type PhotoState = "new" | "queued" | "running" | "paused" | "failed" | "done";

export function stateOf(item: Item): PhotoState {
  const status = currentStep(item)?.status;
  return !status || status === "cancelled" ? "new" : status;
}

export const isBusy = (item: Item) => ["queued", "running", "paused"].includes(stateOf(item));

/** The newest finished picture. It stays while the photo is being done again. */
export function pictureOf(item: Item): { step: Step; result: StepResult; url: string } | null {
  const step = item.steps.findLast((s) => s.status === "done");
  const result = (step?.result ?? null) as StepResult | null;
  return step && result?.image_url ? { step, result, url: result.image_url } : null;
}

export function fileName(item: Item): string {
  const picture = pictureOf(item);
  return `${stem(item.name)}-${fileSlug(String(picture?.result.color ?? "")) || "meli"}.${picture?.result.format ?? "jpg"}`;
}

export function zipFiles(items: Item[]): ZipFile[] {
  return items.flatMap((item) => {
    const picture = pictureOf(item);
    return picture ? [{ output: outputName(picture.url), name: fileName(item) }] : [];
  });
}

export function sort(items: Item[]) {
  const by = (state: PhotoState) => items.filter((i) => stateOf(i) === state);
  return {
    waiting: by("new"),
    failed: by("failed"),
    busy: items.filter(isBusy),
    withPicture: items.filter((i) => pictureOf(i)),
    accepted: items.filter((i) => i.verdict === "accepted" && pictureOf(i)),
  };
}
