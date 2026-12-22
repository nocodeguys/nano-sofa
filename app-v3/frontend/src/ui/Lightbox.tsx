import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { downloadUrl } from "@/lib/batch";

export interface Picture {
  url: string;
  /** shown instead of `url` when that file is too big to look at (8K); the download is always `url` */
  preview?: string;
  /** shown on the other side of the slider: usually the original photo */
  before?: string | null;
  name: string;
  note?: string;
}

/** Pictures at full size. Arrows move, Esc closes, a slider compares with the original. */
export function Lightbox(props: {
  pictures: Picture[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** more buttons for the open picture, e.g. accept / reject */
  children?: ReactNode;
  /** what the slider compares with, when it is not the original photo */
  beforeLabel?: string;
}) {
  const { pictures, index, onIndex, onClose } = props;
  const [split, setSplit] = useState<number | null>(null);
  const picture = pictures[index];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowRight" && index < pictures.length - 1) onIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, pictures.length, onIndex, onClose]);
  if (!picture) return null;
  const comparing = split !== null && !!picture.before;
  // In <body>: the left pane has its own stacking order, below the bar at the top.
  return createPortal(
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={picture.name}>
      <header>
        <span>
          {picture.name}
          {picture.note && <span className="faint"> · {picture.note}</span>}
        </span>
        <span className="lightbox-actions">
          {props.children}
          {picture.before && (
            <button
              type="button"
              className={`ghost-btn${comparing ? " on" : ""}`}
              onClick={() => setSplit(comparing ? null : 50)}
            >
              {props.beforeLabel ?? "Porównaj z oryginałem"}
            </button>
          )}
          <a className="ghost-btn" href={downloadUrl(picture.url, picture.name)}>
            Pobierz
          </a>
          <button type="button" className="ghost-btn" onClick={onClose}>
            Zamknij
          </button>
        </span>
      </header>
      <div className="lightbox-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="lightbox-frame">
          <img src={picture.preview ?? picture.url} alt={picture.name} />
          {comparing && (
            <>
              <img
                className="before"
                src={picture.before as string}
                alt="oryginał"
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
              />
              <input
                type="range"
                min={0}
                max={100}
                value={split}
                aria-label="Oryginał / wynik"
                onChange={(e) => setSplit(Number(e.target.value))}
              />
            </>
          )}
        </div>
      </div>
      {pictures.length > 1 && (
        <footer>
          <button
            type="button"
            className="ghost-btn"
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
          >
            ← Poprzednie
          </button>
          <span className="mono">
            {index + 1} / {pictures.length}
          </span>
          <button
            type="button"
            className="ghost-btn"
            disabled={index === pictures.length - 1}
            onClick={() => onIndex(index + 1)}
          >
            Następne →
          </button>
        </footer>
      )}
    </div>,
    document.body,
  );
}
