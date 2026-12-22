import { useMemo, useState } from "react";
import type { Colour } from "@/api/types";
import type { Change } from "@/lib/useBatchForm";
import { Check } from "./Check";
import type { RetuszForm } from "./form";

const SHOWN = 60;

/** Step 2 of a recolour: a catalogue colour, an own HEX, or the colour that is there. */
export function ColourFields(props: { form: RetuszForm; change: Change<RetuszForm>; colours: Colour[] }) {
  const { form, change, colours } = props;
  const [search, setSearch] = useState("");
  const found = useMemo(() => {
    const text = search.trim().toLowerCase();
    if (!text) return colours;
    return colours.filter((c) => `${c.name_pl} ${c.fabric_code} ${c.hex}`.toLowerCase().includes(text));
  }, [colours, search]);
  const chosen = colours.find((c) => c.id === form.colourId);
  const list = found.slice(0, SHOWN);
  if (chosen && !list.includes(chosen)) list.unshift(chosen);

  return (
    <>
      <div className="field-lbl">2 · kolor</div>
      <Check checked={form.keepColour} onChange={(keepColour) => change({ keepColour })}>
        zachowaj obecny kolor (zmień tylko strukturę tkaniny)
      </Check>
      {!form.keepColour && (
        <>
          <input
            className="input retusz-search"
            aria-label="Szukaj koloru"
            placeholder="szukaj: nazwa, kod tkaniny, HEX"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="chip-row retusz-colours">
            {list.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chip${c.id === form.colourId ? " on" : ""}`}
                aria-pressed={c.id === form.colourId}
                title={`${c.name_pl} · ${c.hex}`}
                onClick={() => change({ colourId: c.id === form.colourId ? "" : c.id, hex: "" })}
              >
                <span className="retusz-swatch" style={{ background: c.hex }} />
                {c.fabric_code || c.name_pl}
              </button>
            ))}
          </div>
          {found.length > SHOWN && (
            <div className="hint">
              pokazuję {SHOWN} z {found.length} — wpisz nazwę albo kod, żeby zawęzić
            </div>
          )}
          {found.length === 0 && <div className="hint">nie ma takiego koloru w katalogu</div>}
          <label className="field-lbl" htmlFor="retusz-hex">
            albo własny HEX
          </label>
          <input
            id="retusz-hex"
            className="input mono"
            placeholder="#B8A48C"
            value={form.hex}
            maxLength={7}
            onChange={(e) =>
              change(e.target.value ? { hex: e.target.value, colourId: "" } : { hex: e.target.value })
            }
          />
        </>
      )}
    </>
  );
}
