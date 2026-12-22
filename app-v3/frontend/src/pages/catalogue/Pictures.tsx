/* One picture of a catalogue entry: preview, add or replace, remove. */
import { useRef, useState } from "react";
import { isPhoto, PHOTO_TYPES } from "@/ui/PhotoPicker";
import { useToast } from "@/ui/Toast";
import type { Area } from "./types";
import type { Draft } from "./useDraft";

const FOLDERS = { materials: "material-references", scenes: "scene-references", meli: "meli-references" };

/** The address of "boucle-left" in a folder, whatever its extension is. */
export function pictureUrl(
  files: Record<string, string>,
  folder: keyof typeof FOLDERS,
  stem: string,
): string | null {
  const start = `${FOLDERS[folder]}/${stem}.`;
  const name = Object.keys(files).find((n) => n.startsWith(start) && !n.slice(start.length).includes("."));
  return (name && files[name]) || null;
}

/** Backdrops and scenes name their picture themselves. */
export function namedPicture(files: Record<string, string>, name: string | null | undefined): string | null {
  return (name && files[`${FOLDERS.scenes}/${name}`]) || null;
}

export function usePictureActions(draft: Draft, area: Area, id: string) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    add: (role: string, file: File) =>
      isPhoto(file)
        ? run(() => draft.addPicture(area, id, role, file))
        : toast("Obsługiwane formaty zdjęć: JPG, PNG i WEBP.", "error"),
    remove: (role: string) => run(() => draft.removePicture(area, id, role)),
  };
}

export function PictureInput(props: { label: string; busy: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="admin-button secondary"
        disabled={props.busy}
        onClick={() => input.current?.click()}
      >
        {props.busy ? "Zapisuję zdjęcie…" : props.label}
      </button>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        aria-label={props.label}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) props.onFile(file);
        }}
      />
    </>
  );
}

export function PicturePanel(props: {
  draft: Draft;
  area: Area;
  id: string;
  slot: string;
  url: string | null;
  title: string;
  description: string;
  alt: string;
}) {
  const { busy, add, remove } = usePictureActions(props.draft, props.area, props.id);
  return (
    <section className="reference-panel" aria-label={props.title}>
      <div className="reference-preview">
        {props.url ? (
          <a href={props.url} target="_blank" rel="noreferrer" title="Otwórz w pełnym rozmiarze">
            <img src={props.url} alt={props.alt} loading="lazy" />
          </a>
        ) : (
          <span>
            brak
            <br />
            zdjęcia
          </span>
        )}
      </div>
      <div className="reference-actions">
        <strong>{props.title}</strong>
        <p>{props.description}</p>
        <PictureInput
          label={props.url ? "Zamień zdjęcie" : "Dodaj zdjęcie"}
          busy={busy}
          onFile={(file) => add(props.slot, file)}
        />
        {props.url && (
          <button
            type="button"
            className="admin-text-button danger"
            disabled={busy}
            onClick={() => remove(props.slot)}
          >
            Usuń zdjęcie
          </button>
        )}
      </div>
    </section>
  );
}
