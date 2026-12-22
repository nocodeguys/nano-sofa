/* What a photo of the batch looks like now: which steps count, what to show, what it costs. */
import type { components } from "@/api/schema";
import type { Batch, Item, Step, StepResult } from "@/api/types";
import { currentStep, isOpen, resultOf } from "@/lib/batch";
import { plural, stem } from "@/lib/format";

type Schemas = components["schemas"];
export type SceneSettings = Schemas["SceneSettings"];
export type ScenePlan = Schemas["ScenePlan"];
export type StagePlan = Schemas["SceneStage"];
export type Place = Schemas["ScenePlace"];
export type Bed = Schemas["SceneBed"];
export type Stage = "mask" | "background" | "fill";
export type View = "photo" | Stage;
export type FillItem = SceneSettings["fill_items"][number];

/** One model of /api/engine/retusz/config, with the price of one picture per size. */
export interface SceneModel {
  id: string;
  label: string;
  prices: Record<string, number>;
}

export const STAGES: Stage[] = ["mask", "background", "fill"];
export const VIEWS: { value: View; label: string }[] = [
  { value: "photo", label: "oryginał" },
  { value: "mask", label: "maska" },
  { value: "background", label: "tło" },
  { value: "fill", label: "wypełnienie" },
];
export const STAGE_NAME: Record<Stage, string> = { mask: "maski", background: "tła", fill: "wypełnienia" };
export const STEP_VERB: Record<Stage, string> = {
  mask: "zaznaczam łóżko…",
  background: "zmieniam tło…",
  fill: "wypełniam łóżko…",
};

export const NEW_SETTINGS: SceneSettings = {
  size: "2K",
  model: "",
  background: null,
  place: null,
  place_from: "auto",
  pattern: null,
  fill_mode: "set",
  fill_items: ["mattress"],
  fill_set: null,
  fill_products: {},
  fill_layouts: {},
  fill_note: "",
};

/** The step that counts. A stopped one never happened. */
export function stepOf(item: Item, stage: Stage): Step | undefined {
  const step = currentStep(item, stage);
  return step?.status === "cancelled" ? undefined : step;
}

export function pictureOf(item: Item, stage: Stage): StepResult | null {
  return resultOf(stepOf(item, stage));
}

/** The furthest finished picture: what gets accepted and downloaded. */
export function finalStage(item: Item): "fill" | "background" | null {
  if (pictureOf(item, "fill")?.image_url) return "fill";
  return pictureOf(item, "background")?.image_url ? "background" : null;
}

const hasOlder = (item: Item, stage: Stage) =>
  item.steps.some((s) => s.key === stage && s.superseded && s.status === "done");

/** It had this picture, but an earlier step was made again since. */
export function isLost(item: Item, stage: Stage): boolean {
  return !stepOf(item, stage) && hasOlder(item, stage);
}

/** The redo failed and there is a former result to go back to. */
export function canRestore(item: Item, stage: Stage): boolean {
  return stepOf(item, stage)?.status === "failed" && hasOlder(item, stage);
}

export function openStage(item: Item): Stage | undefined {
  return STAGES.find((stage) => isOpen(stepOf(item, stage)));
}

// ---- filters -------------------------------------------------------------------
export type Filter = "all" | "check" | "accepted" | "rejected" | "failed";
export const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "wszystkie" },
  { value: "check", label: "do sprawdzenia" },
  { value: "accepted", label: "zaakceptowane" },
  { value: "rejected", label: "odrzucone" },
  { value: "failed", label: "nieudane" },
];

export function matches(item: Item, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "failed") return STAGES.some((stage) => stepOf(item, stage)?.status === "failed");
  if (filter === "check") return !item.verdict && !!finalStage(item) && !openStage(item);
  return item.verdict === filter;
}

// ---- progress --------------------------------------------------------------------
export interface StageCount {
  done: number;
  running: number;
  waiting: number;
  paused: number;
  failed: number;
}

export function countStage(items: Item[], stage: Stage): StageCount {
  const count: StageCount = { done: 0, running: 0, waiting: 0, paused: 0, failed: 0 };
  for (const item of items) {
    const status = stepOf(item, stage)?.status;
    if (status === "queued") count.waiting++;
    else if (status && status !== "cancelled") count[status]++;
  }
  return count;
}

/** Where to look after opening a batch: the furthest step anything was ordered for. */
export function startView(batch: Batch): View {
  return STAGES.findLast((stage) => batch.items.some((i) => stepOf(i, stage))) ?? "photo";
}

// ---- money -------------------------------------------------------------------------
const SMALL_EDGE = 1200; // the longest edge Google still bills as 1K

export function priceOf(item: Item, model: SceneModel | undefined, size: "1K" | "2K"): number {
  const edge = Math.max(item.upload?.width ?? 0, item.upload?.height ?? 0);
  const small = size === "1K" || (edge > 0 && edge <= SMALL_EDGE);
  return model?.prices[small ? "1K" : "2K"] ?? 0;
}

export const about = (usd: number) => `~$${usd.toFixed(2)}`;

/** "48 zdjęć × ~$0.05 = ~$2.42" */
export function estimate(prices: number[]): string {
  const photos = plural(prices.length, "zdjęcie", "zdjęcia", "zdjęć");
  const sum = prices.reduce((a, b) => a + b, 0);
  if (!sum) return photos;
  const same = prices.every((p) => p === prices[0]);
  return `${photos}${same && prices.length > 1 ? ` × ${about(prices[0] ?? 0)}` : ""} = ${about(sum)}`;
}

// ---- files --------------------------------------------------------------------------
export function fileName(item: Item, stage: Stage): string {
  const ending = { mask: "maska.png", background: "tlo.jpg", fill: "wypelnienie.jpg" }[stage];
  return `${stem(item.name)}-${ending}`;
}

/** Of a folder chosen again, only what the batch does not have yet. Two different files
    with one name (another size) both count; so do copies the batch has fewer of. */
export function missingFiles(files: File[], present: { name: string; bytes: number }[]): File[] {
  const have = new Map<string, number>();
  const key = (name: string, bytes: number) => `${bytes} ${name}`;
  for (const p of present) have.set(key(p.name, p.bytes), (have.get(key(p.name, p.bytes)) ?? 0) + 1);
  return files.filter((f) => {
    const left = have.get(key(f.name, f.size)) ?? 0;
    if (left > 0) have.set(key(f.name, f.size), left - 1);
    return left === 0;
  });
}
