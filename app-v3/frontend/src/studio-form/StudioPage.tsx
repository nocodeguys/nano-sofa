/* The product photo page. "/" and "/lab" are the same page with other models. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppConfig, useEngine } from "@/api/hooks";
import type { AppConfig, EngineConfig } from "@/api/types";
import { useKept } from "@/lib/useKept";
import { ErrorBox, Spinner } from "@/ui/bits";
import { Workspace } from "@/ui/Workspace";
import { readCatalogue } from "./catalogue";
import { type Studio, StudioContext } from "./context";
import { type Form, START, settle } from "./form";
import { StudioForm } from "./form/StudioForm";
import { usePictures } from "./pictures";
import { orderPrices } from "./pricing";
import { Stage } from "./stage/Stage";
import { useColourPicks, useSeriesPicks } from "./stage/usePicks";
import "@/styles/studio-form.css";
import { useOrders } from "./useOrders";
import { type PageKind, useSession } from "./useSession";

export function StudioPage({ page }: { page: PageKind }) {
  const config = useAppConfig();
  const engine = useEngine<EngineConfig>("config");
  if (config.data && engine.data) return <Loaded page={page} config={config.data} engine={engine.data} />;
  const error = config.error ?? engine.error;
  if (!error) return <Spinner page />;
  const retry = () => {
    config.refetch();
    engine.refetch();
  };
  return (
    <div className="center-note">
      <ErrorBox error={error} onRetry={retry} />
    </div>
  );
}

function Loaded({ page, config, engine }: { page: PageKind; config: AppConfig; engine: EngineConfig }) {
  const catalogue = useMemo(() => readCatalogue(config), [config]);
  const models = page === "lab" ? engine.lab_models : engine.models;
  const [raw, setRaw] = useKept<Form>(`studio-${page}`, START);
  const choices = useMemo(
    () => settle(raw, catalogue, models, config.default_models[page]),
    [raw, catalogue, models, config.default_models, page],
  );
  const set: Studio["set"] = useCallback(
    (patch) => setRaw((old) => ({ ...old, ...(typeof patch === "function" ? patch(old) : patch) })),
    [setRaw],
  );

  const session = useSession(page);
  const pictures = usePictures({ kind: session.kinds, mine: true, limit: 60 }).data ?? [];
  const [keepRoom, setKeepRoom] = useState(false);
  const lastRender = keepRoom && !choices.background.locked ? (pictures[0]?.source ?? "") : "";
  const orders = useOrders({ page, catalogue, choices, session, lastRender, pictures });
  const colourPicks = useColourPicks(catalogue, choices);
  const seriesPicks = useSeriesPicks();

  const orderShown = () => {
    if (session.tab === "colours") orders.colours(colourPicks.finishes);
    else if (session.tab === "series") orders.series(seriesPicks.sources, seriesPicks.pairs);
    else orders.photo();
  };
  useShortcut(orderShown);

  const studio: Studio = {
    page,
    catalogue,
    models,
    etaSeeds: engine.eta_seed,
    maxUploadMb: config.max_upload_mb,
    choices,
    set,
    prices: orderPrices(choices),
    session,
    orders,
    pictures,
    keepRoom,
    setKeepRoom,
    lastRender,
  };
  return (
    <StudioContext value={studio}>
      <div className="sf-page">
        <Workspace stage={<Stage colourPicks={colourPicks} seriesPicks={seriesPicks} />}>
          <StudioForm />
        </Workspace>
      </div>
    </StudioContext>
  );
}

/** ⌘/Ctrl + Enter orders what the open tab would order. */
function useShortcut(run: () => void) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.repeat) return;
      if (document.querySelector("dialog[open], .lightbox")) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [run]);
}
