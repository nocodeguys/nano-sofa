/* What an order will cost and how long it will take. The bill comes from the engine. */
import type { EngineConfig, Model } from "@/api/types";
import { money } from "@/lib/format";
import type { Choices } from "./form";

/** A render with one more picture attached (a recolour, a moodboard) costs about this much more. */
const PER_PICTURE = 0.15;

/** 0 = this model has no list price (OpenRouter bills after the render). */
export function listPrice(model: Model, resolution: string): number {
  return Number(model.pricing[resolution] ?? model.pricing["1K"] ?? 0);
}

export function orderPrices({ form, model }: Choices) {
  const price = listPrice(model, form.res);
  const photo = price * (1 + PER_PICTURE * form.refs.filter(Boolean).length);
  const again = price * (1 + PER_PICTURE);
  return {
    photo,
    frames: (count: number) => photo * count,
    colours: (count: number) => price + again * Math.max(0, count - 1),
    series: (count: number) => again * count,
  };
}

/** "$0.034", or nothing when the price is only known afterwards. */
export const priceTag = (usd: number): string | undefined => (usd > 0 ? money(usd) : undefined);

export interface Eta {
  p50_s: number;
  p90_s: number;
  source: string;
}

const USUAL: Record<string, [number, number]> = { "1K": [12, 24], "2K": [20, 40], "4K": [30, 60] };

/** The estimate before (or without) the measured one of the server. */
export function localEta(
  tier: string,
  seeds: EngineConfig["eta_seed"] | undefined,
  resolution: string,
  pictures: number,
): Eta {
  const table = seeds?.[tier];
  const [p50, p90] =
    table?.[resolution] ?? table?.["1K"] ?? USUAL[resolution] ?? (USUAL["1K"] as [number, number]);
  return { p50_s: p50 + 1.2 * pictures, p90_s: p90 + 2 * pictures, source: "estimate" };
}

export function phase(elapsed: number, eta: Eta): string {
  if (elapsed < 2) return "Przygotowuję prompt…";
  if (elapsed < eta.p50_s * 0.7) return "Generuję obraz…";
  if (elapsed > eta.p90_s) return "Trwa dłużej niż zwykle — czekam na model…";
  return "Finalizuję render…";
}
