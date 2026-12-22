/* What covers the preview while one picture is being made. */

import { useBatchActions } from "@/api/hooks";
import type { Batch, Step } from "@/api/types";
import { useElapsed } from "@/lib/useElapsed";
import { Ic } from "@/ui/bits";
import { useToast } from "@/ui/Toast";
import { useStudio } from "../context";
import { phase } from "../pricing";
import { useEta } from "../useEta";

export function Rendering({ batch, step }: { batch: Batch; step: Step }) {
  const { models } = useStudio();
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const text = (name: string) => String(step.fields[name] ?? "");
  const running = step.status === "running";
  const elapsed = useElapsed(running ? step.started_at : null);
  const eta = useEta(text("model"), text("res"), step.files.filter((f) => f.field === "references").length);
  const over = elapsed > eta.p90_s;
  const model = models.find((m) => m.id === text("model"))?.short ?? text("model");
  const time = `${elapsed} s${over ? "" : ` / ~${Math.round(eta.p50_s)} s`}`;
  const facts = [
    model,
    text("aspect"),
    text("res"),
    running && time,
    eta.source === "measured" && "zmierzone",
  ];
  return (
    <div className="gen-overlay" data-testid="rendering">
      <div className="gen-card">
        <div className="lead" aria-live="polite">
          <span className="ico">{Ic.sparkle}</span>
          {running ? phase(elapsed, eta) : "Czeka w kolejce…"}
        </div>
        <div className="gen-bar">
          <div
            style={running && !over ? { width: `${Math.min(elapsed / eta.p50_s, 0.97) * 100}%` } : undefined}
          />
        </div>
        <div className="meta">{facts.filter(Boolean).join(" · ")}</div>
        <div className="sf-gen-foot">
          <span>Możesz zamknąć kartę — render poczeka tutaj.</span>
          {/* a running render is already paid for: the server lets it finish */}
          {!running && (
            <button
              type="button"
              className="sf-link"
              onClick={() => actions.cancel().catch((e: Error) => toast(e.message, "error"))}
            >
              Anuluj
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
