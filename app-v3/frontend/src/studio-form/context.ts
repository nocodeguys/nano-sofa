import { createContext, useContext } from "react";
import type { EngineConfig, Model } from "@/api/types";
import type { StudioCatalogue } from "./catalogue";
import type { Choices, Form } from "./form";
import type { Picture } from "./pictures";
import type { orderPrices } from "./pricing";
import type { Orders } from "./useOrders";
import type { PageKind, Session } from "./useSession";

/** Everything the parts of the page share. `choices` is the form made valid; change it with `set`. */
export interface Studio {
  page: PageKind;
  catalogue: StudioCatalogue;
  models: Model[];
  etaSeeds: EngineConfig["eta_seed"];
  maxUploadMb: number;
  choices: Choices;
  set: (patch: Partial<Form> | ((form: Form) => Partial<Form>)) => void;
  prices: ReturnType<typeof orderPrices>;
  session: Session;
  orders: Orders;
  /** own finished pictures, newest first */
  pictures: Picture[];
  /** "tło z ostatniego renderu": the switch, and the file it means ("" = off or not possible) */
  keepRoom: boolean;
  setKeepRoom: (on: boolean) => void;
  lastRender: string;
}

export const StudioContext = createContext<Studio | null>(null);

export function useStudio(): Studio {
  const studio = useContext(StudioContext);
  if (!studio) throw new Error("useStudio outside of the studio page");
  return studio;
}
