/* What a recolour will cost. Google's prices are in the model registry; OpenRouter
   only has a hint in words, so there the renders already made tell the price. */
import type { Batch, EngineConfig, Upload } from "@/api/types";
import type { MeliModel } from "./form";

const TIER_PIXELS: Record<string, number> = { "1K": 1024 ** 2, "2K": 2048 ** 2, "4K": 4096 ** 2 };

/** The resolution the engine picks so that the result can have the size of its photo. */
export function sizeFor(photo: Pick<Upload, "width" | "height">, sizes: string[]): string {
  const need = photo.width * photo.height * 0.9;
  return sizes.find((s) => (TIER_PIXELS[s] ?? 0) >= need) ?? sizes.at(-1) ?? "1K";
}

export type PriceOf = (size: string) => number | null;

export function priceOf(model: MeliModel | null, engine: EngineConfig | undefined): PriceOf {
  const known = [...(engine?.models ?? []), ...(engine?.editorial_models ?? [])].find(
    (m) => m.id === model?.id,
  );
  return (size) => known?.pricing[size] || null;
}

/** The mean price of this batch's finished renders on that model. */
export function meanCost(batch: Batch | undefined, model: string): number | null {
  const paid = (batch?.items ?? [])
    .flatMap((i) => i.steps)
    .filter((s) => s.status === "done" && s.model === model && s.cost > 0);
  return paid.length ? paid.reduce((sum, s) => sum + s.cost, 0) / paid.length : null;
}

/** USD for these photos, or null when nobody knows. */
export function estimate(photos: Upload[], model: MeliModel | null, price: PriceOf, mean: number | null) {
  if (!model) return null;
  let sum = 0;
  for (const photo of photos) {
    const one = mean ?? price(sizeFor(photo, model.resolutions));
    if (one === null) return null;
    sum += one;
  }
  return sum;
}
