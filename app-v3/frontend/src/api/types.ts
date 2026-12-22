import type { components } from "./schema";

type Schemas = components["schemas"];
export type Batch = Schemas["BatchOut"];
export type BatchSummary = Schemas["BatchSummary"];
export type Item = Schemas["ItemOut"];
export type Step = Schemas["StepOut"];
export type Upload = Schemas["UploadOut"];
export type User = Schemas["UserOut"];
export type JobOrder = Schemas["JobIn"];
export type JobItem = Schemas["JobItemIn"];
export type SystemStatus = Schemas["SystemStatus"];

/** What the engine answers for a finished step. Which fields are there depends on the action. */
export interface StepResult {
  image_url?: string;
  mask_url?: string;
  video_url?: string;
  image_ref?: string;
  mask_ref?: string;
  generation_id?: string;
  warning?: string;
  coverage?: number;
  elapsed_ms?: number;
  width?: number;
  height?: number;
  resolution?: string;
  format?: string;
  [key: string]: unknown;
}

// ---- the catalogue (app-v2/catalog.json + color_index) ----
export interface Material {
  id: string;
  name_pl: string;
  noun_en: string;
  texture_en: string;
  tex?: string;
  note?: string;
  avoid_en?: string[];
  [key: string]: unknown;
}

export interface Colour {
  id: string;
  name_pl: string;
  hex: string;
  prompt_en: string;
  fabric: boolean;
  covers: string;
  collection: string;
  code: string;
  material: string;
  fabric_code: string;
  hex_verified: boolean;
}

export interface Collection {
  id: string;
  name_pl?: string;
  material?: string;
  codes: { code: string; hex: string; name_pl?: string; [key: string]: unknown }[];
  [key: string]: unknown;
}

export interface Backdrop {
  id: string;
  name_pl: string;
  hex?: string;
  prompt_en: string;
  plate?: string;
  locks?: Record<string, string>;
  normalize?: Record<string, unknown>;
  transparent?: boolean;
  aliases?: string[];
  [key: string]: unknown;
}

export interface Scene {
  id: string;
  name_pl: string;
  prompt_en: string;
  [key: string]: unknown;
}

export interface Catalogue {
  materials: Material[];
  colors: Record<string, unknown>[];
  collections: Collection[];
  backdrops: Backdrop[];
  scenes: Scene[];
  color_index: Colour[];
  [key: string]: unknown;
}

export type Page = "studio" | "editorial" | "lab" | "retusz" | "meli";

export type AppConfig = Omit<Schemas["AppConfig"], "catalog" | "default_models"> & {
  catalog: Catalogue;
  default_models: Record<Page, string>;
};

/** One model of /api/engine/config, …/retusz/config or …/meli/config. */
export interface Model {
  id: string;
  label: string;
  short: string;
  tier: string;
  engine: "gemini" | "openrouter" | "openai";
  deprecated: boolean;
  product: boolean;
  max_refs: number;
  moodboard_max: number;
  max_resolution: string;
  supports_resolution_param: boolean;
  resolutions: string[];
  aspects: string[];
  qualities: string[];
  default_quality: string;
  price_hint: string;
  pricing: Record<string, number>;
  note: string;
}

export interface EngineConfig {
  models: Model[];
  default_model: string;
  editorial_models: Model[];
  editorial_default_model: string;
  lab_models: Model[];
  lab_default_model: string;
  eta_seed: Record<string, Record<string, [number, number]>>;
}
