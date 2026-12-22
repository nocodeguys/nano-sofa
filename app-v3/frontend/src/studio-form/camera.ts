/* The seven product-page frames, and what else changes when a frame, a background
   or a kind of shot is chosen. */
import {
  CLOSE_REGIONS_BED,
  CLOSE_REGIONS_SOFA,
  DETAIL_REGIONS_CORNER,
  DETAIL_REGIONS_FABRIC,
  type Option,
} from "@/lib/options";
import type { Background } from "./catalogue";
import type { Form } from "./form";

export interface Frame {
  id: string;
  name: string;
  hint: string;
  shot: string;
  yaw: string;
  height: string;
  region?: string;
}

/** What a shop shows per product. One click sets shot, angle, height and region; lens and
    depth follow the shot. A room is a choice of background, not of camera. */
const FRAMES: Frame[] = [
  { id: "hero", name: "3/4 hero", hint: "główne zdjęcie", shot: "hero", yaw: "34_left", height: "eye" },
  { id: "front", name: "Front", hint: "na wprost", shot: "hero", yaw: "front", height: "eye" },
  { id: "side", name: "Bok", hint: "profil", shot: "hero", yaw: "side_left", height: "eye" },
  { id: "back", name: "Tył", hint: "od tyłu", shot: "hero", yaw: "back", height: "eye" },
  { id: "top", name: "Z góry", hint: "45°, aranżacja", shot: "hero", yaw: "34_left", height: "overhead" },
  { id: "close", name: "Zbliżenie", hint: "", shot: "close_up", yaw: "34_left", height: "eye" },
  {
    id: "fabric",
    name: "Tkanina",
    hint: "makro splotu",
    shot: "detail_fabric",
    yaw: "front",
    height: "eye",
    region: "weave",
  },
];

export function framesFor(kind: Form["kind"]): Frame[] {
  const close =
    kind === "bed"
      ? { hint: "narożnik wezgłowia", region: "bed_corner_head" }
      : { hint: "podłokietnik", region: "sofa_armrest" };
  return FRAMES.map((f) => (f.id === "close" ? { ...f, ...close } : f));
}

/** The frame the present settings amount to, or null for own settings. Lens and depth do not count. */
export function matchFrame(form: Form): Frame | null {
  return (
    framesFor(form.kind).find(
      (f) =>
        f.shot === form.shot &&
        f.height === form.height &&
        (f.region ? f.region === form.detailRegion : f.yaw === form.yaw),
    ) ?? null
  );
}

function lockedCamera(background: Background) {
  return { lens: background.camera.lens ?? "85mm_product", dof: background.camera.dof ?? "deep" };
}

export function framePatch(frame: Frame, background: Background): Partial<Form> {
  const patch: Partial<Form> = {
    shot: frame.shot,
    yaw: frame.yaw,
    height: frame.height,
    preserveBaseCamera: false,
  };
  if (frame.region) patch.detailRegion = frame.region;
  if (frame.shot === "detail_fabric") return { ...patch, lens: "100mm_macro", dof: "macro_shallow" };
  if (frame.shot === "close_up") return { ...patch, lens: "85mm_product", dof: "shallow" };
  if (background.locked) return { ...patch, ...lockedCamera(background) };
  return { ...patch, lens: "50mm_natural", dof: "standard" };
}

/** Onto a catalogue backdrop: its camera. Off it: the one for rooms. The shot stays the person's. */
export function backgroundPatch(from: Background, to: Background): Partial<Form> {
  if (to.locked && !from.locked) return { bg: to.id, ...lockedCamera(to), height: to.camera.height ?? "eye" };
  if (!to.locked && from.locked) return { bg: to.id, lens: "50mm_natural", dof: "standard" };
  return { bg: to.id };
}

/** The parts of the product a tight shot can show; null for a shot of the whole product. */
export function regionsFor(shot: string, kind: Form["kind"]): Option[] | null {
  if (shot === "detail_fabric") return DETAIL_REGIONS_FABRIC;
  if (shot === "detail_corner") return DETAIL_REGIONS_CORNER;
  if (shot === "close_up") return kind === "bed" ? CLOSE_REGIONS_BED : CLOSE_REGIONS_SOFA;
  return null;
}

export function shotPatch(shot: string, form: Form): Partial<Form> {
  const regions = regionsFor(shot, form.kind);
  if (!regions) return { shot };
  const wide = form.lens === "35mm_wide" || form.lens === "50mm_natural";
  const close = shot === "close_up";
  const first = close ? (form.kind === "bed" ? "bed_corner_head" : "sofa_corner") : regions[0]?.id;
  return {
    shot,
    lens: wide ? (close ? "85mm_product" : "100mm_macro") : form.lens, // never a shorter lens than now
    dof: close ? "shallow" : "macro_shallow",
    detailRegion: regions.some((r) => r.id === form.detailRegion) ? form.detailRegion : (first ?? ""),
  };
}
