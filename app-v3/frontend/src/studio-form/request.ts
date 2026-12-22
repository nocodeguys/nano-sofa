/* The one place that turns the form into orders for the engine. The JSON tab shows
   exactly what these functions return. */
import type { JobItem } from "@/api/types";
import { framePatch, framesFor, matchFrame } from "./camera";
import { type Background, hexInWords, isHex } from "./catalogue";
import { type Choices, type Form, legsShown, likeBase, ownColourText } from "./form";

type FileRef = NonNullable<JobItem["files"]>[number];
export interface Render {
  action: string;
  fields: Record<string, string>;
  files: FileRef[];
}

export const TIGHT_SHOTS = ["close_up", "detail_fabric", "detail_corner"];

function cameraFields(form: Form) {
  return {
    cam: form.cam,
    lens: form.lens,
    tod: form.tod,
    shadow: form.shadow,
    shot: form.shot,
    yaw: form.yaw,
    height: form.height,
    dof: form.dof,
    detail_region: form.detailRegion,
  };
}

function beddingFields(form: Form): Record<string, string> {
  if (form.kind !== "bed") return {};
  return {
    bedding: form.bedding,
    bedding_custom: form.beddingCustom,
    throw: form.throw,
    tidy: form.tidy,
    density: form.density,
    accents: form.accents.join(","),
    bed_note: form.bedNote,
  };
}

/** Everything that does not depend on the colour or the background. */
function commonFields(form: Form): Record<string, string> {
  return {
    ...(form.quality ? { quality: form.quality } : {}),
    kind: form.kind,
    product_name: form.product.trim(),
    mat_notes: form.matNotes,
    size: form.size,
    legs: legsShown(form) ? form.legs : "keep",
    ...cameraFields(form),
    ...beddingFields(form),
    model: form.model,
    aspect: form.aspect,
    res: form.res,
    seed: form.seed,
    output_format: form.outputFormat,
    output_quality: String(form.outputQuality),
  };
}

function backgroundFields(form: Form): Record<string, string> {
  return { background: form.bg, ...(form.bg === "custom" ? { env_note: form.bgNote } : {}) };
}

/** The room to stand in: the last render (when asked) or the own photo. A catalogue backdrop has its own plate. */
function scene(form: Form, background: Background, lastRender: string): Pick<Render, "fields" | "files"> {
  if (background.locked) return { fields: {}, files: [] };
  if (lastRender)
    return { fields: { scene_from_render: "1" }, files: [{ field: "scene_image", output: lastRender }] };
  if (form.bg === "custom" && form.bgPhoto)
    return { fields: {}, files: [{ field: "scene_image", upload: form.bgPhoto.id }] };
  return { fields: {}, files: [] };
}

const basePhoto = (form: Form): FileRef[] =>
  form.base ? [{ field: "base_image", upload: form.base.id }] : [];

/** "Generuj wariant": one photo exactly as the form says. */
export function photoRender({ form, background }: Choices, lastRender = ""): Render {
  const room = scene(form, background, lastRender);
  const references = background.locked ? [] : form.refs.filter((r) => r !== null);
  return {
    action: "studio.generate",
    fields: {
      ...commonFields(form),
      color: form.color,
      mat: form.mat,
      color_custom: ownColourText(form),
      ...backgroundFields(form),
      ...room.fields,
      ...(references.length && form.refsLock ? { refs_lock: "1" } : {}),
      ...(!background.locked && likeBase(form) ? { preserve_base: "1" } : {}),
    },
    files: [
      ...basePhoto(form),
      ...room.files,
      ...references.map((r) => ({ field: "references", upload: r.id })),
    ],
  };
}

export interface Finish {
  /** a colour id, or an own "#RRGGBB" */
  colour: string;
  fabric: string;
}

function finishFields({ colour, fabric }: Finish, form: Form): Record<string, string> {
  const own = isHex(colour);
  return {
    color: own ? "custom" : colour,
    mat: fabric,
    color_custom: own ? hexInWords(colour) : ownColourText(form),
  };
}

/** The first colour of Warianty: a photo without moodboards, in the first chosen finish. */
export function firstColour({ form, background }: Choices, finish: Finish, lastRender = ""): Render {
  const room = scene(form, background, lastRender);
  return {
    action: "studio.generate",
    fields: {
      ...commonFields(form),
      ...finishFields(finish, form),
      ...backgroundFields(form),
      ...room.fields,
    },
    files: [...basePhoto(form), ...room.files],
  };
}

/** The same photograph in another finish: angle, background and size come from the source photo. */
export function recolour({ form }: Choices, finish: Finish, source: FileRef[] = []): Render {
  return {
    action: "studio.variant",
    fields: { ...commonFields(form), ...finishFields(finish, form) },
    files: source,
  };
}

/** A later colour of Warianty. The server adds the picture of the first colour as the field `from_first`.
    A recolour has no transparency, so on a transparent background each colour is a new photo with the
    first one as its scene. */
export function nextColour(choices: Choices, finish: Finish): Render & { from_first: string } {
  if (!choices.background.transparent) return { ...recolour(choices, finish), from_first: "source_image" };
  const { form } = choices;
  return {
    action: "studio.generate",
    fields: {
      ...commonFields(form),
      ...finishFields(finish, form),
      ...backgroundFields(form),
      scene_from_render: "1",
    },
    files: basePhoto(form),
    from_first: "scene_image",
  };
}

/** "Generuj cały zestaw": the seven frames, everything else as in the form. */
export function frameRenders(choices: Choices): { id: string; name: string; render: Render }[] {
  return framesFor(choices.form.kind).map((frame) => {
    const form = { ...choices.form, ...framePatch(frame, choices.background) };
    return { id: frame.id, name: frame.name, render: photoRender({ ...choices, form }) };
  });
}

// ---- what the model gets to see ----
export interface Sent {
  role: string;
  label: string;
  source: string;
}

/** The pictures the engine attaches, in its order and under the model's limit
    (plan_reference_slots in app/core/generator.py decides; this tells the person beforehand). */
export function pictureBudget(
  choices: Choices,
  lastRender = "",
): { sent: Sent[]; dropped: Sent[]; cap: number } {
  const { form, background, colour, model } = choices;
  const tight = TIGHT_SHOTS.includes(form.shot);
  const refs = choices.fabric?.refs ?? {};
  const hex = (form.color === "custom" ? form.colorCustomHex : (colour?.hex ?? "")).toUpperCase();
  const want: Sent[] = [];
  const add = (role: string, label: string, source: string) => want.push({ role, label, source });

  add("base_product", "zdjęcie bazowe", form.base?.name ?? "base");
  if (!background.locked && lastRender) add("scene", "poprzedni render jako scena", "ostatni render");
  else if (!background.locked && form.bg === "custom" && form.bgPhoto)
    add("scene", "własne zdjęcie tła", form.bgPhoto.name);
  else if (background.locked && background.plate && !tight)
    add("scene", "plansza cykloramy", background.plate);

  const moodboards = background.locked ? [] : form.refs.filter((r) => r !== null);
  const lead = form.refsLock ? moodboards.shift() : undefined;
  if (lead) add("extra_reference_1", "wzorzec (reference lock)", lead.name);
  if (refs.macro) add("material_macro", "makro tkaniny", form.mat);
  if (hex) add("color_patch", "plamka koloru", hex);
  if (form.shot === "close_up" && background.kind === "backdrop" && background.hex)
    add("backdrop_patch", "plamka tła", background.hex.toUpperCase());
  if (refs.left) add("material_left", "tkanina pod kątem (L)", form.mat);
  if (refs.right) add("material_right", "tkanina pod kątem (P)", form.mat);
  if (refs.behavior) add("material_behavior", "tkanina w świetle", form.mat);
  if (refs.application && !tight) add("material_application", "tkanina na meblu", form.mat);
  moodboards.forEach((m, i) => {
    add(`extra_reference_${i + (lead ? 2 : 1)}`, "moodboard", m.name);
  });

  const cap = Math.max(1, model.max_refs || 3);
  return { sent: want.slice(0, cap), dropped: want.slice(cap), cap };
}

/** The JSON tab: the order as it is sent, and the same in readable words. */
export function preview(choices: Choices, lastRender = "") {
  const { form, background, colour, fabric, size } = choices;
  const render = photoRender(choices, lastRender);
  const budget = pictureBudget(choices, lastRender);
  const photos = [form.base, form.bgPhoto, ...form.refs].filter((p) => p !== null);
  return {
    action: render.action,
    wire: {
      fields: render.fields,
      files: render.files.map((f) => ({
        field: f.field,
        name: f.upload ? photos.find((p) => p.id === f.upload)?.name : "ostatni render",
      })),
    },
    will_attach: budget.sent.map((r, i) => `${i + 1}. ${r.role} — ${r.label}`),
    dropped_over_cap: budget.dropped.map((r) => r.role),
    summary: {
      product: { type: form.kind, base: form.base?.name ?? null },
      variant: {
        color:
          form.color === "custom"
            ? { custom: form.colorCustom || null, hex: form.colorCustomHex || null }
            : { id: colour?.id, hex: colour?.hex },
        material: { id: fabric?.id, notes: form.matNotes || null },
        size: { id: size.id, dim: size.dim },
        legs: legsShown(form) ? form.legs : "disabled_for_bed",
      },
      scene: {
        background: {
          kind: background.kind,
          id: background.id,
          locked: background.locked,
          note: form.bg === "custom" ? form.bgNote || null : null,
        },
        camera_preset: matchFrame(form)?.id ?? null,
        shot: form.shot,
        detail_region: TIGHT_SHOTS.includes(form.shot) ? form.detailRegion : null,
        yaw: form.yaw,
        camera_height: form.height,
        depth_of_field: form.dof,
        lens: form.lens,
        time_of_day: background.locked ? "noon_neutral (katalog)" : form.tod,
        shadows: background.locked ? "soft_diffuse (katalog)" : form.shadow,
      },
      output: { model: form.model, aspect: form.aspect, resolution: form.res, seed: form.seed || null },
    },
  };
}
