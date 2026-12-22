import { useMemo } from "react";
import { useAppConfig, useEngine, useSystem } from "@/api/hooks";
import type { Batch, EngineConfig } from "@/api/types";
import { useBatchForm } from "@/lib/useBatchForm";
import { EMPTY_FORM, type Engine, type MeliConfig, type MeliForm, resolve } from "./form";
import { priceOf } from "./price";

const OTHER: Record<Engine, Engine> = { gemini: "openrouter", openrouter: "gemini" };

/** The colour + model form of a Meli page and everything that follows from it. */
export function useMeli(
  page: string,
  batch: Batch | undefined,
  saved: (batch: Batch) => Partial<MeliForm> | undefined,
) {
  const [form, change] = useBatchForm(`nano-${page}`, EMPTY_FORM, batch, saved);
  const config = useEngine<MeliConfig>("meli/config");
  const prices = useEngine<EngineConfig>("config");
  const app = useAppConfig();
  const system = useSystem().data;

  /** Has the server a key for it? Until it answers: yes. */
  const available = (engine: Engine) => !system || system.fake_ai || !!system.keys[engine];
  const engine = !available(form.engine) && available(OTHER[form.engine]) ? OTHER[form.engine] : form.engine;

  // The engine names its sample pictures by its own address; here they are catalogue files.
  const files = app.data?.files;
  const palette = useMemo(
    () =>
      (config.data?.palette ?? []).map((colour) => ({
        ...colour,
        references: colour.references
          .map((url) => files?.[`meli-references/${url.split("/").pop()}`])
          .filter((url): url is string => !!url),
      })),
    [config.data, files],
  );
  const choice = resolve(form, config.data, engine, palette);
  return {
    form,
    change,
    engine,
    available,
    palette,
    models: (config.data?.models ?? []).filter((m) => m.engine === engine),
    levels: config.data?.opacity_levels ?? [],
    choice,
    price: priceOf(choice.model, prices.data),
    configError: config.error,
    reloadConfig: () => void config.refetch(),
    maxPhotos: app.data?.max_batch_photos ?? 200,
  };
}

export type Meli = ReturnType<typeof useMeli>;
