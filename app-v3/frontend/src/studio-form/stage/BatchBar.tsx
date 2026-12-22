/* The line over the pictures of a batch: how far it is, and stop, go on, repeat, download. */
import { useEffect, useRef } from "react";
import { useBatchActions } from "@/api/hooks";
import type { Batch } from "@/api/types";
import { money, plural } from "@/lib/format";
import { PausedNote } from "@/ui/PausedNote";
import { useToast } from "@/ui/Toast";
import { useStudio } from "../context";
import { finishedOf, statusOf, useZip } from "./results";

export function BatchBar({ batch, busyText }: { batch: Batch; busyText: string }) {
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const zip = useZip();
  // the results are below the long list of colours: after an order or a reload, go to them
  const bar = useRef<HTMLDivElement>(null);
  const { arrived } = useStudio().session;
  useEffect(() => {
    if (arrived && batch.id) bar.current?.scrollIntoView({ block: "start" });
  }, [arrived, batch.id]);
  const statuses = batch.items.map((item) => statusOf(batch, item));
  const count = (...wanted: string[]) => statuses.filter((s) => wanted.includes(s)).length;
  const total = batch.items.length;
  const done = count("done");
  const failed = count("failed");
  const working = count("queued", "running") > 0;
  const act = (request: Promise<unknown>) => request.catch((error: Error) => toast(error.message, "error"));
  return (
    <div className="sf-bar" ref={bar}>
      <div className="sf-bar-line">
        <span aria-live="polite">
          {working ? busyText : batch.status === "cancelled" ? "Anulowano" : "Gotowe"} ·{" "}
          <span className="mono">
            {done}/{total}
          </span>
          {failed > 0 && ` · ${plural(failed, "nieudane", "nieudane", "nieudanych")}`}
          {batch.cost > 0 && ` · ${money(batch.cost)} łącznie`}
        </span>
        <span className="sf-bar-actions">
          {working && batch.status === "active" && (
            <button type="button" className="chip" onClick={() => act(actions.pause())}>
              Wstrzymaj
            </button>
          )}
          {count("queued", "running", "paused") > 0 && (
            <button type="button" className="chip" onClick={() => act(actions.cancel())}>
              Anuluj resztę
            </button>
          )}
          {!working && failed > 0 && batch.status !== "cancelled" && (
            <button type="button" className="chip" onClick={() => act(actions.retry())}>
              Ponów nieudane
            </button>
          )}
          {done > 1 && (
            <button
              type="button"
              className="chip on"
              disabled={zip.busy}
              onClick={() => zip.download(finishedOf(batch))}
            >
              {zip.busy ? "Pakuję…" : `Pobierz ${done} (ZIP)`}
            </button>
          )}
        </span>
      </div>
      {working && (
        <progress className="sf-progress" value={done + failed} max={total} aria-label="Postęp partii" />
      )}
      <PausedNote batch={batch} onResume={actions.resume} />
    </div>
  );
}
