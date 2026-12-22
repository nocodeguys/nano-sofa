/* Presets: a whole configuration under a name, kept in this browser in the format of
   the old app. Photos and the seed are not part of a preset. */
import {
  BED_ACCENTS,
  BEDDING_PRESETS,
  CAMERA_HEIGHTS,
  CAMERA_YAWS,
  DENSITY_LEVELS,
  DEPTHS_OF_FIELD,
  LEGS,
  LENSES,
  type Option,
  SHADOWS,
  SHOT_TYPES,
  THROW_PRESETS,
  TIDY_LEVELS,
  TIMES_OF_DAY,
} from "@/lib/options";
import { backgroundId, type StudioCatalogue } from "./catalogue";
import { type Form, START } from "./form";

export const PRESETS_KEY = "nano-sofa-v2-presets";
export interface Preset {
  name: string;
  params: Record<string, unknown>;
}

const FIELDS = [
  "kind",
  "color",
  "colorCustom",
  "colorCustomHex",
  "mat",
  "matNotes",
  "size",
  "legs",
  "bedLegs",
  "cam",
  "lens",
  "tod",
  "shadow",
  "shot",
  "yaw",
  "height",
  "dof",
  "detailRegion",
  "bg",
  "bgNote",
  "refsLock",
  "preserveBaseCamera",
  "bedding",
  "beddingCustom",
  "throw",
  "tidy",
  "density",
  "accents",
  "bedNote",
  "model",
  "aspect",
  "res",
  "outputFormat",
  "outputQuality",
] as const satisfies (keyof Form)[];

const CHOICES: Partial<Record<keyof Form, Option[]>> = {
  legs: LEGS,
  lens: LENSES,
  tod: TIMES_OF_DAY,
  shadow: SHADOWS,
  shot: SHOT_TYPES,
  yaw: CAMERA_YAWS,
  height: CAMERA_HEIGHTS,
  dof: DEPTHS_OF_FIELD,
  bedding: BEDDING_PRESETS,
  throw: THROW_PRESETS,
  tidy: TIDY_LEVELS,
  density: DENSITY_LEVELS,
};

export function toPreset(name: string, form: Form): Preset {
  return { name, params: Object.fromEntries(FIELDS.map((key) => [key, form[key]])) };
}

export function isPreset(value: unknown): value is Preset {
  const preset = value as Preset | null;
  return typeof preset?.name === "string" && !!preset.params && typeof preset.params === "object";
}

/** Presets from before the one background list carry env / catalog / catalogProfile. */
function modernise(old: Record<string, unknown>, catalogue: StudioCatalogue): Record<string, unknown> {
  const params = { ...old };
  if (params.bg === undefined)
    params.bg = backgroundId(catalogue, params.catalog ? params.catalogProfile : params.env) || "ivory";
  // the server ignored the camera of these and always used this one
  if (params.catalog === true) Object.assign(params, { lens: "85mm_product", dof: "deep", height: "eye" });
  return params;
}

/** What a preset changes in the form, and the names of what the catalogue no longer has.
    Anything missing or unknown leaves the present choice alone. */
export function readPreset(
  preset: Preset,
  catalogue: StudioCatalogue,
): { patch: Partial<Form>; gone: string[] } {
  const params = modernise(preset.params, catalogue);
  const patch: Record<string, unknown> = {};
  const gone: string[] = [];
  for (const key of FIELDS) {
    const value = params[key];
    const example = START[key];
    if (typeof value !== typeof example || Array.isArray(value) !== Array.isArray(example)) continue;
    if (CHOICES[key] && !CHOICES[key].some((o) => o.id === value)) continue;
    patch[key] = value;
  }
  if (patch.kind !== "bed" && patch.kind !== "sofa") delete patch.kind;
  if (Array.isArray(patch.accents))
    patch.accents = patch.accents.filter((id) => BED_ACCENTS.some((a) => a.id === id));

  const missing = (key: "color" | "mat" | "bg", word: string, exists: boolean) => {
    if (patch[key] === undefined || exists) return;
    gone.push(`${word} „${patch[key]}”`);
    delete patch[key];
  };
  missing("color", "kolor", patch.color === "custom" || catalogue.colours.some((c) => c.id === patch.color));
  missing(
    "mat",
    "materiał",
    catalogue.fabrics.some((f) => f.id === patch.mat),
  );
  const background = backgroundId(catalogue, patch.bg);
  missing("bg", "tło", !!background);
  if (background) patch.bg = background;
  return { patch: patch as Partial<Form>, gone };
}

/** Saved or imported presets replace those of the same name. */
export function mergePresets(old: Preset[], incoming: Preset[]): Preset[] {
  const names = new Set(incoming.map((p) => p.name));
  return [...old.filter((p) => !names.has(p.name)), ...incoming];
}
