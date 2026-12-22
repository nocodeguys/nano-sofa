import { Choice, Section } from "@/ui/bits";
import type { Engine } from "./form";
import type { Meli } from "./useMeli";

const NAMES: Record<Engine, string> = { gemini: "Google · Nano Banana", openrouter: "OpenRouter" };
const NO_KEY: Record<Engine, string> = {
  gemini: "Google niedostępne: na serwerze nie ma klucza Google. Dodaje go administrator (GEMINI_API_KEY).",
  openrouter:
    "OpenRouter niedostępny: na serwerze nie ma jego klucza. Dodaje go administrator (OPENROUTER_API_KEY).",
};
const ENGINES: Engine[] = ["gemini", "openrouter"];

/** `fixedSize`: the result takes the size of its photo, so there is no size to choose. */
export function ModelSection({ num, meli, fixedSize }: { num: string; meli: Meli; fixedSize?: boolean }) {
  const { change, choice, engine, available, models } = meli;
  const { model, resolution, quality } = choice;
  return (
    <Section
      num={num}
      title="Model"
      summary={[fixedSize ? "rozmiar zdjęcia" : resolution, quality].filter(Boolean).join(" · ")}
      help={
        engine === "gemini"
          ? "Nano Banana bezpośrednio od Google."
          : "Wszystkie modele obrazowe z OpenRouter. Najwierniej edytują zdjęcie Nano Banana i GPT Image; FLUX / Seedream / Krea potrafią przerysować łóżko."
      }
    >
      <Choice<Engine>
        label="dostawca"
        value={engine}
        options={ENGINES.map((e) => ({
          value: e,
          label: NAMES[e],
          disabled: !available(e),
          title: available(e) ? undefined : NO_KEY[e],
        }))}
        onChange={(next) => change({ engine: next, model: "" })}
      />
      {ENGINES.filter((e) => !available(e)).map((e) => (
        <div key={e} className="hint">
          {NO_KEY[e]}
        </div>
      ))}
      <label className="field-lbl meli-gap" htmlFor="meli-model">
        model
      </label>
      <select
        id="meli-model"
        className="select"
        value={model?.id ?? ""}
        onChange={(e) => change({ model: e.target.value })}
      >
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
            {m.price_hint ? ` · ${m.price_hint}` : ""}
          </option>
        ))}
      </select>
      {model && model.max_refs < 2 && (
        <div className="hint">
          ten model przyjmuje tylko zdjęcie łóżka — zdjęcia próbek nie zostaną wysłane
        </div>
      )}
      {!!model?.qualities.length && (
        <div className="meli-gap">
          <Choice
            label="jakość"
            value={quality}
            options={model.qualities.map((q) => ({ value: q, label: q }))}
            onChange={(value) => change({ quality: value })}
          />
        </div>
      )}
      {fixedSize ? (
        <div className="hint meli-gap">
          rozdzielczość dobierana do każdego zdjęcia — wynik wraca w jego proporcjach i rozmiarze w pikselach
        </div>
      ) : (
        model &&
        model.resolutions[0] !== "auto" && (
          <div className="meli-gap">
            <Choice
              label="rozdzielczość"
              value={resolution}
              options={model.resolutions.map((r) => ({ value: r, label: r }))}
              onChange={(value) => change({ resolution: value })}
            />
          </div>
        )
      )}
    </Section>
  );
}
