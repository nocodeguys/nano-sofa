import type { Catalogue, Colour } from "@/api/types";
import { CAMERA_HEIGHTS, LENSES, type Option, PEOPLE_OPTIONS, TIMES_OF_DAY } from "@/lib/options";
import { Choice, Section } from "@/ui/bits";
import type { EditorialForm } from "./form";

const orNone = (list: Option[]) => [
  { value: "", label: "brak" },
  ...list.map((o) => ({ value: o.id, label: o.name })),
];

export function ArtDirection(props: {
  form: EditorialForm;
  catalog: Catalogue;
  onChange: (part: Partial<EditorialForm>) => void;
}) {
  const { form, catalog, onChange } = props;
  const materials = catalog.materials.map((m) => ({ id: m.id, name: m.name_pl }));
  return (
    <Section
      num="03"
      title="Art direction"
      summary="wszystko opcjonalne"
      help="Te same presety co w studiu — scena, światło, obiektyw, paleta TreeTale. Puste pole = pełna swoboda modelu."
    >
      <label className="field-lbl" htmlFor="ed-env">
        scena
      </label>
      <select
        id="ed-env"
        className="select"
        value={form.env}
        onChange={(e) => onChange({ env: e.target.value })}
      >
        <option value="">brak — model decyduje</option>
        {[...catalog.backdrops, ...catalog.scenes].map((s) => (
          <option key={s.id} value={s.id}>
            {s.name_pl}
          </option>
        ))}
      </select>
      <Choice
        label="światło"
        value={form.tod}
        options={orNone(TIMES_OF_DAY)}
        onChange={(tod) => onChange({ tod })}
      />
      <Choice
        label="obiektyw"
        value={form.lens}
        options={orNone(LENSES)}
        onChange={(lens) => onChange({ lens })}
      />
      <Choice
        label="wysokość kamery"
        value={form.height}
        options={orNone(CAMERA_HEIGHTS)}
        onChange={(height) => onChange({ height })}
      />
      <Palette form={form} catalog={catalog} onChange={onChange} />
      <Choice
        label="tkanina przewodnia"
        value={form.mat}
        options={orNone(materials)}
        onChange={(mat) => onChange({ mat })}
      />
      <Choice
        label="ludzie w kadrze"
        value={form.people}
        options={PEOPLE_OPTIONS.map((o) => ({ value: o.id, label: o.name }))}
        onChange={(people) => onChange({ people })}
      />
      <label className="field-lbl" htmlFor="ed-seed">
        seed (opcjonalny)
      </label>
      <input
        id="ed-seed"
        className="input seed"
        inputMode="numeric"
        placeholder="losowy"
        value={form.seed}
        onChange={(e) => onChange({ seed: e.target.value.replace(/\D/g, "") })}
      />
    </Section>
  );
}

function Palette(props: {
  form: EditorialForm;
  catalog: Catalogue;
  onChange: (part: Partial<EditorialForm>) => void;
}) {
  const { form, catalog, onChange } = props;
  const colours = catalog.color_index;
  const chosen = colours.find((c) => c.id === form.color);
  const swatch = (c: Colour) => (
    <button
      key={c.id}
      type="button"
      title={c.name_pl + (c.hex_verified ? "" : " (HEX przybliżony)")}
      aria-label={c.name_pl}
      aria-pressed={form.color === c.id}
      className={form.color === c.id ? "on" : ""}
      style={{ background: c.hex, opacity: c.hex_verified ? 1 : 0.8 }}
      // a colour of a fabric collection only exists in that fabric
      onClick={() => onChange(c.material ? { color: c.id, mat: c.material } : { color: c.id })}
    />
  );
  return (
    <>
      <div className="field-lbl">
        paleta przewodnia (TreeTale){chosen && <span className="mono"> · {chosen.name_pl}</span>}
      </div>
      <div className="ed-sw">
        <button
          type="button"
          title="brak"
          aria-label="brak koloru"
          aria-pressed={!form.color}
          className={form.color ? "" : "on"}
          style={{ background: "repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 0 0/8px 8px" }}
          onClick={() => onChange({ color: "" })}
        />
        {colours.filter((c) => !c.collection).map(swatch)}
      </div>
      {catalog.collections
        .map((collection) => ({ collection, codes: colours.filter((c) => c.collection === collection.id) }))
        .filter(({ codes }) => codes.length > 0)
        .map(({ collection, codes }) => (
          <div key={collection.id} className="ed-collection">
            <div className="field-lbl">
              {[
                collection.name_pl ?? collection.id,
                catalog.materials.find((m) => m.id === collection.material)?.name_pl,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <div className="ed-sw">{codes.map(swatch)}</div>
          </div>
        ))}
    </>
  );
}
