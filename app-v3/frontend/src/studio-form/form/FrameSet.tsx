/* "Generuj cały zestaw": the seven product-page frames in one click. */
import { useBatch, useBatchActions } from "@/api/hooks";
import type { Batch } from "@/api/types";
import { currentStep, progress } from "@/lib/batch";
import { useToast } from "@/ui/Toast";
import { useStudio } from "../context";
import { readNote } from "../names";
import { priceTag } from "../pricing";
import { finishedOf, useZip } from "../stage/results";

export function FrameSet({ count }: { count: number }) {
  const { prices, orders, session } = useStudio();
  const batch = useBatch(session.idFor("preview")).data;
  const shown = batch?.kind.endsWith("-frames") ? batch : undefined;
  const cost = priceTag(prices.frames(count));
  return (
    <div className="frame-set">
      <button type="button" className="frame-set-btn" disabled={orders.sending} onClick={orders.frames}>
        Generuj cały zestaw · {count} kadrów {cost && <span className="cost">{cost}</span>}
      </button>
      {shown && <FrameNote batch={shown} />}
    </div>
  );
}

function FrameNote({ batch }: { batch: Batch }) {
  const actions = useBatchActions(batch.id);
  const zip = useZip();
  const toast = useToast();
  const retry = () => actions.retry().catch((e: Error) => toast(e.message, "error"));
  const { done, open, total } = progress(batch);
  const failed = batch.items.filter((i) => currentStep(i)?.status === "failed");
  const names = failed.map((i) => readNote(i).frame).join(", ");
  return (
    <span className="frame-set-note" aria-live="polite">
      {open > 0
        ? `Generuję zestaw… ${done}/${total}`
        : failed.length
          ? `Gotowe ${done}/${total}. Nie wyszło: ${names}.`
          : `Gotowe ${done}/${total} — kadry są w galerii.`}
      {open === 0 && failed.length > 0 && (
        <button type="button" className="chip" onClick={retry}>
          Ponów nieudane
        </button>
      )}
      {open === 0 && done > 1 && (
        <button
          type="button"
          className="chip on"
          disabled={zip.busy}
          onClick={() => zip.download(finishedOf(batch))}
        >
          {zip.busy ? "Pakuję…" : "Pobierz zestaw (ZIP)"}
        </button>
      )}
    </span>
  );
}
