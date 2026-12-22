/* The catalogue as the studio form needs it: ready names, and the backdrops, rooms
   and own photo in one list of backgrounds. */
import type { AppConfig, Colour } from "@/api/types";

export interface Fabric {
  id: string;
  name: string;
  prop: string;
  finish: string;
  /** the drawn texture in studio.css; "" = this fabric has none, show `photo` */
  tex: string;
  photo: string;
  /** which reference photos the engine can send */
  refs: Partial<Record<RefView, boolean>>;
}

export interface FabricCollection {
  id: string;
  name: string;
  fabric?: Fabric;
  colours: Colour[];
}

export interface Background {
  id: string;
  kind: "backdrop" | "scene" | "custom";
  name: string;
  hex: string;
  /** a CSS background */
  preview: string;
  /** colour of the floor on the card of a room */
  floor: string;
  prop: string;
  note: string;
  /** a catalogue backdrop: light, lens and height come from the profile */
  locked: boolean;
  transparent: boolean;
  plate: string;
  camera: { lens?: string; dof?: string; height?: string };
  aliases: string[];
}

export interface StudioCatalogue {
  colours: Colour[];
  groups: Colour[];
  collections: FabricCollection[];
  fabrics: Fabric[];
  backgrounds: Background[];
}

export type RefView = (typeof REF_VIEWS)[number];
export const REF_VIEWS = ["macro", "left", "right", "behavior", "application"] as const;
const DRAWN = ["boucle", "velvet", "linen", "weave", "chenille", "cremona", "leather", "corduroy"];

const OWN_PHOTO: Background = {
  id: "custom",
  kind: "custom",
  name: "Własne zdjęcie tła",
  hex: "",
  preview: "repeating-linear-gradient(135deg,#EDE9DF 0 8px,#F4F1EA 8px 16px)",
  floor: "",
  prop: "wgraj swoje wnętrze",
  note: "",
  locked: false,
  transparent: false,
  plate: "",
  camera: {},
  aliases: [],
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** "material-references/boucle-left.jpg" → its address, by fabric and view. */
function referencePhotos(files: Record<string, string>): Map<string, string> {
  const photos = new Map<string, string>();
  for (const [path, url] of Object.entries(files)) {
    const name = path.match(/^material-references\/(.+)\.[^.]+$/)?.[1];
    if (name) photos.set(name, url);
  }
  return photos;
}

export function readCatalogue({ catalog, files }: Pick<AppConfig, "catalog" | "files">): StudioCatalogue {
  const photos = referencePhotos(files);
  const fabrics = catalog.materials.map((m): Fabric => {
    const has = REF_VIEWS.filter((view) => photos.has(view === "macro" ? m.id : `${m.id}-${view}`));
    return {
      id: m.id,
      name: m.name_pl,
      prop: text(m.prop_pl),
      finish: text(m.finish_pl),
      tex: DRAWN.includes(m.tex ?? "") ? (m.tex as string) : "",
      photo: photos.get(m.id) ?? "",
      refs: Object.fromEntries(has.map((view) => [view, true])),
    };
  });
  const colours = catalog.color_index;
  const backdrops = catalog.backdrops.map(
    (b): Background => ({
      ...OWN_PHOTO,
      id: b.id,
      kind: "backdrop",
      name: b.name_pl,
      hex: b.hex ?? "",
      preview: text(b.preview),
      prop: "",
      note: text(b.note_pl),
      locked: !!b.locks,
      transparent: !!b.transparent,
      plate: b.plate ?? "",
      camera: (b.camera_defaults as Background["camera"] | undefined) ?? {},
      aliases: b.aliases ?? [],
    }),
  );
  const rooms = catalog.scenes.map(
    (s): Background => ({
      ...OWN_PHOTO,
      id: s.id,
      kind: "scene",
      name: s.name_pl,
      preview: text(s.preview),
      floor: text(s.acc),
      prop: text(s.prop_pl),
    }),
  );
  return {
    colours,
    groups: colours.filter((c) => !c.collection),
    collections: catalog.collections
      .map((c) => ({
        id: c.id,
        name: c.name_pl ?? c.id,
        fabric: fabrics.find((f) => f.id === c.material),
        colours: colours.filter((colour) => colour.collection === c.id),
      }))
      .filter((c) => c.colours.length > 0),
    fabrics,
    backgrounds: [...backdrops, ...rooms, OWN_PHOTO],
  };
}

/** An id of today or of an old preset → today's id, "" when there is none. */
export function backgroundId(catalogue: StudioCatalogue, id: unknown): string {
  const found = catalogue.backgrounds.find((b) => b.id === id || b.aliases.includes(String(id)));
  return found?.id ?? "";
}

// ---- own colours ----
export const isHex = (id: string) => /^#[0-9A-F]{6}$/.test(id);

/** "#abc", "abc", "aabbcc" → "#AABBCC"; anything else → "" */
export function normalizeHex(raw: string): string {
  let value = raw.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(value)) value = [...value].map((c) => c + c).join("");
  return /^[0-9A-F]{6}$/.test(value) ? `#${value}` : "";
}

/** What a hex field shows while someone types: "#" is added, a wrong character is not taken (null). */
export function typedHex(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  if (value === "") return "";
  return /^#?[0-9A-F]{0,6}$/.test(value) ? `#${value.replace("#", "")}` : null;
}

export const hexInWords = (hex: string) => `exact upholstery colour hex ${hex}`;
