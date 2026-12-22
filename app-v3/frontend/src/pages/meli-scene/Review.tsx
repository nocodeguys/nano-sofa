/* Going through the pictures at full size, also with the keyboard: arrows, A, R. */
import { useCallback, useEffect } from "react";
import type { Item } from "@/api/types";
import { Choice } from "@/ui/bits";
import { Lightbox, type Picture } from "@/ui/Lightbox";
import {
  about,
  canRestore,
  fileName,
  finalStage,
  openStage,
  pictureOf,
  STEP_VERB,
  type Stage,
  stepOf,
  VIEWS,
  type View,
} from "./model";
import type { TileActions } from "./Tile";

const VERDICT = { "": "do sprawdzenia", accepted: "zaakceptowane", rejected: "odrzucone" };
const REDO: Record<Stage, string> = { mask: "maskę", background: "tło", fill: "wypełnienie" };

/** The photo in this view, or the closest earlier picture it has. */
function shownStage(item: Item, view: View): View {
  const order: View[] = ["fill", "background", "mask"];
  if (view === "photo") return "photo";
  if (view === "mask") return pictureOf(item, "mask") ? "mask" : "photo";
  return order.slice(order.indexOf(view), 2).find((v) => pictureOf(item, v as Stage)) ?? "photo";
}

export function Review(props: {
  items: Item[]; // in the order they were opened; the list does not change under the person's hands
  index: number;
  view: View;
  onView: (view: View) => void;
  onIndex: (index: number) => void;
  onClose: () => void;
  price: (item: Item) => number;
  on: TileActions;
}) {
  const { items, index, on, onIndex, onClose } = props;
  const item = items[index];

  const judge = useCallback(
    (verdict: "accepted" | "rejected") => {
      if (!item || !finalStage(item)) return;
      on.judge(item.id, verdict);
      if (index < items.length - 1) onIndex(index + 1);
    },
    [item, index, items.length, on, onIndex],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("textarea, dialog, input:not([type=range])");
      if (typing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "a") judge("accepted");
      if (e.key.toLowerCase() === "r") judge("rejected");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [judge]);

  if (!item) return null;
  const pictures = items.map((it): Picture => {
    const stage = shownStage(it, props.view);
    const original = it.upload?.url ?? "";
    if (stage === "photo") return { url: original, name: it.name, note: "oryginał" };
    const result = pictureOf(it, stage);
    const label = VIEWS.find((v) => v.value === stage)?.label;
    return {
      url: result?.image_url ?? result?.mask_url ?? original,
      before: original,
      name: fileName(it, stage),
      note: `${label} · ${VERDICT[it.verdict]}`,
    };
  });
  const busy = openStage(item);
  const failed = (["mask", "background", "fill"] as Stage[]).find(
    (s) => stepOf(item, s)?.status === "failed",
  );
  const redo = (["mask", "background", "fill"] as Stage[]).filter(
    (s) => s === "mask" || pictureOf(item, "mask"),
  );

  return (
    <Lightbox pictures={pictures} index={index} onIndex={onIndex} onClose={onClose}>
      <div className="meli-scene">
        <Choice value={props.view} options={VIEWS} onChange={props.onView} />
        <span className="ms-row">
          <button
            type="button"
            className={`ghost-btn${item.verdict === "accepted" ? " on" : ""}`}
            aria-pressed={item.verdict === "accepted"}
            disabled={!finalStage(item)}
            onClick={() => judge("accepted")}
          >
            ✓ Zaakceptuj (A)
          </button>
          <button
            type="button"
            className={`ghost-btn${item.verdict === "rejected" ? " on" : ""}`}
            aria-pressed={item.verdict === "rejected"}
            disabled={!finalStage(item)}
            onClick={() => judge("rejected")}
          >
            ✕ Odrzuć (R)
          </button>
        </span>
        <span className="ms-row">
          {busy ? (
            <span className="mono">{STEP_VERB[busy]}</span>
          ) : (
            <>
              <span className="faint">zrób ponownie ({about(props.price(item))}):</span>
              {redo.map((stage) => (
                <button
                  key={stage}
                  type="button"
                  className="ghost-btn"
                  onClick={() => on.redo(item.id, stage)}
                >
                  ↻ {REDO[stage]}
                </button>
              ))}
              {failed && canRestore(item, failed) && (
                <button type="button" className="ghost-btn" onClick={() => on.restore(item.id)}>
                  Przywróć poprzednie
                </button>
              )}
            </>
          )}
        </span>
        {failed && !busy && <span className="ms-review-error">{stepOf(item, failed)?.error}</span>}
      </div>
    </Lightbox>
  );
}
