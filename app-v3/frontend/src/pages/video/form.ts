/* The film form, and the formats each model can make. */
import type { JobItem, Upload } from "@/api/types";
import { money } from "@/lib/format";

export interface VideoModel {
  id: string;
  label: string;
  engine?: string;
  experimental?: boolean;
  price_per_second_usd: number;
  price_by_resolution?: Record<string, number>;
  resolutions: string[];
  aspect_ratios: string[];
  durations_seconds: number[];
  audio: boolean;
  notes?: string;
}

export interface VideoModels {
  models: VideoModel[];
  default_model: string;
  /** 1080p and 4k exist only in this shape and length */
  hd: { resolutions: string[]; aspect_ratio: string; duration_seconds: number };
}

export interface VideoForm {
  model: string;
  aspect: string;
  resolution: string;
  duration: number;
  prompt: string;
  negative: string;
  seed: string;
  image: Upload | null;
}

export const EMPTY: VideoForm = {
  model: "",
  aspect: "16:9",
  resolution: "720p",
  duration: 8,
  prompt: "",
  negative: "",
  seed: "",
  image: null,
};

type Limits = VideoModels["hd"];

/** This model chooses the length itself and has no exact price beforehand. */
export function isOmni(model: VideoModel | undefined): boolean {
  return model?.engine === "omni";
}

export function isHd(form: VideoForm, hd: Limits): boolean {
  return hd.resolutions.includes(form.resolution);
}

export function fitToModel(form: VideoForm, model: VideoModel | undefined): VideoForm {
  if (!model) return form;
  const pick = <T>(list: T[], wish: T, otherwise: T | undefined) =>
    list.includes(wish) ? wish : (otherwise ?? wish);
  return {
    ...form,
    model: model.id,
    aspect: pick(model.aspect_ratios, form.aspect, model.aspect_ratios[0]),
    resolution: pick(model.resolutions, form.resolution, model.resolutions[0]),
    duration: pick(model.durations_seconds, form.duration, model.durations_seconds.at(-1)),
  };
}

/** One format choice; the other two follow when high resolution needs it. */
export function choose(form: VideoForm, part: Partial<VideoForm>, hd: Limits): VideoForm {
  const next = { ...form, ...part };
  if (!isHd(next, hd)) return next;
  if (part.resolution) return { ...next, aspect: hd.aspect_ratio, duration: hd.duration_seconds };
  const allowed = next.aspect === hd.aspect_ratio && next.duration === hd.duration_seconds;
  return allowed ? next : { ...next, resolution: "720p" };
}

export function priceLabel(form: VideoForm, model: VideoModel | undefined): string {
  if (!model) return "";
  if (isOmni(model)) return "~";
  const perSecond = model.price_by_resolution?.[form.resolution] ?? model.price_per_second_usd;
  return money(perSecond * form.duration);
}

export function toJob(form: VideoForm): Omit<JobItem, "name" | "key"> {
  return {
    action: "video.generate",
    fields: {
      prompt: form.prompt.trim(),
      model: form.model,
      aspect: form.aspect,
      resolution: form.resolution,
      duration: String(form.duration),
      negative_prompt: form.negative.trim(),
      seed: form.seed,
    },
    files: form.image ? [{ field: "image", upload: form.image.id }] : [],
  };
}

export function formatLabel(form: VideoForm, model: VideoModel | undefined): string {
  return [form.aspect, form.resolution, isOmni(model) ? "" : `${form.duration} s`]
    .filter(Boolean)
    .join(" · ");
}
