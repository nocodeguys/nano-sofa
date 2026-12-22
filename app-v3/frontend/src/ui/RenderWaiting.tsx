/* What a person sees in the picture frame while their render is not there yet. */
import type { ReactNode } from "react";
import { useBatchActions, useSystem } from "@/api/hooks";
import type { Batch, Step } from "@/api/types";
import { clock, useElapsed } from "@/lib/useElapsed";
import "./render.css";
import { useToast } from "./Toast";

export function RenderWaiting(props: {
  batch: Batch;
  step: Step;
  /** "Komponuję kadr…" */
  doing: string;
  /** model, format, how long it usually takes */
  note?: ReactNode;
}) {
  const { batch, step } = props;
  const system = useSystem();
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const running = step.status === "running";
  const elapsed = useElapsed(running ? step.started_at : step.queued_at);
  const run = (action: () => Promise<unknown>) => () =>
    action().catch((e: Error) => toast(e.message, "error"));

  if (step.status === "paused") {
    return (
      <div className="ed-placeholder" role="status">
        Wstrzymane. {batch.pause_reason}
        <div className="frame-actions">
          <button type="button" className="ghost-btn" onClick={run(actions.resume)}>
            Wznów
          </button>
          <button type="button" className="ghost-btn" onClick={run(actions.cancel)}>
            Anuluj
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="ed-placeholder">
      <div className="ed-spinner" />
      <span role="status">
        {running ? props.doing : step.attempts > 0 ? "Ponawiam…" : "Czeka w kolejce…"}
      </span>{" "}
      {clock(elapsed)}
      {!running && step.attempts > 0 && <div>Poprzednia próba nie wyszła: {step.error}</div>}
      {props.note && <div className="frame-note">{props.note}</div>}
      {system.data?.worker_alive === false && (
        <div>Serwer zdjęć chwilowo nie działa. Zlecenie poczeka i ruszy samo.</div>
      )}
      <div className="frame-note">Możesz zamknąć tę kartę — praca trwa na serwerze.</div>
      {!running && (
        <div className="frame-actions">
          <button type="button" className="ghost-btn" onClick={run(actions.cancel)}>
            Anuluj
          </button>
        </div>
      )}
    </div>
  );
}
