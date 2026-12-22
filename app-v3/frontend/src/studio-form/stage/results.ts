/* Reading a batch for the stage: which picture to show for an item, and what can be done with it. */
import { useState } from "react";
import type { Batch, Item, JobItem, Step } from "@/api/types";
import { currentStep, outputName, resultOf } from "@/lib/batch";
import { downloadZip } from "@/lib/zip";
import type { Picture } from "@/ui/Lightbox";
import { useToast } from "@/ui/Toast";
import { downloadName, nameInZip, readNote, zipName } from "../names";

/** The picture of an item. While it is made again (or that failed) this is the one before. */
export function pictureOf(item: Item): string {
  const current = resultOf(currentStep(item)) ?? resultOf(item.steps.findLast((s) => s.status === "done"));
  return current?.image_url ?? "";
}

/** Items of Warianty have no order until the first colour is finished. */
export type ItemStatus = Step["status"] | "waiting";
export function statusOf(batch: Batch, item: Item): ItemStatus {
  return currentStep(item)?.status ?? (batch.status === "cancelled" ? "cancelled" : "waiting");
}

export const finishedOf = (batch: Batch): Item[] => batch.items.filter((i) => resultOf(currentStep(i)));

/** The same order once more, for "regeneruj". */
export function sameAgain(item: Item, step: Step): JobItem {
  return {
    action: step.action,
    fields: Object.fromEntries(Object.entries(step.fields).map(([k, v]) => [k, String(v)])),
    files: step.files.map(({ field = "", upload, output }) => ({ field, upload, output })),
    name: item.name,
    params: {},
    key: step.key,
  };
}

/** What a finished picture is compared with: its base photo or the render it was made from. */
export const originalOf = (item: Item): string | null => item.upload?.url ?? readNote(item).sourceUrl ?? null;

export function enlarged(item: Item): Picture {
  const url = pictureOf(item);
  const note = readNote(item);
  return {
    url,
    before: originalOf(item),
    name: downloadName(note, url),
    note: [note.colourName, note.materialName].filter(Boolean).join(" · "),
  };
}

export function useZip() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function download(items: Item[]) {
    const manySources = new Set(items.map((i) => readNote(i).source)).size > 1;
    setBusy(true);
    try {
      const files = items.map((item) => {
        const url = pictureOf(item);
        return { output: outputName(url), name: nameInZip(item, url, manySources) };
      });
      await downloadZip(files, zipName(items));
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return { busy, download };
}
