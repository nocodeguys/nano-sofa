/* The left side of pages that edit one photo: the picture, what is being made,
   before / after, and all results of the photo as small pictures. */
import type { ReactNode } from "react";
import type { Step, Upload } from "@/api/types";
import { isOpen } from "@/lib/batch";
import { Choice, ErrorBox } from "./bits";
import { Elapsed } from "./Elapsed";

export interface StagePicture {
  src: string;
  alt: string;
  width: number;
  height: number;
  /** has a transparent background: show a checkerboard behind it */
  clear?: boolean;
}

export interface StripTile {
  id: string;
  label: string;
  src: string | null;
  step: Step | undefined;
}

export function ResultStage<View extends string>(props: {
  photo: Upload | null;
  picture: StagePicture | null;
  empty: ReactNode;
  /** the edit that is waiting or being made, when it is the one to show */
  working: { step: Step; text: string; note: string } | null;
  failed: Step | undefined;
  onRetry: () => void;
  views: { value: View; label: string }[];
  view: View;
  onView: (view: View) => void;
  strip: StripTile[];
  shownId: string | undefined;
  onPick: (id: string) => void;
  onOpen?: () => void;
  /** the line under the picture: download, size, price … */
  children?: ReactNode;
}) {
  const { photo, picture, working } = props;
  const size = picture ?? photo;
  return (
    <div className="stage-canvas result-stage">
      <div className="result-column">
        <div
          className={`ed-frame${photo && photo.height > photo.width ? " vertical" : ""}${picture?.clear ? " clear" : ""}`}
          style={{ aspectRatio: size ? `${size.width} / ${size.height}` : "4 / 3" }}
        >
          {working ? (
            <Working {...working} />
          ) : picture ? (
            <button type="button" className="ed-open" aria-label="Powiększ zdjęcie" onClick={props.onOpen}>
              <img src={picture.src} alt={picture.alt} />
            </button>
          ) : (
            <div className="ed-placeholder">{props.empty}</div>
          )}
        </div>
        {props.failed && <ErrorBox error={props.failed} onRetry={props.onRetry} />}
        {photo && (
          <div className="ed-meta">
            {props.views.length > 1 && (
              <Choice value={props.view} options={props.views} onChange={props.onView} />
            )}
            {props.children}
          </div>
        )}
        {props.strip.length > 1 && (
          <ul className="ed-hist" aria-label="Wyniki tego zdjęcia">
            {props.strip.map((tile) => (
              <li key={tile.id}>
                <Tile tile={tile} on={tile.id === props.shownId} onPick={props.onPick} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Working({ step, text, note }: { step: Step; text: string; note: string }) {
  return (
    <output className="ed-placeholder">
      <span className="ed-spinner" />
      {step.status === "running" && (
        <>
          {text} <Elapsed since={step.started_at ?? step.queued_at} />
        </>
      )}
      {step.status === "queued" &&
        (step.attempts > 0 ? "Chwilowy błąd — zaraz spróbuję jeszcze raz" : "Czeka w kolejce…")}
      {step.status === "paused" && "Wstrzymane"}
      <br />
      <span className="faint">{note}</span>
    </output>
  );
}

function Tile({ tile, on, onPick }: { tile: StripTile; on: boolean; onPick: (id: string) => void }) {
  return (
    <button
      type="button"
      className={on ? "on" : ""}
      title={tile.label}
      aria-label={tile.label}
      aria-pressed={on}
      onClick={() => onPick(tile.id)}
    >
      {tile.src ? (
        <img src={tile.src} alt="" loading="lazy" />
      ) : isOpen(tile.step) ? (
        <span className="spin" />
      ) : (
        "!"
      )}
    </button>
  );
}
