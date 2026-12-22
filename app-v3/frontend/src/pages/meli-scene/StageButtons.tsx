/* The buttons of one step: try three, do the rest, all again — each with its price first. */
import { useState } from "react";
import type { Item } from "@/api/types";
import { plural } from "@/lib/format";
import { useUploading } from "@/lib/uploading";
import { ErrorBox, Ic } from "@/ui/bits";
import { Confirm } from "@/ui/Dialog";
import { about, estimate, STAGE_NAME, type Stage, type StagePlan } from "./model";
import type { RunOptions } from "./useScene";

const TRY = 3;
const LABEL: Record<Stage, { all: string; again: string }> = {
  mask: { all: "Zaznacz maski", again: "Zaznacz wszystkie od nowa" },
  background: { all: "Zastosuj tło", again: "Zastosuj tło od nowa" },
  fill: { all: "Wypełnij łóżka", again: "Wypełnij wszystkie od nowa" },
};
const photos = (n: number) => plural(n, "zdjęcie", "zdjęcia", "zdjęć");
const LEFT_OUT: Record<string, (n: number) => string> = {
  waiting: (n) => `${photos(n)} już w kolejce`,
  no_mask: (n) => `${photos(n)} bez gotowej maski — na razie pominięte`,
  no_background: (n) => `${photos(n)} bez gotowego tła — na razie pominięte`,
  expired: (n) => `${photos(n)} — pliki poprzedniego kroku już usunięto, zrób go od nowa`,
  own_mask: (n) => `${photos(n)} z własną maską — zostaje bez zmian`,
};

export function StageButtons(props: {
  stage: Stage;
  plan: StagePlan | undefined;
  items: Item[];
  price: (item: Item) => number;
  onRun: (stage: Stage, options: RunOptions) => Promise<void>;
}) {
  const { stage, plan, items } = props;
  const [error, setError] = useState<unknown>(null);
  const [ordering, setOrdering] = useState(false);
  const uploading = useUploading();
  const busy = ordering || uploading;
  const [asking, setAsking] = useState(false);
  const pricesOf = (ids: string[]) => {
    const wanted = new Set(ids);
    return items.filter((i) => wanted.has(i.id)).map(props.price);
  };
  const todo = pricesOf(plan?.todo ?? []);
  const ready = pricesOf(plan?.ready ?? []);
  const started = ready.length > todo.length || (plan?.left_out.waiting ?? 0) > 0;
  const redone = plan?.outdated.filter((id) => plan.todo.includes(id)).length ?? 0;
  const kept = (plan?.outdated.length ?? 0) - redone;

  const start = async (options: RunOptions) => {
    setAsking(false);
    setOrdering(true);
    setError(null);
    try {
      await props.onRun(stage, options);
    } catch (e) {
      setError(e);
    } finally {
      setOrdering(false);
    }
  };
  const waiting = todo.length === 0 && !!plan?.left_out.waiting;
  let label = LABEL[stage].all;
  if (ordering) label = "Zlecam…";
  else if (uploading) label = "Wysyłam zdjęcie…";
  else if (waiting) label = "W kolejce…";
  else if (started && todo.length) label = "Zrób resztę";
  const sum = (prices: number[]) => about(prices.reduce((a, b) => a + b, 0));

  return (
    <div className="ms-run">
      {todo.length > 0 && <p className="ms-estimate">{estimate(todo)}</p>}
      <div className="ms-row">
        {todo.length > TRY && (
          <button
            type="button"
            className="ms-try"
            disabled={busy}
            onClick={() => start({ limit: TRY })}
            title="Zrób trzy pierwsze, sprawdź wynik i dopiero wtedy resztę"
          >
            Wypróbuj na {TRY} zdjęciach · {sum(todo.slice(0, TRY))}
          </button>
        )}
        {(todo.length > 0 || ready.length === 0 || waiting) && (
          <button
            type="button"
            className="foot-gen"
            disabled={busy || waiting || items.length === 0}
            onClick={() => start({})}
          >
            <span className="ico">{Ic.sparkle}</span>
            <span>
              {label}
              {todo.length > 0 && ` (${todo.length}) · ${sum(todo)}`}
            </span>
          </button>
        )}
        {todo.length === 0 && ready.length > 0 && !waiting && (
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => setAsking(true)}>
            {LABEL[stage].again} ({ready.length}) · {sum(ready)}
          </button>
        )}
      </div>
      {redone > 0 && (
        <div className="hint">
          w tym {photos(redone)} zrobione przy innych ustawieniach — zrobią się od nowa
        </div>
      )}
      {kept > 0 && (
        <div className="hint">
          {photos(kept)} zaakceptowane przy innych ustawieniach — zostają; pojedyncze zmienisz przez ↻
        </div>
      )}
      {Object.entries(plan?.left_out ?? {}).map(([why, n]) => (
        <div className="hint" key={why}>
          {LEFT_OUT[why]?.(n)}
        </div>
      ))}
      <ErrorBox error={error} />
      {asking && (
        <Confirm
          title={LABEL[stage].again}
          text={
            <>
              Powstaną nowe {STAGE_NAME[stage]}: {estimate(ready)}.{" "}
              {stage !== "fill" &&
                `Późniejsze kroki tych zdjęć (${stage === "mask" ? "tło i wypełnienie" : "wypełnienie"}) trzeba będzie zrobić ponownie. `}
              Oceny tych zdjęć zostaną wyzerowane.
            </>
          }
          yes="Zrób od nowa"
          onYes={() => start({ only_missing: false })}
          onNo={() => setAsking(false)}
        />
      )}
    </div>
  );
}
