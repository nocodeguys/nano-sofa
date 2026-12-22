/* What a test render orders, and when an earlier one can be used again. */
import type { AppConfig, Batch, JobItem, Model, Upload } from "@/api/types";
import { currentStep } from "@/lib/batch";
import { same } from "./merge";
import type { CatalogueState } from "./types";

export const KIND = "catalogue-test";
export const DRAFT_TITLE = "Szkic · ";
const PUBLISHED_TITLE = "Obecny · ";

export interface Setup {
  what: "fabric" | "wood";
  product: "bed" | "sofa";
  fabric: string;
  colour: string;
  background: string;
  shot: string;
  wood: string;
  model: string;
  res: string;
}

export const START: Setup = {
  what: "fabric",
  product: "bed",
  fabric: "boucle",
  colour: "greige",
  background: "ivory",
  shot: "hero",
  wood: "",
  model: "",
  res: "1K",
};

export function itemOf(setup: Setup, photo: Upload, name: string): JobItem {
  const { model, res } = setup;
  const wood = setup.what === "wood";
  return {
    action: wood ? "meli.recolor" : "studio.generate",
    fields: wood
      ? { color: setup.wood, model, res }
      : {
          kind: setup.product,
          mat: setup.fabric,
          color: setup.colour,
          background: setup.background,
          shot: setup.shot,
          model,
          res,
        },
    files: [{ field: wood ? "base" : "base_image", upload: photo.id }],
    name,
    upload_id: photo.id,
    key: "render",
  };
}

export const orderOf = (side: "draft" | "published", item: JobItem, settings: Record<string, unknown>) => ({
  kind: KIND,
  title: (side === "draft" ? DRAFT_TITLE : PUBLISHED_TITLE) + item.name,
  settings,
  items: [item],
  use_draft: side === "draft",
});

/** This finished render shows exactly what `item` would order again: no need to pay twice. */
export function covers(batch: Batch | undefined, item: JobItem, version: number): boolean {
  const known = batch?.items[0];
  const step = known && currentStep(known);
  return (
    !!step &&
    step.status === "done" &&
    batch.catalogue_version_id === version &&
    known.upload?.id === item.upload_id &&
    same(step.fields, item.fields)
  );
}

export interface Changed {
  kind: "fabric" | "colour" | "background" | "wood";
  id: string;
  name: string;
}

/** Entries of the draft that differ from the published version, to test with one click. */
export function changedEntries(state: CatalogueState, draft: AppConfig, published: AppConfig): Changed[] {
  const { catalog, meli } = state.payload;
  const touched = (area: string) => {
    const ids = new Set(state.changes.filter((c) => c.area === area).map((c) => c.id));
    return (entry: { id: string }) => ids.has(entry.id);
  };
  const as = (kind: Changed["kind"]) => (e: { id: string; name_pl: string }) => ({
    kind,
    id: e.id,
    name: e.name_pl,
  });
  const before = new Map(published.catalog.color_index.map((c) => [c.id, c]));
  return [
    ...catalog.materials.filter(touched("materials")).map(as("fabric")),
    ...draft.catalog.color_index.filter((c) => !same(c, before.get(c.id))).map(as("colour")),
    ...catalog.backdrops.filter(touched("backdrops")).map(as("background")),
    ...catalog.scenes.filter(touched("scenes")).map(as("background")),
    ...meli.colors.filter(touched("meli")).map(as("wood")),
  ];
}

/** Dollars per render, or null when the model has no fixed price. */
export function priceOf(models: Model[], id: string, res: string): number | null {
  return models.find((m) => m.id === id)?.pricing?.[res] ?? null;
}
