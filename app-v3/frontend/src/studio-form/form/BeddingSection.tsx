import { BED_ACCENTS, BEDDING_PRESETS, DENSITY_LEVELS, THROW_PRESETS, TIDY_LEVELS } from "@/lib/options";
import { Section } from "@/ui/bits";
import { useStudio } from "../context";
import { Select, TextInput } from "./fields";

const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name;
const BEDDING = BEDDING_PRESETS.map((b) => ({ id: b.id, name: `${b.name} — ${b.prop}` }));

export function BeddingSection() {
  const { choices, set } = useStudio();
  const { form } = choices;
  if (form.kind !== "bed") return null;
  const summary = [
    form.bedding === "none" ? "bez pościeli" : nameOf(BEDDING_PRESETS, form.bedding),
    nameOf(TIDY_LEVELS, form.tidy),
    form.density !== "balanced" && nameOf(DENSITY_LEVELS, form.density),
    form.throw !== "none" && nameOf(THROW_PRESETS, form.throw),
    form.accents.length > 0 && `+${form.accents.length}`,
  ].filter(Boolean);
  const toggle = (id: string) =>
    set({
      accents: form.accents.includes(id) ? form.accents.filter((a) => a !== id) : [...form.accents, id],
    });
  return (
    <Section
      num="10"
      title="Pościel i styling"
      summary={summary.join(" · ")}
      help="Co leży na łóżku, jak bardzo jest pościelone i ile rzeczy ma się znaleźć w kadrze. Tylko dla łóżek — wysyłane do modelu jako osobny blok BEDDING."
    >
      <Select
        label="Pościel"
        value={form.bedding}
        options={BEDDING}
        onChange={(bedding) => set({ bedding })}
      />
      {form.bedding === "custom" && (
        <input
          className="input sf-gap"
          aria-label="Własny opis pościeli"
          placeholder="np. ciepłe wafelkowe w pasku, ecru z koronką na poszewce"
          value={form.beddingCustom}
          onChange={(e) => set({ beddingCustom: e.target.value })}
        />
      )}
      <div className="tri-row">
        <Select label="Porządek" value={form.tidy} options={TIDY_LEVELS} onChange={(tidy) => set({ tidy })} />
        <Select
          label="Koc / narzuta"
          value={form.throw}
          options={THROW_PRESETS}
          onChange={(id) => set({ throw: id })}
        />
        <Select
          label="Gęstość kadru"
          value={form.density}
          options={DENSITY_LEVELS}
          onChange={(density) => set({ density })}
        />
      </div>
      <div className="field-lbl sf-gap">
        Akcenty {form.density === "minimal" && "(ignorowane przy gęstości minimalnej)"}
      </div>
      <fieldset className="chip-row sf-plain" aria-label="Akcenty">
        {BED_ACCENTS.map((a) => {
          const on = form.accents.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={on}
              className={`sf-accent${on ? " on" : ""}`}
              onClick={() => toggle(a.id)}
            >
              {on ? "✓ " : "+ "}
              {a.name}
            </button>
          );
        })}
      </fieldset>
      <div className="sf-gap">
        <TextInput
          label="Notatka stylingu (opcjonalnie)"
          value={form.bedNote}
          placeholder="np. „kołdra złożona w trójkąt, jedna poszewka delikatnie pomięta”"
          onChange={(bedNote) => set({ bedNote })}
        />
      </div>
    </Section>
  );
}
