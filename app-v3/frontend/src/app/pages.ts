/* Every page: its address, its place in the menu and its code (loaded when opened).
   A new page = a folder in src/pages with a default export in index.tsx + one line here. */
import { type ComponentType, lazy } from "react";

export interface PageInfo {
  id: string;
  path: string;
  label: string;
  /** small grey text beside the logo */
  suffix: string;
  menu: "main" | "lab" | "user" | "none";
  hint?: string;
  adminOnly?: boolean;
  component: ComponentType;
}

const page = (load: () => Promise<{ default: ComponentType }>) => lazy(load);

export const PAGES: PageInfo[] = [
  {
    id: "studio",
    path: "/",
    label: "Zdjęcia",
    suffix: "studio",
    menu: "main",
    component: page(() => import("@/pages/studio")),
  },
  {
    id: "video",
    path: "/video",
    label: "Wideo",
    suffix: "wideo",
    menu: "main",
    component: page(() => import("@/pages/video")),
  },
  {
    id: "lab",
    path: "/lab",
    label: "Generator OpenRouter",
    suffix: "lab · OpenRouter",
    menu: "lab",
    hint: "kreator produktowy na modelach OpenRouter",
    component: page(() => import("@/pages/lab")),
  },
  {
    id: "experiments",
    path: "/experiments",
    label: "Porównywarka",
    suffix: "lab · porównywarka",
    menu: "lab",
    hint: "porównanie generacji A/B, trace, koszty",
    component: page(() => import("@/pages/experiments")),
  },
  {
    id: "editorial",
    path: "/editorial",
    label: "Editorial",
    suffix: "lab · editorial",
    menu: "lab",
    hint: "kadr od zera, Gemini / OpenRouter / OpenAI",
    component: page(() => import("@/pages/editorial")),
  },
  {
    id: "meli",
    path: "/meli",
    label: "Meli",
    suffix: "lab · meli",
    menu: "lab",
    hint: "zmiana koloru drewna łóżka",
    component: page(() => import("@/pages/meli")),
  },
  {
    id: "meli-batch",
    path: "/meli-batch",
    label: "Meli Batch",
    suffix: "lab · meli batch",
    menu: "lab",
    hint: "zmiana koloru drewna na wielu zdjęciach łóżek naraz",
    component: page(() => import("@/pages/meli-batch")),
  },
  {
    id: "meli-scene",
    path: "/meli-scene",
    label: "Meli Tła",
    suffix: "lab · meli tła",
    menu: "lab",
    hint: "folder packshotów łóżek: maski, wspólne tło, materac i pluszaki",
    component: page(() => import("@/pages/meli-scene")),
  },
  {
    id: "retusz",
    path: "/retusz",
    label: "Retusz",
    suffix: "lab · retusz",
    menu: "lab",
    hint: "kolor w masce, packshot bez tła, powiększenie",
    component: page(() => import("@/pages/retusz")),
  },
  {
    id: "history",
    path: "/history",
    label: "Historia",
    suffix: "historia",
    menu: "main",
    component: page(() => import("@/pages/history")),
  },
  {
    id: "catalogue",
    path: "/admin",
    label: "Katalog",
    suffix: "katalog",
    menu: "main",
    adminOnly: true,
    component: page(() => import("@/pages/catalogue")),
  },
  {
    id: "help",
    path: "/help",
    label: "Instrukcja",
    suffix: "instrukcja",
    menu: "user",
    component: page(() => import("@/pages/help")),
  },
  {
    id: "account",
    path: "/account",
    label: "Konto i zespół",
    suffix: "konto",
    menu: "user",
    component: page(() => import("@/pages/account")),
  },
];
