import { useEngine } from "@/api/hooks";
import { useStudio } from "./context";
import { type Eta, localEta } from "./pricing";

/** How long a render takes: measured by the server, or the usual time of this kind of model. */
export function useEta(modelId: string, resolution: string, pictures: number): Eta {
  const { models, etaSeeds } = useStudio();
  const measured = useEngine<Eta>("eta", { model: modelId, resolution, refs: String(pictures) });
  const tier = models.find((m) => m.id === modelId)?.tier ?? "";
  return measured.data?.p50_s ? measured.data : localEta(tier, etaSeeds, resolution, pictures);
}
