/* One photo in the grid, in the chosen view. */
import { memo, useEffect, useRef, useState } from "react";
import type { Item, Step } from "@/api/types";
import { downloadUrl, isOpen, thumb } from "@/lib/batch";
import { BedPreview } from "./BedPreview";
import {
  type Bed,
  canRestore,
  fileName,
  finalStage,
  isLost,
  type Place,
  pictureOf,
  STAGES,
  STEP_VERB,
  type Stage,
  stepOf,
  type View,
} from "./model";
import type { Verdict } from "./useScene";

export interface TileActions {
  open: (item: string) => void;
  judge: (item: string, verdict: Verdict) => void;
  redo: (item: string, stage: Stage) => void;
  restore: (item: string) => void;
  ownMask: (item: string) => void;
  ownPlace: (item: string) => void;
  remove: (item: string) => void;
}
export interface Preview {
  room: HTMLImageElement;
  bed: Bed;
  place: Place;
}

/** The step to talk about in this view: this one, or the earlier one it waits for. */
function busyOrFailed(item: Item, view: View): { stage: Stage; step: Step } | null {
  const upTo = view === "photo" ? STAGES : STAGES.slice(0, STAGES.indexOf(view) + 1);
  for (const stage of upTo.toReversed()) {
    const step = stepOf(item, stage);
    if (step && isOpen(step)) return { stage, step };
    if (step?.status === "failed" && view !== "photo") return { stage, step };
    if (step?.status === "done" && view !== "photo") return null;
  }
  return null;
}

const NOW: Partial<Record<Step["status"], string>> = { queued: "w kolejce", paused: "wstrzymane" };

export const Tile = memo(function Tile(props: {
  item: Item;
  view: View;
  outdated: boolean;
  preview: Preview | null;
  on: TileActions;
}) {
  const { item, view, on } = props;
  const result = view === "photo" ? null : pictureOf(item, view);
  const picture = view === "background" || view === "fill" ? (result?.image_url ?? null) : null;
  const state = busyOrFailed(item, view);
  const failed = state?.step.status === "failed" ? state : null;
  const preview = !picture && !state ? props.preview : null;
  const photo = item.upload ? thumb(item.upload.url) : "";
  const missing = view !== "photo" && !result && !state && !preview;
  const lost = view !== "photo" && !state && isLost(item, view);
  const canRedo = view === "mask" || (view !== "photo" && !!pictureOf(item, "mask"));
  const judged = finalStage(item) !== null;

  return (
    <figure
      className={`mb-tile ${failed ? "error" : result ? "done" : ""} ${item.verdict}`}
      data-testid="tile"
      aria-label={item.name}
    >
      <div className={`mb-img${missing ? " missing" : ""}`}>
        <button
          type="button"
          className="ms-open"
          aria-label={`Otwórz ${item.name}`}
          onClick={() => on.open(item.id)}
        >
          {preview ? (
            <LazyPreview item={item} preview={preview} />
          ) : (
            <img src={picture ? thumb(picture) : photo} alt="" loading="lazy" />
          )}
          {/* photo × mask: only the marked bed stays visible */}
          {view === "mask" && result?.mask_url && (
            <img src={thumb(result.mask_url)} alt="" loading="lazy" className="ms-mask" />
          )}
        </button>
        {state && !failed && (
          <div className="mb-veil">
            {state.step.status === "running" && <div className="ed-spinner" />}
            {NOW[state.step.status] ?? STEP_VERB[state.stage]}
          </div>
        )}
        {failed && (
          <div className="mb-veil err" title={failed.step.error_detail}>
            <span className="ms-reason">{failed.step.error}</span>
            <span className="ms-row">
              <button type="button" className="mb-btn" onClick={() => on.redo(item.id, failed.stage)}>
                Ponów
              </button>
              {canRestore(item, failed.stage) && (
                <button type="button" className="mb-btn" onClick={() => on.restore(item.id)}>
                  Przywróć poprzednie
                </button>
              )}
            </span>
          </div>
        )}
        {item.verdict && judged && (
          <span className={`ms-badge ${item.verdict}`}>
            {item.verdict === "accepted" ? "✓ zaakceptowane" : "✕ odrzucone"}
          </span>
        )}
        <button
          type="button"
          className="mb-x"
          aria-label={`Usuń ${item.name} z partii`}
          title="usuń zdjęcie z partii"
          onClick={() => on.remove(item.id)}
        >
          ×
        </button>
      </div>
      <figcaption>
        <span className="nm" title={item.name}>
          {item.name}
        </span>
        {picture && !state && judged && (
          <>
            <button
              type="button"
              aria-label="Zaakceptuj"
              aria-pressed={item.verdict === "accepted"}
              title="zaakceptuj"
              onClick={() => on.judge(item.id, item.verdict === "accepted" ? "" : "accepted")}
            >
              ✓
            </button>
            <button
              type="button"
              aria-label="Odrzuć"
              aria-pressed={item.verdict === "rejected"}
              title="odrzuć"
              onClick={() => on.judge(item.id, item.verdict === "rejected" ? "" : "rejected")}
            >
              ✕
            </button>
          </>
        )}
        {picture && view !== "photo" && view !== "mask" && (
          <a href={downloadUrl(picture, fileName(item, view))} aria-label="Pobierz" title="pobierz">
            ↓
          </a>
        )}
        {view === "mask" && !state && (
          <button
            type="button"
            aria-label="Wgraj własną maskę"
            title="wgraj własną maskę PNG (łóżko białe, reszta czarna)"
            onClick={() => on.ownMask(item.id)}
          >
            ↑
          </button>
        )}
        {view === "background" && !state && !!pictureOf(item, "mask") && (
          <button
            type="button"
            aria-label="Własne ustawienie"
            aria-pressed={!!item.params.place}
            title="ustaw łóżko inaczej tylko na tym zdjęciu"
            onClick={() => on.ownPlace(item.id)}
          >
            ⤡
          </button>
        )}
        {canRedo && !state && (
          <button
            type="button"
            aria-label="Zrób ponownie"
            title="zrób ten krok jeszcze raz dla tego zdjęcia"
            onClick={() => on.redo(item.id, view)}
          >
            ↻
          </button>
        )}
      </figcaption>
      {result?.warning && <div className="hint warn">{result.warning}</div>}
      {result && props.outdated && (
        <div className="hint warn">
          zrobione przy innych ustawieniach — ponów krok {view === "fill" ? 3 : 2}
        </div>
      )}
      {lost && <div className="hint warn">wcześniejszy krok zmieniono — zrób ten krok ponownie</div>}
      {preview && <div className="hint">podgląd ustawienia, jeszcze bez cieni</div>}
      {view === "background" && !!item.params.place && <div className="hint">własne ustawienie łóżka</div>}
    </figure>
  );
});

/** Cutting the bed out costs work, so it waits until the tile can be seen. */
function LazyPreview({ item, preview }: { item: Item; preview: Preview }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry && setSeen(entry.isIntersecting), {
      rootMargin: "200px",
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={ref} className="ms-preview">
      {seen && (
        <BedPreview
          room={preview.room}
          photoUrl={item.upload?.url}
          maskUrl={pictureOf(item, "mask")?.mask_url}
          bed={preview.bed}
          place={preview.place}
          width={320}
          label={`Podgląd: ${item.name}`}
        />
      )}
    </span>
  );
}
