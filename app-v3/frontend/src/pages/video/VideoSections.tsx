import { money } from "@/lib/format";
import { Choice, Section } from "@/ui/bits";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { formatLabel, isHd, isOmni, type VideoForm, type VideoModel, type VideoModels } from "./form";

const ASPECT_WORDS: Record<string, string> = { "16:9": "16:9 — poziomo", "9:16": "9:16 — pionowo" };

export function VideoSections(props: {
  form: VideoForm;
  models: VideoModel[];
  model: VideoModel | undefined;
  hd: VideoModels["hd"];
  onChange: (part: Partial<VideoForm>) => void;
}) {
  const { form, model, models, hd, onChange } = props;
  const omni = isOmni(model);
  const sharp = isHd(form, hd);
  return (
    <>
      <Section
        num="01"
        title="Model"
        summary={omni ? "eksperymentalny" : model && `${money(model.price_per_second_usd)}/s`}
        help="Modele różnią się jakością, dźwiękiem i ceną za sekundę."
      >
        <select
          className="select"
          aria-label="Model"
          value={model?.id ?? ""}
          onChange={(e) => onChange({ model: e.target.value })}
        >
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {[
                m.label,
                m.experimental && "eksperymentalny",
                `od ${money(m.price_per_second_usd)}/s`,
                `do ${m.resolutions.at(-1)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </option>
          ))}
        </select>
        {model?.notes && <div className="hint">{model.notes}</div>}
        {model?.audio && <div className="hint">Natywny dźwięk zawsze włączony (wliczony w cenę).</div>}
      </Section>

      <Section
        num="02"
        title="Format"
        summary={formatLabel(form, model)}
        help={
          omni
            ? "Proporcje i rozdzielczość. Omni sam dobiera długość klipu (720p)."
            : "Proporcje, rozdzielczość i długość. 1080p / 4K tylko dla 16:9 i 8 s."
        }
      >
        <Choice
          label="proporcje"
          value={form.aspect}
          options={(model?.aspect_ratios ?? []).map((a) => ({ value: a, label: ASPECT_WORDS[a] ?? a }))}
          onChange={(aspect) => onChange({ aspect })}
        />
        <Choice
          label="rozdzielczość"
          value={form.resolution}
          options={(model?.resolutions ?? []).map((r) => ({ value: r, label: r }))}
          onChange={(resolution) => onChange({ resolution })}
        />
        {omni ? (
          <div className="hint">Długość dobiera model automatycznie.</div>
        ) : (
          <Choice
            label="długość"
            value={form.duration}
            options={(model?.durations_seconds ?? []).map((d) => ({
              value: d,
              label: `${d} s`,
              unavailable: sharp && d !== hd.duration_seconds ? `${form.resolution} tylko w 8 s` : "",
            }))}
            onChange={(duration) => onChange({ duration })}
          />
        )}
        {sharp && !omni && <div className="hint">{form.resolution} ogranicza do 16:9 i 8 s.</div>}
      </Section>

      <Section
        num="03"
        title="Prompt"
        help="Opisz scenę, ruch kamery, światło, nastrój. Możesz dodać opis dźwięku. Opcjonalnie wgraj klatkę początkową / referencję."
      >
        <div className="field-lbl">klatka początkowa / referencja (opcjonalne)</div>
        <PhotoPicker
          photo={form.image}
          onPhoto={(image) => onChange({ image })}
          title="Wgraj zdjęcie (JPG / PNG / WebP)"
          hint={`wideo powstanie na bazie tej klatki — ${omni ? "obraz wejściowy Omni" : "image-to-video (Veo)"}`}
        />
        <label className="field-lbl" htmlFor="vid-prompt">
          opis (prompt)
        </label>
        <textarea
          id="vid-prompt"
          className="input"
          rows={5}
          placeholder="np. Powolny najazd kamery na filiżankę parującej kawy na drewnianym stole o poranku, miękkie boczne światło, ciepłe kolory…"
          value={form.prompt}
          onChange={(e) => onChange({ prompt: e.target.value })}
        />
        <label className="field-lbl" htmlFor="vid-negative">
          czego unikać (opcjonalne)
        </label>
        <input
          id="vid-negative"
          className="input"
          placeholder="np. tekst na ekranie, zniekształcone dłonie, migotanie"
          value={form.negative}
          onChange={(e) => onChange({ negative: e.target.value })}
        />
        <label className="field-lbl" htmlFor="vid-seed">
          seed (opcjonalny)
        </label>
        <input
          id="vid-seed"
          className="input seed"
          inputMode="numeric"
          placeholder="losowy"
          value={form.seed}
          onChange={(e) => onChange({ seed: e.target.value.replace(/\D/g, "") })}
        />
      </Section>
    </>
  );
}
