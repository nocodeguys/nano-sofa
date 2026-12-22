import { Section } from "@/ui/bits";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { useStudio } from "../context";
import type { Form } from "../form";
import { BedIcon, SofaIcon } from "../icons";
import { TextInput } from "./fields";

const KINDS: { id: Form["kind"]; name: string; what: string; icon: React.ReactNode }[] = [
  { id: "sofa", name: "sofa", what: "tapicerka, nogi, podłokietniki", icon: <SofaIcon /> },
  { id: "bed", name: "łóżko", what: "rama, materac, zagłówek", icon: <BedIcon /> },
];

export function ProductSection() {
  const { choices, set, maxUploadMb } = useStudio();
  const { form } = choices;
  return (
    <Section
      id="section-02"
      num="02"
      title="Zdjęcie bazowe"
      summary={form.base ? `wgrane · ${form.kind === "bed" ? "łóżko" : "sofa"}` : "wymagane"}
      help="Punkt startowy modelu. Jasne, neutralne tło daje najlepszy rendering. Wybór typu zmienia listę rozmiarów."
    >
      <PhotoPicker
        testId="base-photo"
        photo={form.base}
        onPhoto={(base) => set({ base })}
        title="Upuść zdjęcie tutaj"
        hint={`lub kliknij, JPG / PNG / WEBP, najlepiej ≥ 1024 px, max ${maxUploadMb} MB`}
      />
      <div className="type-seg">
        {KINDS.map((k) => (
          <button
            type="button"
            key={k.id}
            aria-pressed={form.kind === k.id}
            className={`opt${form.kind === k.id ? " sel" : ""}`}
            onClick={() => set({ kind: k.id })}
          >
            <span className="ic">{k.icon}</span>
            <span>
              <span className="nm">{k.name}</span>
              <span className="ds">{k.what}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="sf-gap">
        <TextInput
          label="model produktu"
          placeholder={form.kind === "bed" ? "np. Aria 160" : "np. Rima 1"}
          value={form.product}
          maxLength={80}
          onChange={(product) => set({ product })}
        />
        <div className="sf-hint">
          Zapisywany w metadanych i nazwie pobranego pliku razem z kodem tkaniny — nie wpływa na prompt.
        </div>
      </div>
    </Section>
  );
}
