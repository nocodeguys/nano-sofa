/* What the Retusz form holds and how it becomes an order. No React here. */
import type { Colour, Item, JobItem, Material, Step, StepResult, Upload } from "@/api/types";
import { currentStep, resultOf } from "@/lib/batch";
import { fileSlug } from "@/lib/format";

export type Mode = "recolor" | "cutout" | "upscale";

export interface RetuszConfig {
  models: { id: string; label: string; prices: Record<string, number>; note: string }[];
  default_model: string;
  upscale_sizes: string[];
  /** `photo`: the catalogue has a close-up of this fabric */
  materials: { id: string; name_pl: string; photo: boolean }[];
}

export interface RetuszForm {
  mode: Mode;
  product: string;
  name: string;
  /** "" = the default model */
  model: string;
  maskTarget: string;
  /** a mask the person sent; it wins over the one made here */
  ownMask: Upload | null;
  colourId: string;
  hex: string;
  /** change the weave only */
  keepColour: boolean;
  materialId: string;
  /** own fabric photos: a flat close-up, the same fabric on a fold */
  fabric: [Upload | null, Upload | null];
  note: string;
  strict: boolean;
  crop: boolean;
  shadow: boolean;
  size: string;
}

export const EMPTY_FORM: RetuszForm = {
  mode: "recolor",
  product: "sofa",
  name: "",
  model: "",
  maskTarget: "upholstery",
  ownMask: null,
  colourId: "",
  hex: "",
  keepColour: false,
  materialId: "",
  fabric: [null, null],
  note: "",
  strict: true,
  crop: true,
  shadow: true,
  size: "4K",
};

export const MODES: { value: Mode; label: string; verb: string }[] = [
  { value: "recolor", label: "Kolor i tkanina", verb: "Zmień w masce" },
  { value: "cutout", label: "Packshot bez tła", verb: "Wytnij produkt" },
  { value: "upscale", label: "Upscale", verb: "Powiększ" },
];

/** Google refuses 8K from a smaller picture. */
const MIN_EDGE_FOR_8K = 1800;
const HEX = /^#?[0-9a-fA-F]{6}$/;

export const longEdge = (photo: Upload) => Math.max(photo.width, photo.height);
export const tooSmallFor = (size: string, photo: Upload | null) =>
  size === "8K" && !!photo && longEdge(photo) < MIN_EDGE_FOR_8K;

/** The size (and so the price) of an edit that keeps the photo as it is. */
export function editSize(form: RetuszForm, photo: Upload | null): string {
  if (form.mode === "upscale") return form.size;
  if (form.mode === "recolor" && form.crop) return "2K"; // the cut-out piece is scaled up to 2K
  return maskSize(photo);
}
export const maskSize = (photo: Upload | null) => (photo && longEdge(photo) > 1200 ? "2K" : "1K");

/** The mask to use: the person's own file, or one made by an earlier step. */
export type Mask = { url: string; own?: Upload; ref?: string; coverage?: number; warning?: string };

export function maskOf(form: RetuszForm, items: Item[]): Mask | null {
  if (form.ownMask) return { url: form.ownMask.url, own: form.ownMask };
  for (const item of items.toReversed()) {
    const result = resultOf(currentStep(item, "mask"));
    if (result?.mask_url)
      return {
        url: result.mask_url,
        ref: result.mask_ref,
        coverage: result.coverage,
        warning: result.warning,
      };
  }
  return null;
}

/** Why the edit cannot be ordered yet; null = ready. */
export function missing(form: RetuszForm, photo: Upload | null, mask: Mask | null): string | null {
  if (!photo) return "Wgraj zdjęcie (sekcja 01).";
  if (form.mode === "upscale" && tooSmallFor(form.size, photo))
    return "Do 8K potrzebne jest zdjęcie co najmniej ~2K. Najpierw powiększ je do 4K, a potem wynik do 8K.";
  if (form.mode !== "recolor") return null;
  if (!mask) return "Najpierw zaznacz tapicerkę (albo wgraj własną maskę).";
  if (form.keepColour && !form.materialId) return "Przy „zachowaj obecny kolor” wybierz tkaninę (krok 3).";
  if (!form.keepColour && !form.colourId && !HEX.test(form.hex.trim()))
    return "Wybierz kolor z katalogu albo wpisz HEX.";
  return null;
}

const on = (value: boolean) => (value ? "1" : "0");

function job(form: RetuszForm, photo: Upload, action: string, name: string): JobItem {
  return {
    action,
    key: action === "retusz.mask" ? "mask" : "render",
    name,
    upload_id: photo.id,
    params: { form },
    fields: { product: form.product, ...(form.model && { model: form.model }) },
    files: [{ field: "image", upload: photo.id }],
  };
}

export function maskJob(form: RetuszForm, photo: Upload): JobItem {
  const order = job(form, photo, "retusz.mask", "maska");
  return { ...order, fields: { ...order.fields, target: form.maskTarget } };
}

export function editJob(form: RetuszForm, photo: Upload, mask: Mask | null, colour?: Colour): JobItem {
  if (form.mode === "cutout") {
    const order = job(form, photo, "retusz.cutout", "bez tła");
    return { ...order, fields: { ...order.fields, shadow: on(form.shadow), output_format: "png" } };
  }
  if (form.mode === "upscale") {
    const order = job(form, photo, "retusz.upscale", `upscale ${form.size}`);
    return { ...order, fields: { ...order.fields, size: form.size } };
  }
  const name = form.keepColour ? "tkanina" : (colour?.name_pl ?? form.hex.trim());
  const order = job(form, photo, "retusz.recolor", name);
  const fields: Record<string, string> = {
    ...order.fields,
    material_id: form.materialId,
    note: form.note,
    strict: on(form.strict),
    crop: on(form.crop),
  };
  if (form.keepColour) fields.keep_color = "1";
  else if (form.colourId) fields.color_id = form.colourId;
  else fields.custom_hex = form.hex.trim();
  const files = [...(order.files ?? [])];
  if (mask?.own) files.push({ field: "mask", upload: mask.own.id });
  else fields.mask_ref = mask?.ref ?? "";
  const [flat, fold] = form.materialId ? form.fabric : [null, null];
  if (flat) files.push({ field: "fabric_image", upload: flat.id });
  if (fold) files.push({ field: "fabric_image_2", upload: fold.id });
  return { ...order, fields, files };
}

/** "greige · Bouclé · wycinek": what this edit did. */
export function editLabel(step: Step | undefined, materials: Material[]): string {
  if (!step) return "";
  const r = resultOf(step) as (StepResult & Record<string, unknown>) | null;
  if (step.action === "retusz.mask") return "maska";
  if (step.action === "retusz.cutout") return "bez tła";
  if (step.action === "retusz.upscale") return `upscale ${r?.size ?? step.fields.size}`;
  if (!r) return "kolor w masce";
  const fabric = materials.find((m) => m.id === r.material)?.name_pl ?? r.material;
  return [
    r.keep_color ? "obecny kolor" : r.color,
    fabric,
    r.material && !r.fabric_photo && "bez zdjęcia tkaniny",
    r.fabric_source === "upload" && `własne zdjęcia ×${r.fabric_photos}`,
    r.fabric_source === "catalog" && `zdjęcia z katalogu ×${r.fabric_photos}`,
    r.crop && "wycinek",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function fileName(form: RetuszForm, label: string, format: string | undefined): string {
  return `retusz-${fileSlug(form.name, label) || "zdjecie"}.${format ?? "jpg"}`;
}

/** What the person sees while an edit is being made. */
export function workingText(step: Step): string {
  const f = step.fields;
  if (step.action === "retusz.mask")
    return f.target === "product" ? "Zaznaczam produkt…" : "Zaznaczam tapicerkę…";
  if (step.action === "retusz.cutout") return "Wycinam produkt…";
  if (step.action === "retusz.upscale") return `Powiększam do ${f.size}…`;
  if (f.keep_color === "1") return "Zmieniam tkaninę w masce…";
  return f.material_id ? "Zmieniam kolor i tkaninę…" : "Zmieniam kolor w masce…";
}
