import { useEngine } from "@/api/hooks";
import { AddEntry, changeAt, useAdding, withoutAt } from "./entries";
import { HexField, ProblemBadge, RemoveButton, SectionIntro, SelectField, TextField } from "./fields";
import { PictureInput, pictureUrl, usePictureActions } from "./Pictures";
import type { MeliColour, Payload } from "./types";
import type { Draft } from "./useDraft";

const MAX_PICTURES = 4;

export function MeliPalette({ draft, payload }: { draft: Draft; payload: Payload }) {
  const { colors } = payload.meli;
  const config = useEngine<{ opacity_levels: { value: number; name: string }[] }>("meli/config");
  const levels = (config.data?.opacity_levels ?? []).map<[string, string]>((l) => [
    String(l.value),
    `${l.name} · ${l.value}%`,
  ]);
  const adding = useAdding();
  const add = (id: string, name_pl: string) => {
    draft.meli((old) => [...old, { id, name_pl, hex: "", prompt_en: "", group: "" }]);
    adding.stop();
  };
  return (
    <section className="admin-list" aria-label="Paleta Meli">
      <SectionIntro
        title="Paleta Meli"
        path="meli"
        action={
          <button type="button" className="admin-button secondary" onClick={adding.start}>
            + Dodaj kolor drewna
          </button>
        }
      >
        Kolory drewna łóżek Meli. Najlepiej działa zdjęcie prawdziwej próbki; do tego HEX albo krótki opis po
        angielsku.
      </SectionIntro>
      {colors.length === 0 && (
        <div className="admin-empty">
          Paleta jest pusta. Bez niej na stronie Meli kolor podaje się za każdym razem ręcznie.
        </div>
      )}
      {colors.map((colour, index) => (
        <MeliCard
          key={index}
          colour={colour}
          path={`meli/${index}`}
          draft={draft}
          levels={levels}
          onChange={(change) => draft.meli((old) => changeAt(old, index, change))}
          onRemove={() => draft.meli((old) => withoutAt(old, index))}
        />
      ))}
      {adding.open && (
        <AddEntry
          title="Nowy kolor drewna"
          example="np. Dąb miodowy"
          taken={colors.map((c) => c.id)}
          onAdd={add}
          onClose={adding.stop}
        />
      )}
    </section>
  );
}

function MeliCard(props: {
  colour: MeliColour;
  path: string;
  draft: Draft;
  levels: [string, string][];
  onChange: (change: Partial<MeliColour>) => void;
  onRemove: () => void;
}) {
  const { colour, path, draft, onChange } = props;
  const files = draft.state?.files ?? {};
  const { busy, add, remove } = usePictureActions(draft, "meli", colour.id);
  const pictures = Array.from({ length: MAX_PICTURES }, (_, i) => ({
    role: String(i + 1),
    url: pictureUrl(files, "meli", i === 0 ? colour.id : `${colour.id}-${i + 1}`),
  })).filter((p) => p.url);
  return (
    <article className="collection-card" aria-label={`Meli ${colour.name_pl}`}>
      <div className="collection-head">
        <div className="with-chip">
          <span className="color-chip" style={{ background: colour.hex || undefined }} />
          <div>
            <h3>{colour.name_pl}</h3>
            <small>{colour.id}</small>
            <ProblemBadge path={path} />
          </div>
        </div>
        <RemoveButton label="Usuń kolor" name={colour.name_pl} onRemove={props.onRemove} />
      </div>
      <div className="swatches">
        {pictures.map(({ role, url }) => (
          <figure key={role}>
            <img src={url as string} alt={`Wzornik ${role} — ${colour.name_pl}`} />
            <button
              type="button"
              className="icon-delete"
              aria-label={`Usuń wzornik ${role} — ${colour.name_pl}`}
              disabled={busy}
              onClick={() => remove(role)}
            >
              ×
            </button>
          </figure>
        ))}
        {pictures.length < MAX_PICTURES && (
          <PictureInput
            label={pictures.length ? "Dodaj kolejne zdjęcie" : "Dodaj zdjęcie wzornika"}
            busy={busy}
            onFile={(file) => add("new", file)}
          />
        )}
      </div>
      <div className="admin-grid">
        <TextField
          label="Nazwa"
          path={`${path}/name_pl`}
          value={colour.name_pl}
          onChange={(name_pl) => onChange({ name_pl })}
        />
        <HexField
          label="HEX"
          hint="Nieobowiązkowy, gdy są zdjęcia."
          path={`${path}/hex`}
          value={colour.hex}
          onChange={(hex) => onChange({ hex })}
        />
        <SelectField
          label="Krycie"
          hint="Ile rysunku słojów widać przez kolor."
          path={`${path}/opacity`}
          value={colour.opacity == null ? "" : String(colour.opacity)}
          options={[["", "według zdjęć wzornika"], ...props.levels]}
          onChange={(value) => onChange({ opacity: value ? Number(value) : null })}
        />
        <TextField
          label="Grupa"
          hint="Kolory z tą samą grupą stoją na liście razem."
          path={`${path}/group`}
          value={colour.group}
          onChange={(group) => onChange({ group })}
        />
        <TextField
          wide
          rows={3}
          label="Opis koloru dla modelu (EN)"
          hint="Np. warm honey oak stain with a satin finish"
          path={`${path}/prompt_en`}
          value={colour.prompt_en}
          onChange={(prompt_en) => onChange({ prompt_en })}
        />
      </div>
    </article>
  );
}
