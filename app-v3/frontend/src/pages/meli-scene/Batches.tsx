/* Earlier batches of the whole team, own ones first. */
import { useState } from "react";
import { Link } from "react-router";
import { useBatchActions, useBatches } from "@/api/hooks";
import type { BatchSummary } from "@/api/types";
import { thumb } from "@/lib/batch";
import { dateTime, money, plural } from "@/lib/format";
import { ErrorBox, Spinner } from "@/ui/bits";
import { Confirm, Dialog } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";

const KIND = ["meli-scene"];
const FEW = 12;

export function Batches() {
  const [limit, setLimit] = useState(FEW);
  const mine = useBatches({ kind: KIND, mine: true, limit });
  const all = useBatches({ kind: KIND, limit: Math.min(100, limit * 2) });
  if (mine.error || all.error)
    return <ErrorBox error={mine.error ?? all.error} onRetry={() => all.refetch()} />;
  if (!mine.data || !all.data) return <Spinner />;
  const own = new Set(mine.data.map((b) => b.id));
  const others = all.data.filter((b) => !own.has(b.id));
  const more = mine.data.length === limit || all.data.length === Math.min(100, limit * 2);
  return (
    <div className="ms-batches">
      <List title="Twoje partie" batches={mine.data} empty="Nie masz jeszcze żadnej partii." />
      {others.length > 0 && <List title="Partie zespołu" batches={others} />}
      {more && limit < 100 && (
        <button type="button" className="ghost-btn" onClick={() => setLimit(100)}>
          Pokaż starsze
        </button>
      )}
    </div>
  );
}

function List(props: { title: string; batches: BatchSummary[]; empty?: string }) {
  return (
    <section aria-label={props.title}>
      <h2 className="field-lbl">{props.title}</h2>
      {props.batches.length === 0 && <p className="inline-note">{props.empty}</p>}
      <ul>
        {props.batches.map((batch) => (
          <Row key={batch.id} batch={batch} />
        ))}
      </ul>
    </section>
  );
}

function state(batch: BatchSummary): string {
  const count = batch.step_counts;
  const open = (count.queued ?? 0) + (count.running ?? 0);
  if (batch.status === "paused") return "wstrzymana";
  if (open) return `pracuje, zostało ${open}`;
  if (count.failed) return `${count.failed} z błędem`;
  return batch.accepted_count ? `zaakceptowane ${batch.accepted_count}` : "";
}

const nameOf = (batch: BatchSummary) => batch.title || "Partia bez nazwy";

function Row({ batch }: { batch: BatchSummary }) {
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const [asking, setAsking] = useState<"" | "rename" | "delete">("");
  const photos = plural(batch.item_count, "zdjęcie", "zdjęcia", "zdjęć");
  const act = async (action: () => Promise<unknown>) => {
    setAsking("");
    try {
      await action();
    } catch (error) {
      toast((error as Error).message, "error");
    }
  };
  return (
    <li>
      <Link to={`/meli-scene/${batch.id}`}>
        <span className="pic">
          {batch.preview_url && <img src={thumb(batch.preview_url, 240)} alt="" loading="lazy" />}
        </span>
        <span className="what">
          <strong>{nameOf(batch)}</strong>
          <span className="mono">
            {[photos, state(batch), money(batch.cost), batch.user_name, dateTime(batch.created_at)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      </Link>
      <button type="button" className="mb-btn" onClick={() => setAsking("rename")}>
        Zmień nazwę
      </button>
      <button type="button" className="mb-btn" onClick={() => setAsking("delete")}>
        Usuń
      </button>
      {asking === "rename" && (
        <Dialog title="Nazwa partii" onClose={() => setAsking("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get("title")).trim();
              act(() => actions.update({ title }));
            }}
          >
            <input
              className="input"
              name="title"
              aria-label="Nazwa"
              defaultValue={batch.title}
              maxLength={200}
            />
            <div className="dialog-actions">
              <button type="submit" className="primary-btn">
                Zapisz
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {asking === "delete" && (
        <Confirm
          title={`Usunąć partię „${nameOf(batch)}”?`}
          text={`Z serwera znikną: ${photos} oraz wszystkie maski, tła i wypełnienia tej partii, także zaakceptowane (${batch.accepted_count}). Nie da się tego cofnąć.`}
          yes="Usuń partię"
          onYes={() => act(actions.remove)}
          onNo={() => setAsking("")}
        />
      )}
    </li>
  );
}
