import { asId, freshId } from "./Collections";
import { changeAt, withoutAt } from "./entries";
import { HexField, SectionIntro, TextField } from "./fields";
import type { Colour, Payload } from "./types";
import type { Draft } from "./useDraft";

export function Colours({ draft, payload }: { draft: Draft; payload: Payload }) {
  const add = () =>
    draft.list("colors", (old) => [
      ...old,
      {
        id: freshId(
          "kolor",
          old.map((c) => c.id),
        ),
        name_pl: "nowy kolor",
        hex: "#C8C3BA",
        fabric: true,
        covers: "",
        prompt_en: "neutral upholstery colour (hex #C8C3BA)",
      },
    ]);
  return (
    <section className="admin-list" aria-label="Kolory grupowe">
      <SectionIntro
        title="Kolory grupowe"
        path="colors"
        action={
          <button type="button" className="admin-button secondary" onClick={add}>
            + Dodaj kolor
          </button>
        }
      >
        Uniwersalne grupy kolorów dla tkanin bez własnych kodów. HEX kotwiczy odcień, a angielski opis
        doprecyzowuje podton.
      </SectionIntro>
      <div className="color-list">
        {payload.catalog.colors.map((colour, index) => (
          <ColourCard
            key={index}
            colour={colour}
            path={`colors/${index}`}
            onChange={(change) => draft.list("colors", (old) => changeAt(old, index, change))}
            onRemove={() => draft.list("colors", (old) => withoutAt(old, index))}
          />
        ))}
      </div>
    </section>
  );
}

function ColourCard(props: {
  colour: Colour;
  path: string;
  onChange: (change: Partial<Colour>) => void;
  onRemove: () => void;
}) {
  const { colour, path, onChange } = props;
  const fixed = colour.id === "greige"; // the engine falls back to it
  return (
    <article className="color-card" aria-label={`Kolor ${colour.name_pl}`}>
      <div className="color-card-head">
        <span className="color-chip" style={{ background: colour.hex }} />
        <div>
          <strong>{colour.name_pl || "Nowy kolor"}</strong>
          <code>{colour.id || "bez ID"}</code>
        </div>
        {!fixed && (
          <button
            className="icon-delete"
            type="button"
            aria-label={`Usuń kolor ${colour.name_pl}`}
            onClick={props.onRemove}
          >
            ×
          </button>
        )}
      </div>
      <div className="admin-grid">
        <TextField
          label="ID"
          hint="Małe litery, bez spacji."
          path={`${path}/id`}
          value={colour.id}
          disabled={fixed}
          onChange={(id) => onChange({ id: asId(id) })}
        />
        <TextField
          label="Nazwa po polsku"
          path={`${path}/name_pl`}
          value={colour.name_pl}
          onChange={(name_pl) => onChange({ name_pl })}
        />
        <HexField label="HEX" path={`${path}/hex`} value={colour.hex} onChange={(hex) => onChange({ hex })} />
        <TextField
          label="Numery / kolekcje próbek"
          path={`${path}/covers`}
          value={colour.covers}
          onChange={(covers) => onChange({ covers })}
        />
        <TextField
          wide
          rows={3}
          label="Opis koloru dla modelu (EN)"
          hint="Najlepiej: nazwa, podton oraz wartość HEX."
          path={`${path}/prompt_en`}
          value={colour.prompt_en}
          onChange={(prompt_en) => onChange({ prompt_en })}
        />
      </div>
    </article>
  );
}
