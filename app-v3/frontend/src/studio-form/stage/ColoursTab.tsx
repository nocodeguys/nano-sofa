/* Warianty: the base photo in 2–8 colours that look like one photo session. */
import { useState } from "react";
import { BEDDING_PRESETS, LENSES, SHOT_TYPES, TIMES_OF_DAY } from "@/lib/options";
import { ErrorBox, Ic } from "@/ui/bits";
import { Lightbox } from "@/ui/Lightbox";
import { regionsFor } from "../camera";
import { isHex, normalizeHex } from "../catalogue";
import { useStudio } from "../context";
import { HexInput } from "../form/fields";
import { priceTag } from "../pricing";
import { MAX_COLOURS } from "../useOrders";
import { useOpenBatch } from "../useSession";
import { BatchBar } from "./BatchBar";
import { ColourGrid, ColourSquare } from "./ColourGrid";
import { enlarged, pictureOf } from "./results";
import { Tile } from "./Tile";
import type { ColourPicks } from "./usePicks";

export function ColoursTab({ picks }: { picks: ColourPicks }) {
  const { catalogue, orders, prices, session, choices } = useStudio();
  const [hex, setHex] = useState("");
  const { colours, fabrics } = picks;
  const place = (list: string[], id: string) => (list[0] === id ? "anchor" : String(list.indexOf(id) + 1));
  const own = colours.filter(isHex);
  const full = colours.length >= MAX_COLOURS;
  const ownHex = normalizeHex(hex);
  const canAdd = !!ownHex && !colours.includes(ownHex) && !full;
  const addHex = () => {
    if (!canAdd) return;
    picks.toggleColour(ownHex);
    setHex("");
  };
  const lastFabric = catalogue.fabrics.find((f) => f.id === fabrics.at(-1))?.name;
  const cost = colours.length > 1 ? priceTag(prices.colours(colours.length)) : undefined;
  return (
    <div className="sf-panel" data-testid="colours">
      <Locked shared={fabrics.length === 0} count={fabrics.length} />
      <div>
        <h3>Wybierz kolory (pierwszy = anchor, reszta dziedziczy scenę)</h3>
        <ColourGrid
          catalogue={catalogue}
          selected={colours}
          badge={(id) => place(colours, id)}
          full={full}
          onPick={(c) => picks.toggleColour(c.id)}
        >
          {own.length > 0 && <div className="sf-squares-label">Własne kolory HEX</div>}
          {own.map((id) => (
            <ColourSquare
              key={id}
              name={id}
              hex={id}
              title={`${id} — kliknij, aby usunąć`}
              selected
              badge={place(colours, id)}
              onPick={() => picks.toggleColour(id)}
            />
          ))}
        </ColourGrid>
        <HexInput value={hex} start="#B7A689" onChange={setHex} onEnter={addHex}>
          <button type="button" className="chip" disabled={!canAdd} onClick={addHex}>
            + Dodaj HEX
          </button>
          <span className="sf-note mono">
            dowolny kolor spoza listy; trafia do zestawu jak kolor z siatki (maks. {MAX_COLOURS} kolorów)
          </span>
        </HexInput>
      </div>
      <div>
        <h3>
          Materiały (opcjonalne — paruj pozycyjnie z kolorami){" "}
          {fabrics.length === 0 && (
            <span className="sf-note mono">→ wszystkie warianty: {choices.fabric?.name}</span>
          )}
        </h3>
        <div className="chip-row">
          {catalogue.fabrics.map((f) => {
            const on = fabrics.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                className={`sf-fabric${on ? " on" : ""}`}
                onClick={() => picks.toggleFabric(f.id)}
              >
                {on && <span className="sf-count">{place(fabrics, f.id)}</span>}
                {f.name}
              </button>
            );
          })}
        </div>
        {fabrics.length > 0 && fabrics.length < colours.length && (
          <div className="sf-note mono">
            {colours.length - fabrics.length} warianty bez własnego materiału użyją:{" "}
            <strong>{lastFabric}</strong>
          </div>
        )}
      </div>
      <div className="sf-submit">
        <button
          type="button"
          className="foot-gen"
          disabled={orders.sending || colours.length < 2}
          onClick={() => orders.colours(picks.finishes)}
        >
          <span className="ico">{Ic.sparkle}</span>
          <span>{orders.sending ? "Wysyłam…" : "Generuj zestaw"}</span>
          <span className="cost">{[`${colours.length} kol`, cost].filter(Boolean).join(" · ")}</span>
        </button>
        {colours.length > 0 && (
          <button type="button" className="sf-link" onClick={picks.clear}>
            wyczyść
          </button>
        )}
        {!choices.form.base && <span className="sf-note">Najpierw wgraj zdjęcie bazowe (sekcja 02).</span>}
      </div>
      <ErrorBox compact error={orders.errorOn("colours")} onRetry={() => orders.colours(picks.finishes)} />
      <ColourResults id={session.idFor("colours")} />
    </div>
  );
}

function ColourResults({ id }: { id: string | null }) {
  const batch = useOpenBatch(id);
  const [open, setOpen] = useState<number | null>(null);
  if (batch.error) return <ErrorBox error={batch.error} onRetry={batch.refetch} />;
  if (!batch.data) return null;
  const { data } = batch;
  const ready = data.items.filter(pictureOf);
  return (
    <section className="sf-results" aria-label="Wyniki wariantów">
      <BatchBar
        batch={data}
        busyText="Renderuję anchor (pierwszy kolor), potem warianty z jego sceną — możesz zamknąć kartę"
      />
      <div className="sf-tiles">
        {data.items.map((item, i) => (
          <Tile
            key={item.id}
            batch={data}
            item={item}
            badge={i === 0 ? "anchor" : undefined}
            onOpen={() => setOpen(ready.indexOf(item))}
          />
        ))}
      </div>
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

/** What all colours of the set have in common. */
function Locked({ shared, count }: { shared: boolean; count: number }) {
  const { form, fabric, size, background, model } = useStudio().choices;
  const short = (list: { id: string; name: string }[], id: string) =>
    list.find((x) => x.id === id)?.name.split(" — ")[0];
  const parts = [
    `${size.name} (${size.dim})`,
    background.name,
    SHOT_TYPES.find((s) => s.id === form.shot)?.name,
    regionsFor(form.shot, form.kind)?.find((r) => r.id === form.detailRegion)?.name,
    short(LENSES, form.lens),
    short(TIMES_OF_DAY, background.locked ? "noon_neutral" : form.tod),
    form.kind === "bed" && BEDDING_PRESETS.find((b) => b.id === form.bedding)?.name,
    model.short,
  ];
  return (
    <p className="sf-note mono">
      Zablokowane: <strong>{shared ? fabric?.name : `${count}×materiał`}</strong> ·{" "}
      {parts.filter(Boolean).join(" · ")}
    </p>
  );
}
