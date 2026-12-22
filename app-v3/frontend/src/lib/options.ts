/* Fixed choices of the forms: the ids the engine knows and the Polish names people
   see. The English prompt texts live in the engine (Instrukcja shows them).
   Colours, fabrics, backdrops and scenes are not here: they come from the catalogue. */

export interface Option {
  id: string;
  name: string;
  /** a short description under or beside the name */
  prop?: string;
  hint?: string;
}

export interface SizeOption extends Option {
  cushions: number;
  dim: string;
}

export const SIZES_SOFA: SizeOption[] = [
  { id: "1", name: "fotel", cushions: 1, dim: "90×90 cm" },
  { id: "2", name: "2-osobowa", cushions: 2, dim: "180×95 cm" },
  { id: "3", name: "3-osobowa", cushions: 3, dim: "220×95 cm" },
  { id: "4", name: "4-osobowa", cushions: 4, dim: "280×95 cm" },
  { id: "L", name: "narożnik L", cushions: 5, dim: "260×170 cm" },
  { id: "U", name: "narożnik U", cushions: 6, dim: "300×220 cm" },
];

export const SIZES_BED: SizeOption[] = [
  { id: "90", name: "pojedyncze", cushions: 1, dim: "90×200 cm" },
  { id: "120", name: "francuskie", cushions: 2, dim: "120×200 cm" },
  { id: "140", name: "podwójne", cushions: 2, dim: "140×200 cm" },
  { id: "160", name: "queen", cushions: 3, dim: "160×200 cm" },
  { id: "180", name: "king", cushions: 3, dim: "180×200 cm" },
];

export const LEGS: Option[] = [
  { id: "keep", name: "zachowaj obecne" },
  { id: "wood", name: "drewniane stożkowe" },
  { id: "metal", name: "metalowe szpilki" },
  { id: "block", name: "bloki drewniane" },
  { id: "hidden", name: "ukryte / cokół" },
  { id: "swivel", name: "obrotowa stopa" },
];

// ---- camera and light ----
export const LENSES: Option[] = [
  { id: "35mm_wide", name: "35 mm — szeroki kontekst" },
  { id: "50mm_natural", name: "50 mm — naturalna" },
  { id: "85mm_product", name: "85 mm — produktowa" },
  { id: "100mm_macro", name: "100 mm makro" },
];

export const TIMES_OF_DAY: Option[] = [
  { id: "morning_cool", name: "poranek — chłodne, miękkie" },
  { id: "noon_neutral", name: "południe — neutralne" },
  { id: "golden_hour", name: "złota godzina — ciepłe" },
  { id: "evening_lamp", name: "wieczór — lampy" },
];

export const SHADOWS: Option[] = [
  { id: "soft_diffuse", name: "miękkie rozproszone" },
  { id: "directional_4", name: "kierunkowe — okno" },
  { id: "hard_studio_5", name: "twarde — studio" },
];

export const SHOT_TYPES: Option[] = [
  { id: "wide", name: "Szeroki — z otoczeniem", hint: "produkt zajmuje centralną trzecią część kadru" },
  { id: "hero", name: "Hero — pełny produkt", hint: "klasyczny katalog, oddech wokół" },
  { id: "three_quarter", name: "3/4 — produkt wypełnia", hint: "delikatne kadrowanie na krawędziach" },
  { id: "cropped", name: "Kadr kompozycyjny", hint: "tnij wzdłuż trójpodziału, produkt dominuje" },
  {
    id: "close_up",
    name: "Close-up — fragment produktu",
    hint: "róg, bok, tył, wezgłowie — wybierz obszar",
  },
  {
    id: "detail_fabric",
    name: "Detal makro — tkanina",
    hint: "ekstremalne zbliżenie na strukturę materiału",
  },
  {
    id: "detail_corner",
    name: "Detal — szew / złącze",
    hint: "ciasny makro na szew, joinery, mocowanie nóżki",
  },
];

export const DETAIL_REGIONS_FABRIC: Option[] = [
  { id: "weave", name: "splot tkaniny" },
  { id: "nap", name: "włos / boucle / welur" },
  { id: "threads", name: "nici / faktura lnu" },
  { id: "boucle", name: "pętle boucle" },
];

export const DETAIL_REGIONS_CORNER: Option[] = [
  { id: "arm_back_corner", name: "róg podłokietnik / oparcie" },
  { id: "cushion_edge", name: "krawędź siedziska" },
  { id: "panel_seam", name: "łączenie paneli / szew" },
  { id: "leg_attachment", name: "mocowanie nóżki / stopa" },
];

export const CLOSE_REGIONS_BED: Option[] = [
  { id: "bed_headboard", name: "wezgłowie (front)" },
  { id: "bed_side", name: "bok łóżka (profil)" },
  { id: "bed_foot", name: "stopa łóżka (end-on)" },
  { id: "bed_back", name: "tył wezgłowia" },
  { id: "bed_corner_head", name: "narożnik przy wezgłowiu" },
  { id: "bed_corner_foot", name: "narożnik przy stopie" },
];

export const CLOSE_REGIONS_SOFA: Option[] = [
  { id: "sofa_armrest", name: "podłokietnik" },
  { id: "sofa_backrest", name: "oparcie (góra)" },
  { id: "sofa_seat", name: "siedzisko" },
  { id: "sofa_corner", name: "narożnik (cała wysokość)" },
  { id: "sofa_side", name: "bok (profil)" },
  { id: "sofa_back", name: "tył kanapy" },
];

export const CAMERA_HEIGHTS: Option[] = [
  { id: "low", name: "nisko (kolano)" },
  { id: "seated", name: "siedząca (krzesło)" },
  { id: "eye", name: "wzrok stojący" },
  { id: "standing", name: "wysoko (podest)" },
  { id: "overhead", name: "z góry (45°)" },
];

export const CAMERA_YAWS: Option[] = [
  { id: "front", name: "front" },
  { id: "34_left", name: "3/4 z lewej" },
  { id: "34_right", name: "3/4 z prawej" },
  { id: "side_left", name: "bok lewy" },
  { id: "side_right", name: "bok prawy" },
  { id: "back", name: "tył" },
];

export const DEPTHS_OF_FIELD: Option[] = [
  { id: "deep", name: "głęboka — f/8" },
  { id: "standard", name: "standard — f/4.5" },
  { id: "shallow", name: "płytka — f/2" },
  { id: "macro_shallow", name: "makro płytka — f/2.8" },
];

// ---- what lies on a bed ----
export const BEDDING_PRESETS: Option[] = [
  { id: "none", name: "Bez pościeli", prop: "tylko materac, brak tekstyliów" },
  { id: "linen_white", name: "Len biały", prop: "naturalne lniane prześcieradło + kołdra" },
  { id: "linen_natural", name: "Len naturalny", prop: "ciepły len ecru, surowy beż" },
  { id: "linen_grey", name: "Len szary", prop: "stonowany len kamienno-szary" },
  { id: "linen_sage", name: "Len szałwiowy", prop: "len w kolorze sage / oliwka" },
  { id: "cotton_white", name: "Bawełna percale", prop: "biała bawełna percale, hotel-look" },
  { id: "jersey_warm", name: "Jersey kremowy", prop: "miękki jersey w odcieniu kremu" },
  { id: "custom", name: "Własny opis", prop: "wpisz swój opis pościeli" },
];

export const THROW_PRESETS: Option[] = [
  { id: "none", name: "Brak" },
  { id: "linen_foot", name: "Lniana u stóp" },
  { id: "knit_chunky", name: "Chunky knit" },
  { id: "wool_plaid", name: "Wełniana krata" },
  { id: "boucle", name: "Bouclé miękki" },
  { id: "quilt", name: "Pikowana narzuta" },
];

export const TIDY_LEVELS: Option[] = [
  { id: "unmade", name: "Rozbebrana" },
  { id: "lived_in", name: "Naturalna" },
  { id: "neat", name: "Równa" },
  { id: "hotel", name: "Hotel-perfect" },
  { id: "five_star", name: "5★ hotel — zero zagnieceń" },
];

export const DENSITY_LEVELS: Option[] = [
  { id: "minimal", name: "Minimalna" },
  { id: "balanced", name: "Zbalansowana" },
  { id: "rich", name: "Bogata aranżacja" },
];

export const BED_ACCENTS: Option[] = [
  { id: "extra_pillows", name: "Dodatkowe poduszki" },
  { id: "book", name: "Książka" },
  { id: "tray", name: "Taca śniadaniowa" },
  { id: "robe", name: "Szlafrok / koszula" },
  { id: "plant", name: "Roślinka obok" },
  { id: "candle", name: "Świeca" },
];

// ---- Editorial ----
export const EDITORIAL_STYLES: Option[] = [
  { id: "magazine_cover", name: "okładka magazynu", prop: "mocny motyw + miejsce na tytuły" },
  { id: "web_hero", name: "hero strony www", prop: "poziomy spokój + miejsce na nagłówek" },
  { id: "editorial_spread", name: "rozkładówka", prop: "styl życia, warstwy, rekwizyty" },
  { id: "campaign", name: "kampania sezonowa", prop: "klimat, akcenty sezonowe" },
  { id: "art_minimal", name: "minimal art", prop: "rzeźbiarsko, światło i cień" },
];

export const PEOPLE_OPTIONS: Option[] = [
  { id: "", name: "bez ludzi" },
  { id: "silhouette", name: "sylwetka w tle" },
  { id: "lifestyle", name: "osoba lifestyle" },
  { id: "hands", name: "tylko dłonie" },
];
