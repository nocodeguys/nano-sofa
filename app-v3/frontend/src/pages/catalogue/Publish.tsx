/* The last look before everybody renders with the new catalogue. */
import { useState } from "react";
import { plural } from "@/lib/format";
import { ErrorBox } from "@/ui/bits";
import { Dialog } from "@/ui/Dialog";
import { Changes } from "./Changes";
import type { CatalogueState, Problem, Undo } from "./types";
import type { Draft } from "./useDraft";

export function Publish(props: {
  draft: Draft;
  state: CatalogueState;
  onClose: () => void;
  onShow: (problem: Problem) => void;
  onPublished: (undo: Undo) => void;
}) {
  const { draft, state } = props;
  const changes = state.changes ?? [];
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const errors = state.problems.filter((p) => p.level === "error");
  const advice = state.problems.filter((p) => p.level === "warning");
  const publish = async () => {
    setBusy(true);
    setError(null);
    const previous = state.published_id;
    try {
      const answer = await draft.publish(note);
      props.onPublished({ to: previous, from: answer.published_id });
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog wide title="Opublikować zmiany?" onClose={props.onClose}>
      <p>
        {plural(changes.length, "zmiana", "zmiany", "zmian")} względem obecnej wersji. Po publikacji używa ich
        każdy następny render. Zlecenia, które już czekają, zostają przy starych opisach.
      </p>
      {errors.length > 0 && (
        <ProblemList
          title="Najpierw popraw:"
          tone="error"
          problems={errors}
          onShow={(problem) => {
            props.onClose();
            props.onShow(problem);
          }}
        />
      )}
      {advice.length > 0 && (
        <ProblemList
          title="Warto sprawdzić (nie blokuje publikacji):"
          tone="warning"
          problems={advice}
          onShow={(problem) => {
            props.onClose();
            props.onShow(problem);
          }}
        />
      )}
      <Changes changes={changes} />
      <label className="admin-field">
        <span>Notatka do historii</span>
        <input
          value={note}
          maxLength={500}
          placeholder="np. nowa tkanina Valetta, poprawiony sztruks"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <ErrorBox error={error} />
      <div className="dialog-actions">
        <button type="button" className="ghost-btn" onClick={props.onClose}>
          Wróć do edycji
        </button>
        <button
          type="button"
          className="primary-btn"
          disabled={busy || errors.length > 0 || changes.length === 0}
          onClick={publish}
        >
          {busy ? "Publikuję…" : "Opublikuj"}
        </button>
      </div>
    </Dialog>
  );
}

function ProblemList(props: {
  title: string;
  tone: "error" | "warning";
  problems: Problem[];
  onShow: (problem: Problem) => void;
}) {
  return (
    <div className={`problem-list ${props.tone}`} role={props.tone === "error" ? "alert" : undefined}>
      <strong>{props.title}</strong>
      <ul>
        {props.problems.map((problem) => (
          <li key={problem.path + problem.message}>
            <button type="button" onClick={() => props.onShow(problem)}>
              {problem.where}
            </button>{" "}
            — {problem.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
