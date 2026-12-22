/* The left-hand side: tabs, and under them the preview, Warianty, Seria or the JSON. */
import { ErrorBox } from "@/ui/bits";
import { useStudio } from "../context";
import type { Tab } from "../useSession";
import { ColoursTab } from "./ColoursTab";
import { JsonTab } from "./JsonTab";
import { PreviewLoading, PreviewTab } from "./PreviewTab";
import { SeriesTab } from "./SeriesTab";
import type { ColourPicks, SeriesPicks } from "./usePicks";

const TABS: { id: Tab; name: string }[] = [
  { id: "preview", name: "Podgląd" },
  { id: "colours", name: "Warianty" },
  { id: "series", name: "Seria" },
  { id: "json", name: "•••" },
];

export function Stage(props: { colourPicks: ColourPicks; seriesPicks: SeriesPicks }) {
  const { session, choices } = useStudio();
  const { tab, working } = session;
  return (
    <>
      <div className="stage-tabs" role="tablist" aria-label="Widok">
        {TABS.map(({ id, name }) => {
          const busy = id === "json" ? undefined : working[id];
          return (
            <button
              type="button"
              role="tab"
              key={id}
              aria-selected={tab === id}
              aria-label={id === "json" ? "Dane techniczne (JSON)" : undefined}
              title={id === "json" ? "Dane techniczne" : undefined}
              className={[tab === id && "on", id === "json" && "stage-tech-tab"].filter(Boolean).join(" ")}
              onClick={() => session.openTab(id)}
            >
              {name}
              {busy && <span className="sf-tab-count mono">{busy}</span>}
            </button>
          );
        })}
      </div>
      <div className="stage-canvas" style={{ background: choices.background.preview }}>
        {session.error ? (
          <div className="sf-center">
            <ErrorBox error={session.error} />
            <button type="button" className="ghost-btn" onClick={() => session.show(null)}>
              Pokaż nowy podgląd
            </button>
          </div>
        ) : session.loading ? (
          <PreviewLoading />
        ) : (
          tab === "preview" && <PreviewTab />
        )}
        {tab === "colours" && <ColoursTab picks={props.colourPicks} />}
        {tab === "series" && <SeriesTab picks={props.seriesPicks} />}
        {tab === "json" && <JsonTab />}
      </div>
    </>
  );
}
