/* Names of the values that the engine knows. The server checks them again. */
import type { Page } from "@/api/types";

type Options = [value: string, label: string][];

export const PREVIEWS: Options = [
  ["linen", "płaska / dzianina"],
  ["boucle", "bouclé (pętelki)"],
  ["weave", "plecionka"],
  ["chenille", "szenil"],
  ["cremona", "nieregularny szenil"],
  ["leather", "skóra"],
  ["velvet", "welur"],
  ["corduroy", "sztruks"],
];

export const LIGHT: { key: string; label: string; options: Options }[] = [
  {
    key: "tod",
    label: "Światło",
    options: [
      ["morning_cool", "poranek — chłodne, miękkie"],
      ["noon_neutral", "południe — neutralne"],
      ["golden_hour", "złota godzina — ciepłe"],
      ["evening_lamp", "wieczór — lampy"],
    ],
  },
  {
    key: "shadow",
    label: "Cień",
    options: [
      ["soft_diffuse", "miękkie rozproszone"],
      ["directional_4", "kierunkowe — okno"],
      ["hard_studio_5", "twarde — studio"],
    ],
  },
];

export const CAMERA: typeof LIGHT = [
  {
    key: "shot",
    label: "Kadr",
    options: [
      ["wide", "Szeroki — z otoczeniem"],
      ["hero", "Hero — pełny produkt"],
      ["three_quarter", "3/4 — produkt wypełnia"],
      ["cropped", "Kadr kompozycyjny"],
      ["close_up", "Close-up — fragment produktu"],
    ],
  },
  {
    key: "lens",
    label: "Obiektyw",
    options: [
      ["35mm_wide", "35 mm — szeroki kontekst"],
      ["50mm_natural", "50 mm — naturalna"],
      ["85mm_product", "85 mm — produktowa"],
      ["100mm_macro", "100 mm makro"],
    ],
  },
  {
    key: "dof",
    label: "Głębia ostrości",
    options: [
      ["deep", "głęboka — f/8"],
      ["standard", "standard — f/4.5"],
      ["shallow", "płytka — f/2"],
      ["macro_shallow", "makro płytka — f/2.8"],
    ],
  },
  {
    key: "height",
    label: "Wysokość kamery",
    options: [
      ["low", "nisko (kolano)"],
      ["seated", "siedząca (krzesło)"],
      ["eye", "wzrok stojący"],
      ["standing", "wysoko (podest)"],
      ["overhead", "z góry (45°)"],
    ],
  },
];

/** Settings of the tone correction that runs after the render. */
export const TONES: { key: string; label: string }[] = [
  { key: "background", label: "Tło na wysokości podstawy mebla" },
  { key: "top_rgb", label: "Góra zdjęcia" },
  { key: "floor_rgb", label: "Dół zdjęcia" },
  { key: "shadow_rgb", label: "Cień" },
  { key: "top_left_rgb", label: "Róg: góra, lewo" },
  { key: "top_right_rgb", label: "Róg: góra, prawo" },
  { key: "floor_left_rgb", label: "Róg: dół, lewo" },
  { key: "floor_right_rgb", label: "Róg: dół, prawo" },
];
export const TONE_NUMBERS: { key: string; label: string; step: number }[] = [
  { key: "shadow_alpha", label: "Siła cienia (0–255)", step: 1 },
  { key: "shadow_width_frac", label: "Szerokość cienia", step: 0.01 },
  { key: "shadow_height_frac", label: "Wysokość cienia", step: 0.005 },
  { key: "shadow_offset_frac", label: "Przesunięcie cienia", step: 0.005 },
  { key: "grain_strength", label: "Ziarno", step: 0.1 },
];

export const PAGE_NAMES: [page: Page, name: string, hint: string][] = [
  ["studio", "Zdjęcia", "Studio, serie i warianty kolorów."],
  ["editorial", "Editorial", "Kadry od zera."],
  ["lab", "Generator OpenRouter", "Porównywanie modeli."],
  ["retusz", "Retusz", "Zmiana koloru, wycinanie tła, Meli Tła."],
  ["meli", "Meli", "Kolor drewna, pojedynczo i seriami."],
];
