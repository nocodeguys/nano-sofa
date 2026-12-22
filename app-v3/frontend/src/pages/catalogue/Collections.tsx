import { plural } from "@/lib/format";
import { changeAt, withoutAt } from "./entries";
import { FieldProblem, pickerHex, RemoveButton, SectionIntro, SelectField, TextField } from "./fields";
import type { Collection, ColourCode, Payload } from "./types";
import type { Draft } from "./useDraft";

export const asId = (text: string) => text.toLowerCase().replace(/\s+/g, "-");

/** "kolekcja-5": the first number that is free. */
export function freshId(start: string, taken: string[]): string {
  let number = taken.length + 1;
  while (taken.includes(`${start}-${number}`)) number++;
  return `${start}-${number}`;
}

export function Collections({ draft, payload }: { draft: Draft; payload: Payload }) {
  const { collections, materials } = payload.catalog;
  const add = () =>
    draft.list("collections", (old) => [
      ...old,
      {
        id: freshId(
          "kolekcja",
          old.map((c) => c.id),
        ),
        name_pl: "Nowa kolekcja",
        material: materials[0]?.id ?? "",
        description_pl: "",
        codes: [],
      },
    ]);
  return (
    <section className="admin-list" aria-label="Kolekcje">
      <SectionIntro
        title="Kolekcje tkanin"
        path="collections"
        action={
          <button type="button" className="admin-button secondary" onClick={add}>
            + Dodaj kolekcję
          </button>
        }
      >
        Kolekcja (np. Velutto) ma tkaninę i listę kodów z dokładnym HEX-em. Każdy kod jest osobnym kolorem w
        konfiguratorze i zapisuje się przy renderze. Znak „≈” oznacza HEX przybliżony z grupy — wpisz
        zmierzony z próbki.
      </SectionIntro>
      {collections.length === 0 && (
        <div className="admin-empty">Brak kolekcji. Dodaj pierwszą, np. Velutto z tkaniną welur.</div>
      )}
      {collections.map((collection, index) => (
        <CollectionCard
          key={index}
          collection={collection}
          path={`collections/${index}`}
          payload={payload}
          onChange={(change) => draft.list("collections", (old) => changeAt(old, index, change))}
          onRemove={() => draft.list("collections", (old) => withoutAt(old, index))}
        />
      ))}
    </section>
  );
}

function CollectionCard(props: {
  collection: Collection;
  path: string;
  payload: Payload;
  onChange: (change: Partial<Collection>) => void;
  onRemove: () => void;
}) {
  const { collection, path, onChange } = props;
  const { materials, colors } = props.payload.catalog;
  const { codes } = collection;
  const fabric = materials.find((m) => m.id === collection.material)?.name_pl ?? "bez tkaniny";
  const facts = `${collection.id || "bez ID"} · ${fabric} · ${plural(codes.length, "kod", "kody", "kodów")}`;
  const addCode = () =>
    onChange({
      codes: [
        ...codes,
        { code: "", hex: "#8A8A8A", name_pl: "", prompt_en: "", hex_verified: true, group: "" },
      ],
    });
  return (
    <article className="collection-card" aria-label={`Kolekcja ${collection.name_pl}`}>
      <div className="collection-head">
        <div>
          <h3>{collection.name_pl || "Nowa kolekcja"}</h3>
          <small>{facts}</small>
        </div>
        <RemoveButton label="Usuń kolekcję" name={collection.name_pl} onRemove={props.onRemove} />
      </div>
      <div className="admin-grid">
        <TextField
          label="ID"
          hint="Małe litery, bez spacji. Kolor kodu dostaje ID „<kolekcja>-<kod>”."
          path={`${path}/id`}
          value={collection.id}
          onChange={(id) => onChange({ id: asId(id) })}
        />
        <TextField
          label="Nazwa kolekcji"
          path={`${path}/name_pl`}
          value={collection.name_pl}
          onChange={(name_pl) => onChange({ name_pl })}
        />
        <SelectField
          label="Tkanina"
          hint="Wybór koloru z tej kolekcji ustawia ten materiał w konfiguratorze."
          path={`${path}/material`}
          value={collection.material}
          options={materials.map((m) => [m.id, `${m.name_pl} (${m.id})`])}
          onChange={(material) => onChange({ material })}
        />
        <TextField
          label="Opis / notatka"
          path={`${path}/description_pl`}
          value={collection.description_pl}
          onChange={(description_pl) => onChange({ description_pl })}
        />
      </div>
      <div className="code-table-frame">
        <table className="code-table">
          <thead>
            <tr>
              <th>Kod</th>
              <th>HEX</th>
              <th>Nazwa</th>
              <th>Opis dla modelu (EN)</th>
              <th>Grupa</th>
              <th aria-label="Usuwanie" />
            </tr>
          </thead>
          <tbody>
            {codes.map((entry, index) => (
              <CodeRow
                key={index}
                entry={entry}
                path={`${path}/codes/${index}`}
                collection={collection.name_pl}
                groups={colors.map((c) => [c.id, c.name_pl])}
                onChange={(change) => onChange({ codes: changeAt(codes, index, change) })}
                onRemove={() => onChange({ codes: withoutAt(codes, index) })}
              />
            ))}
          </tbody>
        </table>
      </div>
      <FieldProblem path={`${path}/codes`} />
      <button className="admin-button secondary" type="button" onClick={addCode}>
        + Dodaj kod
      </button>
    </article>
  );
}

function CodeRow(props: {
  entry: ColourCode;
  path: string;
  collection: string;
  groups: [id: string, name: string][];
  onChange: (change: Partial<ColourCode>) => void;
  onRemove: () => void;
}) {
  const { entry, path, onChange } = props;
  const which = entry.code ? `kod ${entry.code}` : "nowy kod";
  const setHex = (hex: string) => onChange({ hex: hex.trim().toUpperCase(), hex_verified: true });
  return (
    <tr>
      <td className="code">
        <input
          className="mono"
          aria-label={`Kod — ${which}`}
          value={entry.code}
          placeholder="27"
          onChange={(e) => onChange({ code: e.target.value.trim() })}
        />
        <FieldProblem path={`${path}/code`} />
      </td>
      <td className="hex">
        <div className="code-hex">
          <input
            type="color"
            aria-label={`Próbnik — ${which}`}
            value={pickerHex(entry.hex)}
            onChange={(e) => setHex(e.target.value)}
          />
          <input
            className="mono"
            aria-label={`HEX — ${which}`}
            value={entry.hex}
            onChange={(e) => setHex(e.target.value)}
          />
          <label
            className="code-approx"
            title="Odznaczone = HEX zmierzony z próbki. Zaznaczone = przybliżenie z grupy kolorów."
          >
            <input
              type="checkbox"
              aria-label={`HEX przybliżony — ${which}`}
              checked={entry.hex_verified === false}
              onChange={(e) => onChange({ hex_verified: !e.target.checked })}
            />
            ≈
          </label>
        </div>
        <FieldProblem path={`${path}/hex`} />
      </td>
      <td className="name">
        <input
          aria-label={`Nazwa — ${which}`}
          value={entry.name_pl ?? ""}
          placeholder={`${props.collection} ${entry.code}`.trim()}
          onChange={(e) => onChange({ name_pl: e.target.value })}
        />
        <FieldProblem path={`${path}/name_pl`} />
      </td>
      <td>
        <input
          aria-label={`Opis dla modelu — ${which}`}
          value={entry.prompt_en ?? ""}
          placeholder="np. very deep dark green, almost black bottle green (hex #122D24)"
          onChange={(e) => onChange({ prompt_en: e.target.value })}
        />
        <FieldProblem path={`${path}/prompt_en`} />
      </td>
      <td className="group">
        <select
          aria-label={`Grupa — ${which}`}
          value={entry.group ?? ""}
          onChange={(e) => onChange({ group: e.target.value })}
        >
          <option value="">—</option>
          {props.groups.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </td>
      <td className="actions">
        <button className="icon-delete" type="button" aria-label={`Usuń ${which}`} onClick={props.onRemove}>
          ×
        </button>
      </td>
    </tr>
  );
}
