/* What a person set in the form. The names are those of the presets saved in the
   browser, so they must not change. */
import type { Colour, Model, Upload } from "@/api/types";
import { SIZES_BED, SIZES_SOFA, type SizeOption } from "@/lib/options";
import { type Background, type Fabric, hexInWords, type StudioCatalogue } from "./catalogue";

export interface Form {
  base: Upload | null;
  bgPhoto: Upload | null;
  refs: (Upload | null)[];
  kind: "sofa" | "bed";
  /** the product's name: for file names and history, never for the prompt */
  product: string;
  color: string; // a colour id or "custom"
  colorCustom: string;
  colorCustomHex: string;
  mat: string;
  matNotes: string;
  size: string;
  legs: string;
  /** most beds stand on a plinth; this asks for visible legs */
  bedLegs: boolean;
  cam: string;
  lens: string;
  tod: string;
  shadow: string;
  shot: string;
  yaw: string;
  height: string;
  dof: string;
  detailRegion: string;
  bg: string;
  bgNote: string;
  /** the first reference decides camera, light and scene */
  refsLock: boolean;
  /** keep the angle and framing of the base photo */
  preserveBaseCamera: boolean;
  bedding: string;
  beddingCustom: string;
  throw: string;
  tidy: string;
  density: string;
  accents: string[];
  bedNote: string;
  model: string;
  quality: string;
  aspect: string;
  res: string;
  seed: string;
  outputFormat: string;
  outputQuality: number;
}

/** The start background is a catalogue backdrop, so the camera starts on its values. */
export const START: Form = {
  base: null,
  bgPhoto: null,
  refs: [],
  kind: "bed",
  product: "",
  color: "greige",
  colorCustom: "",
  colorCustomHex: "",
  mat: "boucle",
  matNotes: "",
  size: "160",
  legs: "keep",
  bedLegs: false,
  cam: "studio",
  lens: "85mm_product",
  tod: "noon_neutral",
  shadow: "soft_diffuse",
  shot: "hero",
  yaw: "34_left",
  height: "eye",
  dof: "deep",
  detailRegion: "weave",
  bg: "ivory",
  bgNote: "",
  refsLock: false,
  preserveBaseCamera: false,
  bedding: "linen_white",
  beddingCustom: "",
  throw: "none",
  tidy: "lived_in",
  density: "balanced",
  accents: [],
  bedNote: "",
  model: "",
  quality: "",
  aspect: "4:3",
  res: "1K",
  seed: "",
  outputFormat: "jpg",
  outputQuality: 82,
};

export const ASPECTS = [
  { id: "4:3", name: "4:3" },
  { id: "3:2", name: "3:2" },
  { id: "1:1", name: "1:1" },
  { id: "16:9", name: "16:9" },
  { id: "4:5", name: "4:5 — Instagram feed" },
  { id: "9:16", name: "9:16 — Instagram Stories" },
];

/** A form with everything its ids point to. */
export interface Choices {
  form: Form;
  background: Background;
  colour?: Colour;
  fabric?: Fabric;
  size: SizeOption;
  sizes: SizeOption[];
  model: Model;
  /** the model writes only the proportions it knows */
  aspects: typeof ASPECTS;
}

const known = <T extends { id: string }>(list: T[], id: string): T | undefined =>
  list.find((x) => x.id === id) ?? list[0];
const one = (list: string[], value: string, otherwise: string) => (list.includes(value) ? value : otherwise);

/** Make the choices fit the catalogue, the product and the model of this moment: a colour that is
    gone from the catalogue, a sofa size on a bed or 4K on a 1K model becomes the nearest valid one. */
export function settle(
  raw: Form,
  catalogue: StudioCatalogue,
  models: Model[],
  defaultModel: string,
): Choices {
  const sizes = raw.kind === "bed" ? SIZES_BED : SIZES_SOFA;
  const size = known(sizes, raw.size) as SizeOption;
  const background = known(catalogue.backgrounds, raw.bg) as Background;
  const fabric = known(catalogue.fabrics, raw.mat);
  const colour = raw.color === "custom" ? undefined : known(catalogue.colours, raw.color);
  const model = models.find((m) => m.id === raw.model) ?? (known(models, defaultModel) as Model);
  const aspects = ASPECTS.filter((a) => model.aspects.length === 0 || model.aspects.includes(a.id));
  const resolution = raw.res.split(" ")[0] ?? "";
  const form: Form = {
    ...raw,
    color: colour?.id ?? "custom",
    mat: fabric?.id ?? raw.mat,
    size: size.id,
    bg: background.id,
    model: model.id,
    res: one(model.resolutions, resolution, model.resolutions[0] ?? "1K"),
    quality: one(model.qualities, raw.quality, model.default_quality),
    aspect: one(
      aspects.map((a) => a.id),
      raw.aspect,
      aspects[0]?.id ?? "4:3",
    ),
  };
  return { form, background, colour, fabric, size, sizes, model, aspects };
}

/** Beds go without legs unless asked; sofas always send their choice. */
export const legsShown = (form: Form) => form.kind === "sofa" || form.bedLegs;

/** "Jak na zdjęciu" counts only while there is a photo to be like. */
export const likeBase = (form: Form) => !!form.base && form.preserveBaseCamera;

export function ownColourText(form: Form): string {
  const words = form.colorCustom.trim();
  if (!form.colorCustomHex.trim()) return words;
  const hex = hexInWords(form.colorCustomHex.trim());
  return words ? `${words} (${hex})` : hex;
}
