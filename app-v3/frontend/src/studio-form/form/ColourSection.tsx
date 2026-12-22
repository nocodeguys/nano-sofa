import type { Colour } from "@/api/types";
import { Section } from "@/ui/bits";
import { useStudio } from "../context";
import { HexInput } from "./fields";

function Swatch(props: { colour: Colour; selected: boolean; onPick: () => void }) {
  const { colour } = props;
  const exact = !colour.collection || colour.hex_verified;
  const title = colour.collection
    ? exact
      ? colour.name_pl
      : `${colour.name_pl} — HEX przybliżony (z grupy TreeTale); wpisz dokładny w Katalogu`
    : colour.covers
      ? `${colour.name_pl} — obejmuje tkaniny: ${colour.covers}`
      : colour.name_pl;
  return (
    <button
      type="button"
      className={`sw${props.selected ? " sel" : ""}`}
      aria-pressed={props.selected}
      title={title}
      onClick={props.onPick}
    >
      <span className="sw-fill" style={{ background: colour.hex }}>
        {!exact && <span className="sf-approx">≈</span>}
      </span>
      <span className="sw-name">{colour.name_pl}</span>
      <span className="sw-hex">{colour.hex}</span>
    </button>
  );
}

export function ColourSection() {
  const { catalogue, choices, set } = useStudio();
  const { form, colour } = choices;
  const own = form.color === "custom";
  const pick = (c: Colour) => set({ color: c.id, ...(c.material ? { mat: c.material } : {}) });
  return (
    <Section
      id="section-03"
      num="03"
      title="Kolor tapicerki"
      summary={own ? `własny${form.colorCustomHex ? ` · ${form.colorCustomHex}` : " opis"}` : colour?.name_pl}
      help="Wybierz preset albo zdefiniuj własny kolor — opisem słownym, dokładnym HEX-em lub oboma naraz. Modele rozpoznają nazwy z naszej palety najwierniej."
    >
      <div className="swatches">
        {catalogue.groups.map((c) => (
          <Swatch key={c.id} colour={c} selected={form.color === c.id} onPick={() => pick(c)} />
        ))}
        <button
          type="button"
          className={`sw custom${own ? " sel" : ""}`}
          aria-pressed={own}
          onClick={() => set({ color: "custom" })}
        >
          <span className="sw-fill" style={{ background: form.colorCustomHex || undefined }}>
            {form.colorCustomHex ? "" : "+"}
          </span>
          <span className="sw-name">własny</span>
          <span className="sw-hex">{form.colorCustomHex || "opis / HEX"}</span>
        </button>
      </div>
      {catalogue.collections.map((c) => (
        <div key={c.id} className="sf-gap">
          <div className="sf-collection">
            <strong>{c.name}</strong>
            {c.fabric && <span>kolekcja · {c.fabric.name} (wybór ustawia materiał)</span>}
          </div>
          <div className="swatches">
            {c.colours.map((x) => (
              <Swatch key={x.id} colour={x} selected={form.color === x.id} onPick={() => pick(x)} />
            ))}
          </div>
        </div>
      ))}
      {own && (
        <div className="sf-gap">
          <textarea
            className="input"
            aria-label="Opis własnego koloru"
            placeholder="np. ciepła szałwia z szarym podtonem, lekko stonowana"
            value={form.colorCustom}
            onChange={(e) => set({ colorCustom: e.target.value })}
          />
          <HexInput
            value={form.colorCustomHex}
            start="#EFEFEE"
            placeholder="#RRGGBB (opcja)"
            onChange={(colorCustomHex) => set({ colorCustomHex })}
          >
            {form.colorCustomHex && (
              <button type="button" className="chip" onClick={() => set({ colorCustomHex: "" })}>
                wyczyść HEX
              </button>
            )}
          </HexInput>
        </div>
      )}
    </Section>
  );
}
