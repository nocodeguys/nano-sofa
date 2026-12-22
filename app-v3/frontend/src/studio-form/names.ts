/* What the pages write beside each ordered picture, and the file names made from it. */
import type { Item } from "@/api/types";
import { fileSlug, stem } from "@/lib/format";
import { isHex } from "./catalogue";
import type { Choices } from "./form";
import type { Finish } from "./request";

/** Kept in `Item.params`, so a name does not change with the form. */
export interface Note {
  /** "v3", "anchor", "bok": the first word of the file name */
  tag: string;
  /** a colour id, "custom" or an own "#RRGGBB" */
  color: string;
  hex: string;
  colourName: string;
  fabricCode: string;
  material: string;
  materialName: string;
  product: string;
  background: string;
  /** Seria: which source photo, and its picture when it is an earlier render */
  source?: number;
  sourceUrl?: string;
  /** the set of frames: the name of this one */
  frame?: string;
}

export function noteOf(choices: Choices, tag: string, catalogue: NoteCatalogue, finish?: Finish): Note {
  const { form } = choices;
  const id = finish?.colour ?? form.color;
  const colour = catalogue.colours.find((c) => c.id === id);
  const fabric = catalogue.fabrics.find((f) => f.id === (finish?.fabric ?? form.mat));
  return {
    tag,
    color: id,
    hex: isHex(id) ? id : id === "custom" ? form.colorCustomHex : (colour?.hex ?? ""),
    colourName: colour?.name_pl ?? (isHex(id) ? id : "własny odcień"),
    fabricCode: colour?.fabric_code ?? "",
    material: fabric?.id ?? "",
    materialName: fabric?.name ?? "",
    product: form.product.trim(),
    background: form.bg,
  };
}

interface NoteCatalogue {
  colours: { id: string; name_pl: string; hex: string; fabric_code: string }[];
  fabrics: { id: string; name: string }[];
}

export const readNote = (item: Pick<Item, "params">): Partial<Note> => item.params as Partial<Note>;

function slug(note: Partial<Note>): string {
  const colour = note.color === "custom" ? note.hex : note.fabricCode || note.color;
  return fileSlug(note.product, colour, note.material, note.background) || "render";
}

export const extension = (url: string) => url.split(".").pop() ?? "jpg";

/** "nano-sofa-v3-aria-160-greige-boucle-ivory.jpg" */
export function downloadName(note: Partial<Note>, url: string): string {
  return ["nano-sofa", note.tag, `${slug(note)}.${extension(url)}`].filter(Boolean).join("-");
}

export function zipName(items: Item[]): string {
  const first = items[0] ? readNote(items[0]) : {};
  return `nano-sofa-zestaw-${slug({ ...first, background: "" })}`;
}

/** In a ZIP of many source photos every name starts with its photo. */
export function nameInZip(item: Item, url: string, manySources: boolean): string {
  const name = downloadName(readNote(item), url);
  return manySources && item.name ? `${stem(item.name)}-${name}` : name;
}
