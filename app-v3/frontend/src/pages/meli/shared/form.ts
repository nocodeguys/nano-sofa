/* What both Meli pages hold: the wood colour, how much it covers, the model. No React here. */
import type { Upload } from "@/api/types";

export type Engine = "gemini" | "openrouter";
export type Opacity = "auto" | number;

export interface MeliColour {
  id: string;
  name_pl: string;
  hex: string;
  finish: "stain" | "opaque";
  opacity: number | null;
  group: string;
  /** pictures of the real finish (addresses the browser can open) */
  references: string[];
}

export interface MeliModel {
  id: string;
  engine: Engine;
  label: string;
  max_refs: number;
  price_hint: string;
  resolutions: string[];
  qualities: string[];
  default_quality: string;
}

export interface MeliConfig {
  palette: MeliColour[];
  opacity_levels: { value: number; name: string }[];
  models: MeliModel[];
  default_model: string;
  default_gemini_model: string | null;
}

export interface MeliForm {
  engine: Engine;
  /** "" = the default model of the engine */
  model: string;
  resolution: string;
  quality: string;
  /** "" = own colour */
  colourId: string;
  name: string;
  hex: string;
  samples: Upload[];
  opacity: Opacity;
  /** name of the bed, for file names */
  product: string;
}

export const EMPTY_FORM: MeliForm = {
  engine: "gemini",
  model: "",
  resolution: "2K",
  quality: "",
  colourId: "",
  name: "",
  hex: "",
  samples: [],
  opacity: "auto",
  product: "",
};

export const MAX_SAMPLES = 4;
export const DEFAULT_LEVELS = [10, 30, 55, 80, 100].map((value) => ({ value, name: String(value) }));
const HEX = /^#?[0-9a-fA-F]{6}$/;
const isHex = (text: string) => HEX.test(text.trim());

/** Everything that follows from the form and the catalogue. */
export interface MeliChoice {
  colour: MeliColour | null;
  hasSamples: boolean;
  /** what "auto" means now; null = as on the sample photos */
  autoLevel: number | null;
  level: number | null;
  colourLabel: string;
  model: MeliModel | null;
  resolution: string;
  quality: string;
}

function pickModel(models: MeliModel[], form: MeliForm, engine: Engine, config: MeliConfig | undefined) {
  const own = models.filter((m) => m.engine === engine);
  const usual = engine === "gemini" ? config?.default_gemini_model : config?.default_model;
  return own.find((m) => m.id === form.model) ?? own.find((m) => m.id === usual) ?? own[0] ?? null;
}

export function resolve(
  form: MeliForm,
  config: MeliConfig | undefined,
  engine: Engine,
  palette: MeliColour[],
): MeliChoice {
  const colour = palette.find((c) => c.id === form.colourId) ?? null;
  const hasSamples = (colour ? colour.references : form.samples).length > 0;
  const model = pickModel(config?.models ?? [], form, engine, config);
  // As the engine does it: only a catalogue colour can take the coverage from its photos.
  const usual = colour?.finish === "opaque" ? 80 : 30;
  const fromPhotos = !!colour && hasSamples && (model?.max_refs ?? 2) > 1;
  const autoLevel = colour?.opacity ?? (fromPhotos ? null : usual);
  const sizes = model?.resolutions ?? ["auto"];
  const qualities = model?.qualities ?? [];
  return {
    colour,
    hasSamples,
    autoLevel,
    level: form.opacity === "auto" ? autoLevel : form.opacity,
    colourLabel: colour?.name_pl ?? (form.name.trim() || form.hex.trim() || (hasSamples ? "wg próbki" : "")),
    model,
    resolution: sizes.includes(form.resolution)
      ? form.resolution
      : sizes.includes("2K")
        ? "2K"
        : (sizes[0] ?? ""),
    quality: qualities.includes(form.quality) ? form.quality : (model?.default_quality ?? ""),
  };
}

/** Why the colour cannot be used yet; null = ready. */
export function missingColour(form: MeliForm, choice: MeliChoice): string | null {
  if (!choice.model) return "Wybierz model.";
  if (choice.colour) return null;
  if (form.hex.trim() && !isHex(form.hex)) return "HEX koloru ma postać #A67B5B — sześć znaków 0–9, A–F.";
  if (!form.name.trim() && !isHex(form.hex) && !form.samples.length)
    return "Wybierz kolor z palety albo podaj własny (nazwa, HEX lub zdjęcie próbki).";
  return null;
}

/** The fields of a recolour, without the photo and the samples. */
export function recolorFields(form: MeliForm, choice: MeliChoice): Record<string, string> {
  const fields: Record<string, string> = {
    model: choice.model?.id ?? "",
    res: choice.resolution,
    product_name: form.product.trim(),
  };
  if (choice.colour) fields.color = choice.colour.id;
  else {
    // The engine needs a name or a HEX; samples alone get a neutral name.
    fields.custom_name =
      form.name.trim() || (isHex(form.hex) ? "" : "the wood colour of the attached finish photographs");
    fields.custom_hex = form.hex.trim();
  }
  if (form.opacity !== "auto") fields.opacity = String(form.opacity);
  if (choice.quality) fields.quality = choice.quality;
  return fields;
}

/** Uploads to send as samples: only an own colour has them, the catalogue adds its own. */
export function sampleIds(form: MeliForm, choice: MeliChoice): string[] {
  return choice.colour ? [] : form.samples.map((s) => s.id);
}
