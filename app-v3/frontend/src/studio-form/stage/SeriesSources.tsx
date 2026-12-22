import { useRef, useState } from "react";
import { thumb } from "@/lib/batch";
import { ErrorBox, Ic, Spinner } from "@/ui/bits";
import { PHOTO_TYPES } from "@/ui/PhotoPicker";
import { useStudio } from "../context";
import { type Picture, usePictures } from "../pictures";
import { MAX_SOURCES, type SeriesPicks } from "./usePicks";

export function SeriesSources({ picks }: { picks: SeriesPicks }) {
  const input = useRef<HTMLInputElement>(null);
  const { sources, uploads } = picks;
  const full = sources.length >= MAX_SOURCES;
  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        picks.addPhotos([...e.dataTransfer.files]);
      }}
    >
      <h3>
        1 · Zdjęcia bazowe{" "}
        <span className="sf-note mono">
          ({sources.length}/{MAX_SOURCES})
        </span>{" "}
        <button type="button" className="sf-upload" disabled={full} onClick={() => input.current?.click()}>
          {Ic.upload} Wgraj
        </button>
      </h3>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        multiple
        hidden
        data-testid="series-photos"
        onChange={(e) => {
          picks.addPhotos([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {(sources.length > 0 || uploads.list.length > 0) && (
        <div className="sf-sources">
          {sources.map((s) => (
            <div key={s.id} className="sf-source" title={s.name}>
              <img src={thumb(s.url, 240)} alt={s.name} />
              <button
                type="button"
                className="sf-x"
                aria-label={`Usuń zdjęcie ${s.name}`}
                onClick={() => picks.removeSource(s.id)}
              >
                {Ic.close}
              </button>
              <span className="sf-square-name">{s.upload ? "wgrane" : "render"}</span>
            </div>
          ))}
          {uploads.list.map((s) => (
            <div key={s.id} className="sf-source" title={s.file.name}>
              <span className={s.error ? "sf-warn" : "mono"} role={s.error ? "alert" : undefined}>
                {s.error || `${Math.round(s.share * 100)}%`}
              </span>
            </div>
          ))}
        </div>
      )}
      {uploads.list.some((s) => s.error) && (
        <div className="chip-row">
          <button type="button" className="chip" onClick={uploads.retry}>
            Ponów wysyłanie
          </button>
          <button type="button" className="chip" onClick={uploads.stop}>
            Pomiń nieudane
          </button>
        </div>
      )}
      <EarlierPictures picks={picks} />
    </div>
  );
}

/** Finished renders as the start of a series: the person's own from here, or everybody's from everywhere. */
function EarlierPictures({ picks }: { picks: SeriesPicks }) {
  const { pictures } = useStudio();
  const [from, setFrom] = useState<"session" | "history">("session");
  const history = usePictures({ limit: 60 }, from === "history");
  const listed = from === "session" ? pictures : (history.data ?? []);
  return (
    <>
      <div className="chip-row sf-tabs">
        <span className="sf-note mono">albo dodaj z:</span>
        <button
          type="button"
          aria-pressed={from === "session"}
          className={`sf-mini${from === "session" ? " on" : ""}`}
          onClick={() => setFrom("session")}
        >
          Moich renderów
        </button>
        <button
          type="button"
          aria-pressed={from === "history"}
          className={`sf-mini${from === "history" ? " on" : ""}`}
          onClick={() => setFrom("history")}
        >
          Historii
        </button>
      </div>
      {from === "history" && history.isPending && <Spinner label="Ładuję historię…" />}
      {from === "history" && <ErrorBox compact error={history.error} onRetry={history.refetch} />}
      {listed.length > 0 ? (
        <div className="sf-pictures">
          {listed.map((p) => (
            <EarlierPicture key={p.step_id} picture={p} picks={picks} />
          ))}
        </div>
      ) : (
        !(from === "history" && history.isPending) && (
          <p className="sf-note">
            {from === "session" ? "Nie masz tu jeszcze renderów." : "Brak renderów w historii."}
          </p>
        )
      )}
    </>
  );
}

function EarlierPicture({ picture, picks }: { picture: Picture; picks: SeriesPicks }) {
  const added = picks.sources.some((s) => s.id === picture.source);
  return (
    <button
      type="button"
      className={`sf-square${added ? " on" : ""}`}
      disabled={added || picks.sources.length >= MAX_SOURCES}
      aria-label={`${added ? "Dodane" : "Dodaj"}: ${picture.name || "render"}`}
      onClick={() => picks.addPicture(picture)}
    >
      <img src={thumb(picture.image_url, 240)} alt="" loading="lazy" />
      <span className="sf-badge">{added ? "dodane" : "+"}</span>
    </button>
  );
}
