import type { ReactNode } from "react";
import { useUploading } from "@/lib/uploading";
import { Ic } from "./bits";

/** The two-pane page: pictures on the left, the form on the right. */
export function Workspace({ stage, children }: { stage: ReactNode; children: ReactNode }) {
  return (
    <div className="shell">
      <section className="stage-pane" aria-label="Podgląd">
        {stage}
      </section>
      <section className="form-pane" aria-label="Ustawienia">
        {children}
      </section>
    </div>
  );
}

/** The bar at the bottom of the form: what will happen, what it costs, and the button. */
export function FormFoot(props: {
  lead: ReactNode;
  meta?: ReactNode[];
  action?: { label: ReactNode; cost?: string; onClick: () => void; disabled?: boolean };
  children?: ReactNode;
}) {
  const uploading = useUploading();
  return (
    <div className="form-foot">
      <div className="foot-summary">
        <div className="foot-lead">{props.lead}</div>
        <div className="foot-meta">
          {props.meta?.filter(Boolean).map((part, i) => (
            <span key={i} className="mono">
              {i > 0 && <span className="dot"> · </span>}
              {part}
            </span>
          ))}
        </div>
      </div>
      <div className="foot-actions">
        {props.children}
        {props.action && (
          <button
            type="button"
            className="foot-gen"
            disabled={props.action.disabled || uploading}
            onClick={props.action.onClick}
          >
            <span className="ico">{Ic.sparkle}</span>
            <span>{uploading ? "Wysyłam zdjęcie…" : props.action.label}</span>
            {props.action.cost && <span className="cost">{props.action.cost}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
