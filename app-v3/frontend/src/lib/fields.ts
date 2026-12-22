/* The settings of a render in words a person knows: field names, and the Polish
   names of colours, fabrics, scenes and other choices behind their ids. */
import type { Catalogue } from "@/api/types";
import * as options from "./options";

export interface Setting {
  key: string;
  label: string;
  value: string;
}

type Names = (id: string, catalog: Catalogue) => string | undefined;
const from =
  (...lists: options.Option[][]): Names =>
  (id) =>
    lists.flat().find((o) => o.id === id)?.name;
const yesNo: Names = (value) => ({ "1": "tak", true: "tak", "0": "nie", false: "nie" })[value];

const colour: Names = (id, c) => c.color_index.find((x) => x.id === id)?.name_pl;
const material: Names = (id, c) => c.materials.find((x) => x.id === id)?.name_pl;
const scene: Names = (id, c) => [...c.backdrops, ...c.scenes].find((x) => x.id === id)?.name_pl;

/** In the order a person reads them. Fields that are not here are shown under their own name. */
const FIELDS: [key: string, label: string, names?: Names][] = [
  ["prompt", "Opis"],
  ["negative_prompt", "Czego unikać"],
  ["note", "Uwagi"],
  ["product_name", "Nazwa produktu"],
  ["kind", "Rodzaj produktu", (id) => ({ sofa: "sofa", bed: "łóżko" })[id]],
  ["product", "Rodzaj produktu", (id) => ({ sofa: "sofa", bed: "łóżko" })[id]],
  ["color", "Kolor", colour],
  ["color_id", "Kolor", colour],
  ["color_custom", "Własny kolor"],
  ["colors_csv", "Kolory", colour],
  ["mat", "Tkanina", material],
  ["material", "Tkanina", material],
  ["material_id", "Drewno", material],
  ["materials_csv", "Tkaniny", material],
  ["mat_notes", "Uwagi do tkaniny"],
  ["custom_name", "Własny kolor"],
  ["custom_hex", "Własny kolor (HEX)"],
  ["custom_finish", "Wykończenie"],
  ["opacity", "Krycie"],
  ["size", "Rozmiar", from(options.SIZES_SOFA, options.SIZES_BED)],
  ["legs", "Nogi", from(options.LEGS)],
  ["background", "Tło", scene],
  ["env", "Scena", scene],
  ["env_note", "Opis sceny"],
  ["style", "Styl", from(options.EDITORIAL_STYLES)],
  ["people", "Ludzie", from(options.PEOPLE_OPTIONS)],
  ["shot", "Kadr", from(options.SHOT_TYPES)],
  [
    "detail_region",
    "Fragment",
    from(
      options.DETAIL_REGIONS_FABRIC,
      options.DETAIL_REGIONS_CORNER,
      options.CLOSE_REGIONS_BED,
      options.CLOSE_REGIONS_SOFA,
    ),
  ],
  ["yaw", "Strona", from(options.CAMERA_YAWS)],
  ["height", "Wysokość kamery", from(options.CAMERA_HEIGHTS)],
  ["lens", "Obiektyw", from(options.LENSES)],
  ["dof", "Głębia ostrości", from(options.DEPTHS_OF_FIELD)],
  ["tod", "Światło", from(options.TIMES_OF_DAY)],
  ["shadow", "Cień", (id, c) => from(options.SHADOWS)(id, c) ?? yesNo(id, c)],
  ["bedding", "Pościel", from(options.BEDDING_PRESETS)],
  ["bedding_custom", "Własny opis pościeli"],
  ["throw", "Narzuta", from(options.THROW_PRESETS)],
  ["tidy", "Ułożenie", from(options.TIDY_LEVELS)],
  ["density", "Aranżacja", from(options.DENSITY_LEVELS)],
  ["accents", "Dodatki", from(options.BED_ACCENTS)],
  ["bed_note", "Uwagi do łóżka"],
  ["target", "Co zaznaczyć"],
  ["items", "Dodatki na łóżku"],
  ["place", "Gdzie"],
  ["match_source", "Kolor jak na zdjęciu", yesNo],
  ["keep_color", "Zachowaj kolor", yesNo],
  ["crop", "Przytnij", yesNo],
  ["strict", "Ścisła maska", yesNo],
  ["preserve_base", "Zachowaj zdjęcie", yesNo],
  ["refs_lock", "Trzymaj się referencji", yesNo],
  ["scene_from_render", "Tło z poprzedniego zdjęcia", yesNo],
  ["model", "Model"],
  ["aspect", "Proporcje"],
  ["res", "Rozdzielczość"],
  ["resolution", "Rozdzielczość"],
  ["duration", "Długość (s)"],
  ["quality", "Jakość"],
  ["seed", "Seed"],
  ["output_format", "Format pliku"],
  ["output_quality", "Jakość pliku"],
];
const ORDER = new Map(FIELDS.map(([key], i) => [key, i]));

export function fieldLabel(key: string): string {
  return FIELDS.find(([k]) => k === key)?.[1] ?? key;
}

export function fieldValue(key: string, value: unknown, catalog: Catalogue | undefined): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const names = FIELDS.find(([k]) => k === key)?.[2];
  if (!names || !catalog) return text;
  return names(text, catalog) ?? (text.includes(",") ? listed(text, names, catalog) : text);
}

const listed = (text: string, names: Names, catalog: Catalogue) =>
  text
    .split(",")
    .map((id) => names(id.trim(), catalog) ?? id.trim())
    .join(", ");

/** Every setting that was filled in, in reading order. */
export function describeFields(
  fields: Record<string, unknown>,
  catalog: Catalogue | undefined,
  skip: string[] = [],
): Setting[] {
  return Object.entries(fields)
    .filter(([key, value]) => value !== "" && value != null && !skip.includes(key))
    .sort(([a], [b]) => (ORDER.get(a) ?? FIELDS.length) - (ORDER.get(b) ?? FIELDS.length))
    .map(([key, value]) => ({ key, label: fieldLabel(key), value: fieldValue(key, value, catalog) }));
}

export interface Difference {
  key: string;
  label: string;
  a: string;
  b: string;
}

/** Settings that are not the same in two renders; a missing one counts as empty. */
export function compareFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  catalog: Catalogue | undefined,
): { different: Difference[]; same: number } {
  const left = new Map(describeFields(a, catalog).map((s) => [s.key, s]));
  const right = new Map(describeFields(b, catalog).map((s) => [s.key, s]));
  const keys = [...new Set([...left.keys(), ...right.keys()])];
  const pairs = keys.map((key) => ({
    key,
    label: fieldLabel(key),
    a: left.get(key)?.value ?? "",
    b: right.get(key)?.value ?? "",
  }));
  const different = pairs
    .filter((p) => p.a !== p.b)
    .sort((x, y) => (ORDER.get(x.key) ?? FIELDS.length) - (ORDER.get(y.key) ?? FIELDS.length));
  return { different, same: pairs.length - different.length };
}
