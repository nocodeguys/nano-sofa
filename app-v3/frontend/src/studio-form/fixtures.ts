/* Real catalogue, invented model: what the tests of this folder start from. */

import type { Catalogue, Model, Upload } from "@/api/types";
import raw from "../../../../app-v2/catalog.json";
import { readCatalogue } from "./catalogue";
import { type Choices, type Form, START, settle } from "./form";

const collections = raw.collections as unknown as Catalogue["collections"];
const COLOURS = [
  ...(raw.colors as { id: string; name_pl: string; hex: string }[]).map((c) => ({
    ...c,
    collection: "",
    material: "",
    fabric_code: "",
  })),
  ...collections.flatMap((c) =>
    c.codes.map((code) => ({
      id: `${c.id}-${code.code.toLowerCase()}`,
      name_pl: `${c.name_pl} ${code.code}`,
      hex: code.hex,
      collection: c.id,
      material: c.material ?? "",
      fabric_code: `${c.name_pl} ${code.code}`,
    })),
  ),
];

export const CATALOGUE = readCatalogue({
  catalog: { ...(raw as unknown as Catalogue), color_index: COLOURS as unknown as Catalogue["color_index"] },
  files: Object.fromEntries(
    [
      "boucle.jpg",
      "boucle-left.jpg",
      "boucle-right.jpg",
      "boucle-behavior.jpg",
      "cremona.jpg",
      "cremona-application.png",
    ].map((name) => [`material-references/${name}`, `/files/${name}`]),
  ),
});

export const MODEL: Model = {
  id: "test-model",
  label: "Test",
  short: "T",
  tier: "flash",
  engine: "gemini",
  deprecated: false,
  product: true,
  max_refs: 14,
  moodboard_max: 6,
  max_resolution: "4K",
  supports_resolution_param: true,
  resolutions: ["1K", "2K", "4K"],
  aspects: [],
  qualities: [],
  default_quality: "",
  price_hint: "",
  pricing: { "1K": 0.04, "4K": 0.1 },
  note: "",
};

export const photo = (name: string): Upload => ({
  id: `id-${name}`,
  name: `${name}.jpg`,
  width: 900,
  height: 600,
  bytes: 1,
  url: `/api/uploads/${name}/file`,
  thumb_url: "",
});

export function choicesFor(state: Partial<Form>, model: Model = MODEL): Choices {
  return settle({ ...START, ...state }, CATALOGUE, [model], model.id);
}
