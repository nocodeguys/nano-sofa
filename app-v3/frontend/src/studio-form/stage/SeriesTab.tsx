/* Seria: many photos × many finishes. Each photo keeps its angle, background and size. */
import { useState } from "react";
import type { Batch, Item } from "@/api/types";
import { thumb } from "@/lib/batch";
import { ErrorBox, Ic } from "@/ui/bits";
import { Lightbox } from "@/ui/Lightbox";
import { useStudio } from "../context";
import { readNote } from "../names";
import { priceTag } from "../pricing";
import { MAX_SERIES } from "../useOrders";
import { useOpenBatch } from "../useSession";
import { BatchBar } from "./BatchBar";
import { enlarged, originalOf, pictureOf } from "./results";
import { SeriesPairs } from "./SeriesPairs";
import { SeriesSources } from "./SeriesSources";
import { Tile } from "./Tile";
import type { SeriesPicks } from "./usePicks";

export function SeriesTab({ picks }: { picks: SeriesPicks }) {
  const { orders, prices, session } = useStudio();
  const photos = picks.sources.length;
  const pairs = picks.pairs.length;
  const count = photos * pairs;
  const cost = priceTag(prices.series(count));
  const order = () => orders.series(picks.sources, picks.pairs);
  return (
    <div className="sf-panel" data-testid="series">
      <p className="sf-note mono">
        Warianty dla wielu zdjęć: wgraj / wybierz zdjęcia → dodaj pary kolor+materiał → ten sam kąt, tło i
        wymiary każdego zdjęcia (proporcje / rozdz. z ustawień technicznych nie dotyczą Serii)
      </p>
      <SeriesSources picks={picks} />
      <SeriesPairs picks={picks} />
      <div className="sf-submit">
        <button
          type="button"
          className="foot-gen"
          disabled={orders.sending || picks.uploads.busy || count === 0 || count > MAX_SERIES}
          onClick={order}
        >
          <span className="ico">{Ic.sparkle}</span>
          <span>{orders.sending ? "Wysyłam…" : "Generuj warianty"}</span>
          <span className="cost">{[`${photos}×${pairs} = ${count}`, cost].filter(Boolean).join(" · ")}</span>
        </button>
        {count > MAX_SERIES && (
          <span className="sf-warn">
            Za dużo renderów (limit {MAX_SERIES}). Zmniejsz liczbę zdjęć lub par.
          </span>
        )}
      </div>
      <ErrorBox compact error={orders.errorOn("series")} onRetry={order} />
      <SeriesResults id={session.idFor("series")} />
    </div>
  );
}

function bySource(batch: Batch): Item[][] {
  const groups = new Map<number, Item[]>();
  for (const item of batch.items) {
    const source = readNote(item).source ?? 0;
    groups.set(source, [...(groups.get(source) ?? []), item]);
  }
  return [...groups.values()];
}

function SeriesResults({ id }: { id: string | null }) {
  const batch = useOpenBatch(id);
  const [open, setOpen] = useState<number | null>(null);
  if (batch.error) return <ErrorBox error={batch.error} onRetry={batch.refetch} />;
  if (!batch.data) return null;
  const { data } = batch;
  const ready = data.items.filter(pictureOf);
  return (
    <section className="sf-results" aria-label="Wyniki serii">
      <BatchBar
        batch={data}
        busyText="Generuję warianty — efekty pojawiają się na bieżąco, możesz zamknąć kartę"
      />
      {bySource(data).map((items) => {
        const first = items[0] as Item;
        const original = originalOf(first);
        return (
          <div key={first.id} className="sf-group">
            <div className="sf-group-head">
              {original && <img src={thumb(original, 240)} alt="" />}
              <span className="mono">
                {first.upload ? "Wgrane zdjęcie" : "Render"} · {first.name}
              </span>
            </div>
            <div className="sf-tiles">
              {items.map((item) => (
                <Tile key={item.id} batch={data} item={item} onOpen={() => setOpen(ready.indexOf(item))} />
              ))}
            </div>
          </div>
        );
      })}
      {open !== null && (
        <Lightbox
          pictures={ready.map(enlarged)}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
