import type { Upload } from "@/api/types";
import { thumb } from "@/lib/batch";
import { Choice, Section } from "@/ui/bits";
import { UploadButton } from "@/ui/UploadButton";
import { DEFAULT_LEVELS, MAX_SAMPLES, type MeliColour, type Opacity } from "./form";
import "./meli.css";
import type { Meli } from "./useMeli";

const HINTS: Record<number, string> = {
  10: "olej / bezbarwny — słoje w pełni, naturalny ton drewna prześwituje",
  30: "bejca — słoje wyraźne, zmienia się cały odcień",
  55: "lazura półkryjąca — kolor dominuje, słoje przebijają przez pigment",
  80: "farba kryjąca — słoje tylko jako delikatna faktura w świetle",
  100: "gładki lakier — bez widocznych słojów",
};

export function ColourSection({ num, meli }: { num: string; meli: Meli }) {
  const { form, change, choice, palette } = meli;
  const groups = [...new Set(palette.map((c) => c.group))];
  return (
    <Section
      num={num}
      title="Kolor drewna"
      summary={choice.colourLabel || "wybierz"}
      help="Kolory Meli mają przypisane zdjęcia próbek — trafiają do modelu jako referencja barwy i wykończenia."
    >
      {palette.length === 0 && !meli.configError && (
        <div className="hint meli-empty">paleta Meli jest jeszcze pusta — użyj własnego koloru poniżej</div>
      )}
      {groups.map((group) => (
        <div key={group} className="meli-group">
          {group && <div className="field-lbl">{group}</div>}
          <div className="meli-sw">
            {palette
              .filter((c) => c.group === group)
              .map((c) => (
                <PaletteColour
                  key={c.id}
                  colour={c}
                  on={c.id === choice.colour?.id}
                  onPick={() => change({ colourId: c.id })}
                />
              ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        className={`meli-own${choice.colour ? "" : " on"}`}
        aria-pressed={!choice.colour}
        onClick={() => change({ colourId: "" })}
      >
        własny kolor / próbka
      </button>
      {choice.colour ? (
        <div className="hint">
          {choice.colour.hex && `${choice.colour.hex} · `}
          {choice.colour.references.length
            ? `${choice.colour.references.length} zdj. próbki`
            : "bez zdjęcia próbki"}
        </div>
      ) : (
        <OwnColour meli={meli} />
      )}
      <Coverage meli={meli} opacity={form.opacity} />
    </Section>
  );
}

function PaletteColour(props: { colour: MeliColour; on: boolean; onPick: () => void }) {
  const { colour } = props;
  const picture = colour.references[0];
  return (
    <button
      type="button"
      className={props.on ? "on" : ""}
      aria-pressed={props.on}
      title={`${colour.name_pl}${picture ? ` · ${colour.references.length} zdj.` : ""}`}
      onClick={props.onPick}
    >
      <span
        className="chip"
        style={picture ? { backgroundImage: `url(${picture})` } : { background: colour.hex || "#c9b79c" }}
      />
      <span className="nm">{colour.name_pl}</span>
    </button>
  );
}

function OwnColour({ meli }: { meli: Meli }) {
  const { form, change } = meli;
  const drop = (sample: Upload) =>
    change((now) => ({ samples: now.samples.filter((s) => s.id !== sample.id) }));
  return (
    <div className="meli-own-form">
      <label className="field-lbl" htmlFor="meli-name">
        nazwa / opis koloru
      </label>
      <input
        id="meli-name"
        className="input"
        placeholder="np. ciepły orzech z miodowym podtonem"
        value={form.name}
        maxLength={120}
        onChange={(e) => change({ name: e.target.value })}
      />
      <label className="field-lbl" htmlFor="meli-hex">
        HEX (opcjonalnie)
      </label>
      <div className="meli-hex">
        <input
          type="color"
          aria-label="Wybierz kolor z próbnika"
          value={/^#[0-9a-fA-F]{6}$/.test(form.hex) ? form.hex : "#a67b5b"}
          onChange={(e) => change({ hex: e.target.value.toUpperCase() })}
        />
        <input
          id="meli-hex"
          className="input mono"
          placeholder="#A67B5B"
          value={form.hex}
          maxLength={7}
          onChange={(e) => change({ hex: e.target.value })}
        />
        {form.hex && (
          <button type="button" className="meli-own" onClick={() => change({ hex: "" })}>
            wyczyść
          </button>
        )}
      </div>
      <div className="field-lbl">zdjęcia próbki (opcjonalnie, do {MAX_SAMPLES})</div>
      <div className="ed-refs">
        {form.samples.map((sample, i) => (
          <div key={sample.id} className="slot">
            {/* a sample nobody ordered with is deleted from the server after some time */}
            <img src={thumb(sample.url, 240)} alt={`próbka ${i + 1}`} onError={() => drop(sample)} />
            <button
              type="button"
              className="x"
              aria-label={`Usuń próbkę ${i + 1}`}
              onClick={() => drop(sample)}
            >
              ×
            </button>
          </div>
        ))}
        {form.samples.length < MAX_SAMPLES && (
          <UploadButton
            className="slot"
            label="Dodaj zdjęcie próbki"
            limit={MAX_SAMPLES - form.samples.length}
            onUpload={(photo) =>
              change((now) => ({ samples: [...now.samples, photo].slice(0, MAX_SAMPLES) }))
            }
          >
            ＋
          </UploadButton>
        )}
      </div>
    </div>
  );
}

function Coverage({ meli, opacity }: { meli: Meli; opacity: Opacity }) {
  const { choice, change } = meli;
  const levels = meli.levels.length ? meli.levels : DEFAULT_LEVELS;
  const nameOf = (value: number | null) => levels.find((l) => l.value === value)?.name ?? String(value);
  const auto = choice.autoLevel === null ? "wg próbki" : `domyślny (${nameOf(choice.autoLevel)})`;
  const { level } = choice;
  return (
    <div className="meli-coverage">
      <Choice<Opacity>
        label="poziom krycia"
        value={opacity}
        options={[
          {
            value: "auto",
            label: auto,
            title:
              choice.autoLevel === null
                ? "widoczność słojów jak na zdjęciach próbki"
                : "domyślny poziom koloru",
          },
          ...levels.map((l) => ({ value: l.value, label: l.name })),
        ]}
        onChange={(value) => change({ opacity: value })}
      />
      <div className="meli-opacity" aria-hidden="true">
        <span style={{ width: `${level ?? 50}%`, opacity: level === null ? 0.35 : 1 }} />
      </div>
      <div className="hint">
        {level === null
          ? "słoje przebijają tak jak na zdjęciach próbki — zdjęcia są wzorcem krycia"
          : `${level}% · ${HINTS[level] ?? ""}`}
        {level !== null && level <= 55 && " · na malowanym drewnie model dorysuje słoje"}
      </div>
    </div>
  );
}

/** "bejca 30%" for the bar at the bottom. */
export function coverageLabel(meli: Meli): string {
  const { level } = meli.choice;
  if (level === null) return "krycie wg próbki";
  return `${meli.levels.find((l) => l.value === level)?.name ?? level} ${level}%`;
}
