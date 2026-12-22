/* 05 size and 06 legs */
import { LEGS } from "@/lib/options";
import { Section } from "@/ui/bits";
import { useStudio } from "../context";
import { legsShown } from "../form";
import { LegGlyph } from "../icons";

export function SizeSection() {
  const { choices, set } = useStudio();
  const { form, size, sizes } = choices;
  return (
    <Section
      num="05"
      title="Konfiguracja"
      summary={`${size.name} · ${size.dim}`}
      help={form.kind === "bed" ? "Rozmiar materaca." : "Liczba miejsc — zmienia proporcje całej sceny."}
    >
      <div className="size-rail">
        {sizes.map((s) => (
          <button
            type="button"
            key={s.id}
            aria-pressed={size.id === s.id}
            className={`size-pill${size.id === s.id ? " sel" : ""}`}
            onClick={() => set({ size: s.id })}
          >
            <span>{s.name}</span>
            <span className="dim">{s.dim}</span>
          </button>
        ))}
      </div>
    </Section>
  );
}

export function LegsSection() {
  const { choices, set } = useStudio();
  const { form } = choices;
  const shown = legsShown(form);
  const bed = form.kind === "bed";
  return (
    <Section
      num="06"
      title="Nogi"
      summary={shown ? LEGS.find((l) => l.id === form.legs)?.name : "bez nóżek"}
      help={
        bed
          ? "Łóżka domyślnie stoją na cokole (bez nóżek). Zaznacz, jeśli Twoje łóżko ma widoczne nóżki, i wybierz ich typ."
          : "Domyślnie zachowujemy nogi z bazy. Wybierz inne tylko jeśli celowo chcesz je zmienić."
      }
    >
      {bed && (
        <label className="check sf-check">
          <input
            type="checkbox"
            checked={form.bedLegs}
            onChange={(e) => set({ bedLegs: e.target.checked })}
          />
          <span className="box" />
          <span>Łóżko na nóżkach (pokaż nóżki)</span>
        </label>
      )}
      <div className={`legs-rail${shown ? "" : " disabled"}`}>
        {LEGS.map((l) => (
          <button
            type="button"
            key={l.id}
            disabled={!shown}
            aria-pressed={shown && form.legs === l.id}
            className={`leg${form.legs === l.id ? " sel" : ""}`}
            onClick={() => set({ legs: l.id })}
          >
            <span className="glyph">
              <LegGlyph id={l.id} />
            </span>
            <span className="nm">{l.name}</span>
          </button>
        ))}
      </div>
    </Section>
  );
}
