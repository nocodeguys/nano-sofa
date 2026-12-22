/* Podgląd: the drawing, or one picture large with the way to it: waiting, working, failed. */
import { useState } from "react";
import { useBatchActions } from "@/api/hooks";
import type { Batch, Item, Step } from "@/api/types";
import { currentStep, downloadUrl, isOpen, thumb } from "@/lib/batch";
import { SIZES_BED, SIZES_SOFA } from "@/lib/options";
import { ErrorBox, Ic, Spinner } from "@/ui/bits";
import { Lightbox } from "@/ui/Lightbox";
import { PausedNote } from "@/ui/PausedNote";
import { useToast } from "@/ui/Toast";
import { useStudio } from "../context";
import { DownloadIcon } from "../icons";
import { downloadName, extension, readNote } from "../names";
import { priceTag } from "../pricing";
import { useOpenBatch } from "../useSession";
import { Mockup } from "./Mockup";
import { Rendering } from "./Rendering";
import { enlarged, finishedOf, pictureOf, statusOf, useZip } from "./results";

export function PreviewTab() {
  const { session } = useStudio();
  const query = useOpenBatch(session.idFor("preview"));
  const [large, setLarge] = useState<number | null>(null);
  const batch = query.data;
  const item =
    batch?.items.find((i) => i.id === session.itemId) ?? batch?.items.find(pictureOf) ?? batch?.items[0];
  const picture = item ? pictureOf(item) : "";
  const ready = batch?.items.filter(pictureOf) ?? [];
  return (
    <>
      {picture && item ? (
        <button
          type="button"
          className={`sf-picture${(batch?.items.length ?? 0) > 1 ? " with-strip" : ""}`}
          aria-label="Powiększ"
          onClick={() => setLarge(ready.indexOf(item))}
        >
          <img src={thumb(picture, 960)} alt="Gotowy render" data-testid="result" />
        </button>
      ) : (
        <Mockup />
      )}
      <Summary item={item} />
      <Rail shown={item?.id} />
      {batch && item && <State batch={batch} item={item} hasPicture={!!picture} />}
      {batch && batch.items.length > 1 && <Strip batch={batch} shown={item?.id} />}
      <Actions batch={batch} item={item} picture={picture} />
      {large !== null && (
        <Lightbox
          pictures={ready.map(enlarged)}
          index={large}
          onIndex={setLarge}
          onClose={() => setLarge(null)}
        />
      )}
    </>
  );
}

/** Of the picture on the screen, or of what the form would make. */
function Summary({ item }: { item?: Item }) {
  const { catalogue, choices } = useStudio();
  const { colour, fabric, size, background } = choices;
  const note = item && readNote(item);
  const step = item && currentStep(item);
  const itsSize = [...SIZES_BED, ...SIZES_SOFA].find((s) => s.id === step?.fields.size);
  const format = note ? itsSize : size;
  const scene = note ? catalogue.backgrounds.find((b) => b.id === note.background) : background;
  const lines = [
    ["kolor", note ? note.colourName : (colour?.name_pl ?? "własny odcień")],
    ["tkanina", note ? note.materialName : fabric?.name],
    ["format", format && `${format.name} · ${format.dim}`],
    ["scena", note && !scene ? "ze zdjęcia" : scene?.name],
  ];
  return (
    <div className="stage-summary-top">
      {lines.map(([name, value]) => (
        <div className="line" key={name}>
          <span className="k">{name}</span>
          <span className="v serif" title={value}>
            {value || "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The person's recent pictures: the "session" of the old page, but kept on the server. */
function Rail({ shown }: { shown?: string }) {
  const { pictures, session } = useStudio();
  if (!pictures.length) return null;
  return (
    <nav className="variant-rail sf-rail" aria-label="Twoje ostatnie rendery">
      {pictures.map((p) => {
        const tag = String(readNote(p).tag ?? "");
        return (
          <button
            type="button"
            key={p.step_id}
            className={`v-thumb${p.item_id === shown ? " active" : ""}`}
            aria-label={`Pokaż render ${[tag, readNote(p).colourName].filter(Boolean).join(" ")}`}
            aria-current={p.item_id === shown}
            onClick={() => session.show(p.batch_id, p.item_id)}
          >
            <img src={thumb(p.image_url, 240)} alt="" loading="lazy" />
            {tag && <span className="tag">{tag}</span>}
          </button>
        );
      })}
    </nav>
  );
}

function State(props: { batch: Batch; item: Item; hasPicture: boolean }) {
  const { batch, item } = props;
  const actions = useBatchActions(batch.id);
  const toast = useToast();
  const step = currentStep(item);
  const status = statusOf(batch, item);
  if (batch.status === "paused" && (!step || isOpen(step)))
    return (
      <div className="sf-center">
        <PausedNote batch={batch} onResume={actions.resume} />
      </div>
    );
  if (step && isOpen(step)) return <Rendering batch={batch} step={step as Step} />;
  if (status === "failed")
    return (
      <div className="sf-center">
        <ErrorBox
          error={step}
          onRetry={() => actions.retry([item.id]).catch((e: Error) => toast(e.message, "error"))}
        />
      </div>
    );
  if (status === "cancelled" && !props.hasPicture)
    return (
      <div className="sf-center">
        <p className="sf-cancelled">Anulowane. „Generuj wariant” zamówi render od nowa.</p>
      </div>
    );
  return null;
}

/** The other pictures of the same order. */
function Strip({ batch, shown }: { batch: Batch; shown?: string }) {
  const { session } = useStudio();
  return (
    <nav className="sf-strip" aria-label="Zdjęcia tego zamówienia">
      {batch.items.map((item) => {
        const picture = pictureOf(item);
        const status = statusOf(batch, item);
        const note = readNote(item);
        const name = note.frame ?? note.colourName ?? item.name;
        return (
          <button
            type="button"
            key={item.id}
            className={item.id === shown ? "active" : ""}
            data-status={status}
            aria-current={item.id === shown}
            onClick={() => session.show(batch.id, item.id, true)}
          >
            {picture ? <img src={thumb(picture, 240)} alt="" /> : <span className="sf-strip-empty" />}
            <span className="tag">{status === "failed" ? `${name} · błąd` : name}</span>
          </button>
        );
      })}
    </nav>
  );
}

function Actions({ batch, item, picture }: { batch?: Batch; item?: Item; picture: string }) {
  const { orders, prices } = useStudio();
  const zip = useZip();
  const finished = batch ? finishedOf(batch) : [];
  const cost = priceTag(prices.photo);
  return (
    <div className="stage-actions sf-actions">
      {item && picture && (
        <a
          className="sf-pill"
          href={downloadUrl(picture, downloadName(readNote(item), picture))}
          title={`Pobierz ${extension(picture).toUpperCase()}`}
        >
          <DownloadIcon /> Pobierz {extension(picture).toUpperCase()}
        </a>
      )}
      {finished.length > 1 && (
        <button
          type="button"
          className="sf-pill sf-zip"
          disabled={zip.busy}
          title="Wszystkie kadry tego zestawu w jednym pliku ZIP"
          onClick={() => zip.download(finished)}
        >
          <DownloadIcon /> {zip.busy ? "Pakuję…" : `Pobierz zestaw · ${finished.length} (ZIP)`}
        </button>
      )}
      <button type="button" className="gen-fab" disabled={orders.sending} onClick={orders.photo}>
        <span className="ico">{Ic.sparkle}</span>
        <span>{orders.sending ? "Wysyłam…" : "Generuj wariant"}</span>
        {cost && <span className="cost">{cost}</span>}
        <span className="kbd">⌘ ↵</span>
      </button>
    </div>
  );
}

export const PreviewLoading = () => (
  <div className="sf-center">
    <Spinner />
  </div>
);
