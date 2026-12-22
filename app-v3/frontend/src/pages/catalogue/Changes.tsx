/* What differs between two versions, in words, with the texts to compare. */
import type { Change } from "./types";

export const AREA_NAMES: Record<string, string> = {
  materials: "Tkaniny",
  collections: "Kolekcje",
  colors: "Kolory grupowe",
  backdrops: "Tła",
  scenes: "Sceny",
  meli: "Paleta Meli",
  default_models: "Modele domyślne",
};

export function Changes({ changes }: { changes: Change[] }) {
  const areas = Object.keys(AREA_NAMES).filter((area) => changes.some((c) => c.area === area));
  return (
    <div className="changes">
      {areas.map((area) => (
        <section key={area} aria-label={AREA_NAMES[area]}>
          <h4>{AREA_NAMES[area]}</h4>
          <ul>
            {changes
              .filter((c) => c.area === area)
              .map((change, i) => (
                <li key={i}>
                  {change.before || change.after ? (
                    <details>
                      <summary>{change.text}</summary>
                      <div className="before-after">
                        <Side name="było" text={change.before ?? ""} />
                        <Side name="po zmianie" text={change.after ?? ""} />
                      </div>
                    </details>
                  ) : (
                    change.text
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Side({ name, text }: { name: string; text: string }) {
  return (
    <div>
      <small>{name}</small>
      <p>{text || "(puste)"}</p>
    </div>
  );
}
