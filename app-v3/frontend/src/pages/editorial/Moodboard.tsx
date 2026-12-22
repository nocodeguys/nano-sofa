import { useRef } from "react";
import type { Upload } from "@/api/types";
import { thumb } from "@/lib/batch";
import { photosOnly } from "@/lib/files";
import { plural } from "@/lib/format";
import { useHoldOrders } from "@/lib/uploading";
import { useUploads } from "@/lib/useUploads";
import { PHOTO_TYPES } from "@/ui/PhotoPicker";

/** Loose inspiration photos, up to as many as the model takes. */
export function Moodboard(props: {
  photos: Upload[];
  limit: number;
  onAdd: (photo: Upload) => void;
  onRemove: (id: string) => void;
}) {
  const { photos, limit } = props;
  const input = useRef<HTMLInputElement>(null);
  const uploads = useUploads((photo) => props.onAdd(photo));
  useHoldOrders(uploads.busy);
  const failed = uploads.list.find((s) => s.error);
  const sending = uploads.list.filter((s) => !s.error).length;
  const free = limit - photos.length - sending;
  return (
    <>
      <div className="field-lbl">moodboard (opcjonalnie, do {limit})</div>
      <div className="ed-refs">
        {photos.map((photo) => (
          <div key={photo.id} className="slot">
            <img src={thumb(photo.url, 240)} alt={photo.name} onError={() => props.onRemove(photo.id)} />
            <button
              type="button"
              className="x"
              aria-label={`Usuń ${photo.name}`}
              onClick={() => props.onRemove(photo.id)}
            >
              ×
            </button>
          </div>
        ))}
        {sending > 0 && (
          <output className="slot" aria-label={`Wysyłam ${plural(sending, "zdjęcie", "zdjęcia", "zdjęć")}`}>
            <span className="spin" />
          </output>
        )}
        {free > 0 && (
          <button
            type="button"
            className="slot"
            aria-label="Dodaj zdjęcie do moodboardu"
            onClick={() => input.current?.click()}
          >
            ＋
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        multiple
        hidden
        aria-label="Moodboard"
        onChange={(e) => {
          uploads.add(photosOnly([...(e.target.files ?? [])]).slice(0, free));
          e.target.value = "";
        }}
      />
      {failed && (
        <div className="hint warn" role="alert">
          {failed.file.name}: {failed.error}{" "}
          <button type="button" className="meli-own" onClick={uploads.retry}>
            Ponów
          </button>
        </div>
      )}
      <div className="hint">luźna inspiracja stylu / nastroju — model ich nie kopiuje</div>
    </>
  );
}
