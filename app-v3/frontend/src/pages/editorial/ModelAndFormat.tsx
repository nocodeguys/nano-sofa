import type { Model, SystemStatus } from "@/api/types";
import { engineName, engineProblem } from "@/lib/models";
import { Choice, Section } from "@/ui/bits";
import { ASPECTS, type EditorialForm, moodboardLimit } from "./form";

const FEATURES: Partial<Record<Model["engine"], string>> = {
  openrouter:
    "Model alternatywny — komponuje pięknie, ale nie jest wierny produktowi jak Gemini. Działa przez OpenRouter.",
  openai:
    "Eksperyment — bezpośrednie OpenAI Images API. Referencje tkaniny i plamka koloru wchodzą jako obrazy edycji; " +
    "jakości xhigh / max są wyraźnie droższe, koszt liczony z tokenów po wygenerowaniu.",
};

export function ModelAndFormat(props: {
  form: EditorialForm;
  models: Model[];
  model: Model | undefined;
  system: SystemStatus | undefined;
  onChange: (part: Partial<EditorialForm>) => void;
}) {
  const { form, model, models, system, onChange } = props;
  const problem = model && engineProblem(model.engine, system);
  const external = !!model && model.engine !== "gemini";
  return (
    <Section
      num="02"
      title="Model i format"
      summary={`${form.aspect} · ${form.res}`}
      help="Okładka: 3:4 · story: 9:16 · hero www: 16:9 lub 21:9."
    >
      <label className="field-lbl" htmlFor="ed-model">
        model
      </label>
      <select
        id="ed-model"
        className="select"
        value={model?.id ?? ""}
        onChange={(e) => onChange({ model: e.target.value })}
      >
        {models.map((m) => {
          const missing = !!engineProblem(m.engine, system);
          const price = m.engine === "gemini" ? `do ${m.max_resolution}` : m.price_hint;
          const parts = [m.label, missing ? `niedostępny: brak klucza ${engineName(m.engine)}` : price];
          return (
            <option key={m.id} value={m.id} disabled={missing}>
              {parts.filter(Boolean).join(" · ")}
            </option>
          );
        })}
      </select>
      {problem && (
        <div className="hint warn" role="alert">
          {problem}
        </div>
      )}
      {model && FEATURES[model.engine] && (
        <div className="hint">{[FEATURES[model.engine], model.note].filter(Boolean).join(" ")}</div>
      )}
      <Choice
        label="proporcje"
        value={form.aspect}
        options={ASPECTS.map((a) => ({
          value: a,
          label: a,
          unavailable: model && !model.aspects.includes(a) ? "niedostępne w tym modelu" : "",
        }))}
        onChange={(aspect) => onChange({ aspect })}
      />
      {external && (
        <div className="hint">
          referencje: do {moodboardLimit(model)} moodboardów
          {form.mat ? " + komplet tkaniny i plamka koloru" : ""} · limit modelu {model.max_refs}
        </div>
      )}
      {model && model.qualities.length > 0 && (
        <>
          <Choice
            label="jakość"
            value={form.quality}
            options={model.qualities.map((q) => ({ value: q, label: q }))}
            onChange={(quality) => onChange({ quality })}
          />
          <div className="hint">
            koszt rośnie z jakością —{" "}
            {model.engine === "openai" ? "liczony z tokenów po wygenerowaniu" : "wg cennika OpenRouter"}
          </div>
        </>
      )}
      <Choice
        label="rozdzielczość"
        value={form.res}
        options={(model?.resolutions ?? ["1K"]).map((r) => ({ value: r, label: r }))}
        onChange={(res) => onChange({ res })}
      />
    </Section>
  );
}
