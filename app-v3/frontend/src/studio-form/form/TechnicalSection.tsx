import type { Model } from "@/api/types";
import { useStudio } from "../context";
import { ASPECTS } from "../form";
import { Labelled, Select, TextInput } from "./fields";

const HELP = {
  lab: "Model, jakość, proporcje i rozdzielczość — wszystko przez OpenRouter. GPT Image 2.5 Flare: domyślny, szybszy; Sunburst: ściślejsza kontrola edycji (bez wyboru rozdzielczości, jakości xhigh / max wyraźnie droższe). Nano Banana 2.1: pełny plan referencji, 1K / 2K / 4K. MAI, FLUX, Seedream, Krea i Recraft to eksperyment — w teście z października gorzej trzymały geometrię produktu, więc oceniaj je wzrokowo; Recraft i Krea 2 biorą tylko zdjęcie bazowe, bez próbek tkaniny. Koszt liczony po renderze.",
  studio:
    "Model, proporcje i rozdzielczość. Nano Banana 2.1 jest polecanym modelem do codziennej pracy (4K, 14 referencji); Pro wybierz dla najbardziej wymagającej zgodności marki. Modele oznaczone jako wycofywane zostają tylko dla starych presetów.",
};
const FORMATS = [
  { id: "jpg", name: "JPG — mały plik (zalecane)" },
  { id: "webp", name: "WebP — najmniejszy, z alfą" },
  { id: "png", name: "PNG — bezstratny, duży" },
];
const same = (ids: string[]) => ids.map((id) => ({ id, name: id }));
const describe = (m: Model) =>
  `${m.label} · ${m.max_resolution === "auto" ? "rozmiar domyślny" : `do ${m.max_resolution || "1K"}`} · ${m.max_refs} ref.`;

export function TechnicalSection() {
  const { page, models, choices, set } = useStudio();
  const { form, model } = choices;
  const nearest =
    model.engine === "openrouter" && !!model.aspects.length && !model.aspects.includes(form.aspect);
  const summary = [model.short, form.quality, form.aspect, form.res].filter(Boolean).join(" · ");
  return (
    <details className="advanced-section">
      <summary className="sec-head">
        <div className="num">+</div>
        <div className="title serif">Ustawienia techniczne</div>
        <div className="summary">{summary}</div>
      </summary>
      <div className="advanced-body">
        <p className="sec-help">{HELP[page]}</p>
        <div className="sec-body out-grid">
          <Select
            label="model"
            value={model.id}
            options={models.map((m) => ({ id: m.id, name: describe(m) }))}
            onChange={(id) => set({ model: id })}
          />
          {model.qualities.length > 0 && (
            <Select
              label="jakość"
              value={form.quality}
              options={same(model.qualities)}
              onChange={(quality) => set({ quality })}
            />
          )}
          <Select
            label="proporcje"
            value={form.aspect}
            options={ASPECTS}
            onChange={(aspect) => set({ aspect })}
            note={nearest ? "ten model zrobi najbliższe, jakie zna" : undefined}
          />
          <Select
            label="rozdz."
            value={form.res}
            options={same(model.resolutions.length ? model.resolutions : ["1K"])}
            onChange={(res) => set({ res })}
            note={`limit modelu: ${model.max_resolution || "1K"} · ${model.max_refs || 3} ref.`}
          />
          <TextInput label="seed" value={form.seed} placeholder="losowy" onChange={(seed) => set({ seed })} />
          <Select
            label="format pliku"
            value={form.outputFormat}
            options={FORMATS}
            onChange={(outputFormat) => set({ outputFormat })}
          />
          {form.outputFormat !== "png" && (
            <Labelled label={`jakość pliku · ${form.outputQuality}`} note="niżej = mniejszy plik">
              {(id) => (
                <input
                  id={id}
                  type="range"
                  min={40}
                  max={100}
                  value={form.outputQuality}
                  onChange={(e) => set({ outputQuality: Number(e.target.value) })}
                />
              )}
            </Labelled>
          )}
        </div>
      </div>
    </details>
  );
}
