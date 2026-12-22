/* One picture of a colour set or a series, in every state it can be in. */

import { useBatchActions } from "@/api/hooks";
import type { Batch, Item } from "@/api/types";
import { currentStep, downloadUrl, thumb } from "@/lib/batch";
import { ErrorBox, Ic } from "@/ui/bits";
import { useToast } from "@/ui/Toast";
import { DownloadIcon } from "../icons";
import { downloadName, extension, readNote } from "../names";
import { type ItemStatus, pictureOf, sameAgain, statusOf } from "./results";

const WAITING: Partial<Record<ItemStatus, string>> = {
  waiting: "czeka na pierwszy kolor",
  queued: "czeka w kolejce",
  running: "renderuję…",
  paused: "wstrzymane",
  cancelled: "anulowane",
};

export function Tile(props: { batch: Batch; item: Item; badge?: string; onOpen: () => void }) {
  const { batch, item } = props;
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const note = readNote(item);
  const step = currentStep(item);
  const status = statusOf(batch, item);
  const picture = pictureOf(item);
  const waiting = WAITING[status];
  const caption = [note.colourName, note.materialName].filter(Boolean).join(" · ");
  const again = () =>
    step && actions.redo(item.id, sameAgain(item, step)).catch((e: Error) => toast(e.message, "error"));
  const retry = () => actions.retry([item.id]).catch((e: Error) => toast(e.message, "error"));
  return (
    <figure className="sf-tile" data-status={status} aria-label={caption}>
      <div className="sf-tile-picture">
        {picture ? (
          <button
            type="button"
            className="sf-cover"
            aria-label={`Powiększ: ${caption}`}
            onClick={props.onOpen}
          >
            <img className={waiting ? "old" : ""} src={thumb(picture, 480)} alt={caption} loading="lazy" />
          </button>
        ) : (
          status !== "failed" && <span className="ico">{Ic.sparkle}</span>
        )}
        {props.badge && <span className="sf-badge">{props.badge}</span>}
        {status === "failed" && (
          <ErrorBox compact error={step} onRetry={batch.status === "cancelled" ? undefined : retry} />
        )}
      </div>
      <figcaption>
        <span className="sf-dot" style={{ background: note.hex || "#888" }} />
        <span className="sf-caption" title={caption}>
          {note.colourName} <span className="faint">· {waiting ?? note.materialName}</span>
        </span>
      </figcaption>
      {status === "done" && (
        <div className="sf-tile-actions">
          <button type="button" className="sf-mini" title="Wygeneruj ten kafelek ponownie" onClick={again}>
            ↻ regeneruj
          </button>
          <a className="sf-mini" href={downloadUrl(picture, downloadName(note, picture))}>
            <DownloadIcon size={12} /> {extension(picture).toUpperCase()}
          </a>
        </div>
      )}
    </figure>
  );
}
