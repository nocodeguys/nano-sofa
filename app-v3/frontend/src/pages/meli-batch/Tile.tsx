import { memo } from "react";
import type { Item } from "@/api/types";
import { currentStep, downloadUrl, thumb } from "@/lib/batch";
import { Ic } from "@/ui/bits";
import { fileName, isBusy, pictureOf, stateOf } from "./photos";

export interface TileActions {
  open: (item: string) => void;
  judge: (item: Item, verdict: "accepted" | "rejected") => void;
  redo: (item: Item) => void;
  remove: (item: Item) => void;
}

/** One photo of the batch. Drawn again only when its own data changes. */
export const Tile = memo(function Tile(props: {
  item: Item;
  before: boolean;
  closed: boolean;
  actions: TileActions;
}) {
  const { item, actions, closed } = props;
  const state = stateOf(item);
  const step = currentStep(item);
  const picture = pictureOf(item);
  const after = picture && !props.before;
  const src = after ? picture.url : item.upload?.url;
  const css = state === "failed" ? "error" : picture ? "done" : state;
  return (
    <figure className={`mb-tile ${css} ${item.verdict}`} aria-label={item.name}>
      <div className="mb-img">
        <button
          type="button"
          className="mb-open"
          aria-label={`Powiększ ${item.name}`}
          disabled={!picture}
          onClick={() => actions.open(item.id)}
        >
          {src && (
            <img
              src={thumb(src, 480)}
              alt={after ? "po zmianie koloru" : "zdjęcie źródłowe"}
              loading="lazy"
              decoding="async"
            />
          )}
        </button>
        {state === "running" && (
          <div className="mb-veil">
            <div className="ed-spinner" />
            zmieniam kolor…
          </div>
        )}
        {state === "queued" && (
          <div className="mb-veil">{step?.attempts ? "zaraz spróbuję ponownie" : "w kolejce"}</div>
        )}
        {state === "paused" && <div className="mb-veil">wstrzymane</div>}
        {state === "failed" && (
          <div className="mb-veil err" role="alert" title={step?.error_detail}>
            {step?.error}
          </div>
        )}
        {!isBusy(item) && (
          <button
            type="button"
            className="mb-x"
            aria-label={`Usuń ${item.name} z partii`}
            onClick={() => actions.remove(item)}
          >
            ×
          </button>
        )}
      </div>
      <figcaption>
        <span className="nm" title={item.name}>
          {item.name}
        </span>
        {picture && (
          <>
            <button
              type="button"
              className={item.verdict === "accepted" ? "ok" : ""}
              aria-pressed={item.verdict === "accepted"}
              aria-label={`Akceptuj ${item.name}`}
              title="akceptuj"
              onClick={() => actions.judge(item, "accepted")}
            >
              {Ic.check}
            </button>
            <button
              type="button"
              className={item.verdict === "rejected" ? "no" : ""}
              aria-pressed={item.verdict === "rejected"}
              aria-label={`Odrzuć ${item.name}`}
              title="odrzuć"
              onClick={() => actions.judge(item, "rejected")}
            >
              {Ic.close}
            </button>
            <a
              href={downloadUrl(picture.url, fileName(item))}
              download
              aria-label={`Pobierz ${item.name}`}
              title="pobierz"
            >
              ↓
            </a>
          </>
        )}
        {!closed && !isBusy(item) && state !== "new" && (
          <button
            type="button"
            aria-label={`Ponów ${item.name}`}
            title="zmień kolor tego zdjęcia jeszcze raz"
            onClick={() => actions.redo(item)}
          >
            ↻
          </button>
        )}
      </figcaption>
    </figure>
  );
});
