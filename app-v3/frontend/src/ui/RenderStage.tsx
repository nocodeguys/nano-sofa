/* The left side of a page that makes one render at a time. */
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import { useBatchActions } from "@/api/hooks";
import type { Batch, BatchSummary, Step, StepResult } from "@/api/types";
import { resultOf, thumb } from "@/lib/batch";
import { dateTime } from "@/lib/format";
import { isBusy, type RenderPage } from "@/lib/useRenderPage";
import { ErrorBox, Spinner } from "./bits";
import { OutputImage } from "./OutputImage";
import { RenderWaiting } from "./RenderWaiting";
import { useToast } from "./Toast";
import "./render.css";

export function RenderStage(props: {
  page: RenderPage;
  frame: CSSProperties;
  empty: ReactNode;
  /** "Komponuję kadr…" */
  doing: string;
  note?: ReactNode;
  picture: (result: StepResult, step: Step) => ReactNode;
  /** the line under a finished render */
  meta: (result: StepResult, step: Step) => ReactNode;
  /** puts the settings of the shown render back into the form; left out when they are there already */
  onReuse?: () => void;
}) {
  const { page } = props;
  const { batch, step } = page;
  const result = resultOf(step);
  let content: ReactNode = <div className="ed-placeholder">{props.empty}</div>;
  if (page.sending)
    content = (
      <div className="ed-placeholder">
        <div className="ed-spinner" />
        Wysyłam zlecenie…
      </div>
    );
  else if (page.id && page.error && !batch) content = <ErrorBox error={page.error} />;
  else if (page.id && !batch) content = <Spinner />;
  else if (batch && step) {
    if (result) content = props.picture(result, step);
    else if (step.status === "failed") content = <Failed batch={batch} step={step} />;
    else if (step.status === "cancelled")
      content = <div className="ed-placeholder">Anulowane, zanim ruszyło — nic nie kosztowało.</div>;
    else content = <RenderWaiting batch={batch} step={step} doing={props.doing} note={props.note} />;
  }
  return (
    <div className="stage-canvas one-render">
      <div>
        <div className="ed-frame" style={props.frame}>
          {content}
        </div>
        {step && result && !page.sending && (
          <div className="ed-meta">
            {props.meta(result, step)}
            <Link to={`/history?render=${step.id}`}>szczegóły</Link>
          </div>
        )}
        {props.onReuse && !page.sending && (
          <button type="button" className="ghost-btn reuse" onClick={props.onReuse}>
            Użyj tych ustawień w formularzu
          </button>
        )}
        <RecentRenders page={page} />
      </div>
    </div>
  );
}

function Failed({ batch, step }: { batch: Batch; step: Step }) {
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  return (
    <ErrorBox
      error={step}
      onRetry={() => actions.retry([step.item_id]).catch((e: Error) => toast(e.message, "error"))}
    />
  );
}

/** The person's last renders of this page, also the ones still being made. */
function RecentRenders({ page }: { page: RenderPage }) {
  if (page.recent.length === 0) return null;
  return (
    <nav className="recent-strip" aria-label="Ostatnie">
      <Link to={page.path} className="new" title="nowy" aria-label="Nowy">
        ＋
      </Link>
      {page.recent.map((batch) => (
        <Link
          key={batch.id}
          to={`${page.path}/${batch.id}`}
          className={batch.id === page.id ? "on" : ""}
          aria-current={batch.id === page.id || undefined}
          title={`${batch.title} · ${dateTime(batch.created_at)}`}
          aria-label={batch.title}
        >
          <Tile batch={batch} />
        </Link>
      ))}
    </nav>
  );
}

function Tile({ batch }: { batch: BatchSummary }) {
  if (isBusy(batch)) return <span className="spin" />;
  if (batch.step_counts.failed) return <span title="nie udało się">!</span>;
  if (batch.step_counts.paused) return <span title="wstrzymane">❚❚</span>;
  if (batch.preview_url?.startsWith("/api/outputs/"))
    return <OutputImage src={thumb(batch.preview_url, 240)} alt="" lazy />;
  return <span>{batch.step_counts.done ? "▶" : "–"}</span>;
}
