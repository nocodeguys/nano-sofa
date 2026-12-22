import type { components } from "@/api/schema";

type Schemas = components["schemas"];
export type Payload = Schemas["CataloguePayload"];
export type CatalogueState = Omit<Schemas["CatalogueState"], "payload"> & { payload: Payload };
export type Version = Schemas["VersionOut"];
export type Change = Schemas["Change"];
export type Problem = Schemas["Problem"];
export type Material = Schemas["Material"];
export type Colour = Schemas["Colour"];
export type ColourCode = Schemas["ColourCode"];
export type Collection = Schemas["Collection"];
export type Backdrop = Schemas["Backdrop"];
export type Scene = Schemas["Scene"];
export type MeliColour = Schemas["MeliColour"];

/** Go back `to` a version, but only while `from` is still the published one. */
export interface Undo {
  to: number;
  from: number;
}

/** The entries a picture can belong to. */
export type Area = "materials" | "backdrops" | "scenes" | "meli";
export type Lists = Payload["catalog"];
export type ListName = "materials" | "collections" | "colors" | "backdrops" | "scenes";
