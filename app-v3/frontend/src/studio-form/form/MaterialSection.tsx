import type { CSSProperties } from "react";
import { Section } from "@/ui/bits";
import { useStudio } from "../context";

export function MaterialSection() {
  const { catalogue, choices, set } = useStudio();
  const { form, fabric, colour } = choices;
  return (
    <Section
      id="section-04"
      num="04"
      title="Materiał"
      summary={`${fabric?.name ?? "—"}${form.matNotes ? " · z notatką" : ""}`}
      help="Zamknięta lista — to materiały, które model odwzorowuje wiarygodnie. Notatki o teksturze (poniżej) doprecyzowują finish."
    >
      <div className="mat-grid" style={{ "--mat-color": colour?.hex ?? "#B7A689" } as CSSProperties}>
        {catalogue.fabrics.map((f) => {
          const photos = Object.keys(f.refs).length;
          return (
            <button
              type="button"
              key={f.id}
              className={`mat${form.mat === f.id ? " sel" : ""}`}
              aria-pressed={form.mat === f.id}
              onClick={() => set({ mat: f.id })}
              title={
                photos
                  ? `${photos} zdjęć referencyjnych w katalogu — model dostaje prawdziwą fakturę`
                  : "Brak zdjęć referencyjnych — tylko opis tekstowy. Dodaj je w zakładce Katalog."
              }
            >
              {/* a fabric added in Katalog has no drawn texture: its own photo is shown */}
              <span
                className={`mat-tex ${f.tex}`}
                style={!f.tex && f.photo ? { background: `url("${f.photo}") center / cover` } : undefined}
              >
                <span className={`sf-refs${photos ? " some" : ""}`}>
                  {photos ? `ref ×${photos}` : "tekst"}
                </span>
              </span>
              <span className="mat-meta">
                <span className="mat-name">{f.name}</span>
                <span className="mat-prop">
                  {f.prop} · <span className="mat-finish">{f.finish}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <textarea
        className="input sf-gap"
        aria-label="Notatka o materiale"
        placeholder="opcjonalnie: gęste pętelki bouclé, dłuższy włos przy oparciu"
        value={form.matNotes}
        onChange={(e) => set({ matNotes: e.target.value })}
      />
    </Section>
  );
}
