import { Ic } from "@/ui/bits";
import { useStudio } from "../context";
import { ColourGrid } from "./ColourGrid";
import { MAX_PAIRS, type SeriesPicks } from "./usePicks";

export function SeriesPairs({ picks }: { picks: SeriesPicks }) {
  const { catalogue } = useStudio();
  const { pairs, draft } = picks;
  return (
    <div>
      <h3>
        2 · Pary kolor + materiał{" "}
        <span className="sf-note mono">
          ({pairs.length}/{MAX_PAIRS}) — stosowane do każdego zdjęcia
        </span>
      </h3>
      {pairs.length > 0 && (
        <div className="chip-row">
          {pairs.map((pair) => {
            const colour = catalogue.colours.find((c) => c.id === pair.colour);
            const name = `${colour?.name_pl ?? pair.colour} · ${
              catalogue.fabrics.find((f) => f.id === pair.fabric)?.name ?? pair.fabric
            }`;
            return (
              <span key={name} className="sf-pair">
                <span className="sf-dot" style={{ background: colour?.hex }} />
                {name}
                <button type="button" aria-label={`Usuń parę ${name}`} onClick={() => picks.removePair(pair)}>
                  {Ic.close}
                </button>
              </span>
            );
          })}
        </div>
      )}
      <ColourGrid
        catalogue={catalogue}
        selected={[draft.colour]}
        onPick={(c) => picks.setDraft({ colour: c.id, ...(c.material ? { fabric: c.material } : {}) })}
      />
      <div className="chip-row sf-gap">
        {catalogue.fabrics.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={draft.fabric === f.id}
            className={`sf-fabric${draft.fabric === f.id ? " on" : ""}`}
            onClick={() => picks.setDraft({ fabric: f.id })}
          >
            {f.name}
          </button>
        ))}
        <button
          type="button"
          className="sf-add"
          disabled={!draft.colour || !draft.fabric || pairs.length >= MAX_PAIRS}
          onClick={picks.addPair}
        >
          + Dodaj parę
        </button>
      </div>
    </div>
  );
}
