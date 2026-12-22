import { useState } from "react";
import type { Batch } from "@/api/types";
import { useToast } from "./Toast";

/** Shown while a batch is stopped: why, and the button that lets it go on. */
export function PausedNote({ batch, onResume }: { batch: Batch; onResume: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (batch.status !== "paused") return null;
  return (
    <div className="ed-err paused-note" role="status">
      <strong>Wstrzymane.</strong>{" "}
      {batch.pause_reason || "Zdjęcia, które czekają, ruszą po wznowieniu. Gotowe są bezpieczne."}
      <button
        type="button"
        className="ghost-btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          onResume()
            .catch((e: Error) => toast(e.message, "error"))
            .finally(() => setBusy(false));
        }}
      >
        Wznów
      </button>
    </div>
  );
}
