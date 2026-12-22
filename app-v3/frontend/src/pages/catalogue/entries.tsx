/* Lists of entries: changing one, and the window that adds a new one. */
import { type FormEvent, type ReactNode, useState } from "react";
import { fileSlug } from "@/lib/format";
import { Dialog } from "@/ui/Dialog";
import { Field } from "./fields";

export const changeAt = <T,>(list: T[], index: number, change: Partial<T>): T[] =>
  list.map((entry, i) => (i === index ? { ...entry, ...change } : entry));

export const withoutAt = <T,>(list: T[], index: number): T[] => list.filter((_, i) => i !== index);

/** The entry a problem is in ("materials/3/hex" → the id of number 3), to open its card. */
export function focused(focus: string, area: string, list: { id: string }[]): string | null {
  const [where, index] = focus.split("/");
  return where === area ? (list[Number(index)]?.id ?? null) : null;
}

const VALID_ID = /^[a-z][a-z0-9_-]{1,47}$/;

/**
 * Asks for the name and the ID. The ID cannot be changed later, because pictures
 * and old renders are found by it.
 */
export function AddEntry(props: {
  title: string;
  example: string;
  taken: string[];
  onAdd: (id: string, name: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [name, setName] = useState("");
  const [ownId, setOwnId] = useState<string | null>(null);
  const id = ownId ?? fileSlug(name);
  const problem = !id
    ? ""
    : props.taken.includes(id)
      ? `ID „${id}” jest już zajęte.`
      : id === "custom" || !VALID_ID.test(id)
        ? "ID: małe litery bez polskich znaków, cyfry i -, od 2 znaków, zaczyna się literą."
        : "";
  const ready = !!name.trim() && !!id && !problem;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) props.onAdd(id, name.trim());
  };
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form onSubmit={submit} className="admin-grid">
        <Field wide label="Nazwa" path="">
          {(field) => (
            <input
              id={field}
              autoFocus
              value={name}
              placeholder={props.example}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field
          wide
          label="ID"
          path=""
          hint="Po dodaniu nie da się go zmienić: według ID aplikacja znajduje zdjęcia i stare rendery."
        >
          {(field) => (
            <input
              id={field}
              className="mono"
              value={id}
              onChange={(e) => setOwnId(e.target.value.trim().toLowerCase())}
            />
          )}
        </Field>
        {problem && <small className="field-problem error wide">{problem}</small>}
        {props.children}
        <div className="dialog-actions wide">
          <button type="button" className="ghost-btn" onClick={props.onClose}>
            Anuluj
          </button>
          <button type="submit" className="primary-btn" disabled={!ready}>
            Dodaj
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The button of a list and its window. */
export function useAdding() {
  const [open, setOpen] = useState(false);
  return { open, start: () => setOpen(true), stop: () => setOpen(false) };
}
