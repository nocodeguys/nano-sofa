/* The Editorial form: what a person chose, and what the chosen model can do with it. */
import type { JobItem, Model, Upload } from "@/api/types";

export const ASPECTS = ["1:1", "3:4", "4:3", "2:3", "3:2", "9:16", "16:9", "21:9"];
const MOODBOARD = 3; // when a model does not say how many it takes

export interface EditorialForm {
  prompt: string;
  style: string;
  /** empty = the default model of this page, also when an administrator changes it */
  model: string;
  aspect: string;
  res: string;
  quality: string;
  env: string;
  tod: string;
  lens: string;
  height: string;
  color: string;
  mat: string;
  people: string;
  seed: string;
  refs: Upload[];
}

export const EMPTY: EditorialForm = {
  prompt: "",
  style: "magazine_cover",
  model: "",
  aspect: "3:4",
  res: "1K",
  quality: "",
  env: "",
  tod: "",
  lens: "",
  height: "",
  color: "",
  mat: "",
  people: "",
  seed: "",
  refs: [],
};

/** The model decides which formats exist; a choice it does not know becomes the closest one it does. */
export function fitToModel(form: EditorialForm, model: Model | undefined): EditorialForm {
  if (!model) return form;
  const aspects = model.aspects.length ? model.aspects : ASPECTS;
  return {
    ...form,
    model: model.id,
    aspect: aspects.includes(form.aspect)
      ? form.aspect
      : aspects.includes("3:4")
        ? "3:4"
        : (aspects[0] ?? "1:1"),
    res: model.resolutions.includes(form.res) ? form.res : (model.resolutions[0] ?? "1K"),
    quality: model.qualities.includes(form.quality) ? form.quality : model.default_quality,
    refs: form.refs.slice(0, moodboardLimit(model)),
  };
}

export function moodboardLimit(model: Model | undefined): number {
  return model?.moodboard_max || MOODBOARD;
}

export function toJob(form: EditorialForm): Omit<JobItem, "name" | "key"> {
  const { refs, prompt, ...choices } = form;
  return {
    action: "free.generate",
    fields: { ...choices, prompt: prompt.trim() },
    files: refs.map((r) => ({ field: "references", upload: r.id })),
  };
}

export function frameStyle(aspect: string): { aspectRatio: string; width: string } {
  const [w = 3, h = 4] = aspect.split(":").map(Number);
  return { aspectRatio: `${w} / ${h}`, width: h > w ? "min(72%, 380px)" : "min(92%, 640px)" };
}
