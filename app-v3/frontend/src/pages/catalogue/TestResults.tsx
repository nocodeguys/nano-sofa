/* The two pictures of a test, and the tests made before. */
import { useBatchActions, useBatches } from "@/api/hooks";
import type { Batch } from "@/api/types";
import { currentStep, resultOf, thumb } from "@/lib/batch";
import { dateTime, money } from "@/lib/format";
import { ErrorBox, Spinner } from "@/ui/bits";
import { useToast } from "@/ui/Toast";
import { DRAFT_TITLE, KIND } from "./testOrder";

export function TestSide(props: {
  title: string;
  batch: Batch | undefined;
  empty: string;
  error: unknown;
  onOpen: () => void;
}) {
  const { batch } = props;
  return (
    <figure className="test-side" aria-label={props.title}>
      <figcaption>
        <strong>{props.title}</strong>
        {batch && <small>{batch.items[0]?.name}</small>}
        {batch && batch.cost > 0 && <small className="mono">{money(batch.cost)}</small>}
      </figcaption>
      {batch ? (
        <Outcome batch={batch} onOpen={props.onOpen} />
      ) : props.error ? (
        <ErrorBox error={props.error} />
      ) : (
        <div className="test-frame">{props.empty}</div>
      )}
    </figure>
  );
}

function Outcome({ batch, onOpen }: { batch: Batch; onOpen: () => void }) {
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const item = batch.items[0];
  const step = item && currentStep(item);
  const picture = resultOf(step)?.image_url;
  const run = (work: Promise<unknown>) => work.catch((e: Error) => toast(e.message, "error"));
  if (picture) {
    return (
      <button type="button" className="test-frame" onClick={onOpen} title="Powiększ i porównaj">
        <img src={thumb(picture, 960)} alt={batch.title} />
      </button>
    );
  }
  if (batch.status === "paused") {
    return (
      <div className="test-frame">
        <p>Wstrzymane: {batch.pause_reason || "ktoś zatrzymał to zlecenie."}</p>
        <button type="button" className="ghost-btn" onClick={() => run(actions.resume())}>
          Wznów
        </button>
      </div>
    );
  }
  if (step?.status === "failed") {
    return (
      <div className="test-frame">
        <ErrorBox error={step} onRetry={() => run(actions.retry())} />
      </div>
    );
  }
  if (!step || step.status === "cancelled") return <div className="test-frame">Anulowane.</div>;
  return (
    <div className="test-frame">
      <Spinner label={step.status === "running" ? "Model pracuje…" : "Czeka w kolejce…"} />
    </div>
  );
}

export function RecentTests({ open, onOpen }: { open: string | null; onOpen: (id: string) => void }) {
  const batches = useBatches({ kind: [KIND], limit: 40 });
  const tests = (batches.data ?? []).filter((b) => b.title.startsWith(DRAFT_TITLE)).slice(0, 8);
  if (!tests.length) return null;
  return (
    <section className="recent-tests" aria-label="Ostatnie próby">
      <h4>Ostatnie próby</h4>
      {tests.map((test) => (
        <button
          key={test.id}
          type="button"
          aria-pressed={test.id === open}
          className={test.id === open ? "on" : ""}
          onClick={() => onOpen(test.id)}
        >
          {test.preview_url ? <img src={thumb(test.preview_url, 240)} alt="" /> : <span />}
          <span>
            {test.title.slice(DRAFT_TITLE.length)}
            <small>
              {dateTime(test.created_at)} · {test.user_name}
            </small>
          </span>
        </button>
      ))}
    </section>
  );
}
