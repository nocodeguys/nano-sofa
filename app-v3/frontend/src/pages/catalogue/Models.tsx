import { useEngine } from "@/api/hooks";
import type { EngineConfig, Model, Page } from "@/api/types";
import { money } from "@/lib/format";
import { SectionIntro, SelectField } from "./fields";
import { PAGE_NAMES } from "./options";
import type { Payload } from "./types";
import type { Draft } from "./useDraft";

/** The models a page lets people choose from. Old ones stay out. */
export function usePageModels(): Partial<Record<Page, Model[]>> {
  const engine = useEngine<EngineConfig>("config").data;
  const retusz = useEngine<{ models: Model[] }>("retusz/config").data;
  const meli = useEngine<{ models: Model[] }>("meli/config").data;
  const lists = {
    studio: engine?.models,
    editorial: engine?.editorial_models,
    lab: engine?.lab_models,
    retusz: retusz?.models,
    meli: meli?.models,
  };
  return Object.fromEntries(
    Object.entries(lists).map(([page, models]) => [page, models?.filter((m) => !m.deprecated)]),
  );
}

export function Models({ draft, payload }: { draft: Draft; payload: Payload }) {
  const models = usePageModels();
  return (
    <section className="admin-list" aria-label="Modele domyślne">
      <SectionIntro title="Modele domyślne" path="default_models">
        Model zaznaczony na start na każdej stronie. Każdy może przy zleceniu wybrać inny.
      </SectionIntro>
      <div className="collection-card">
        <div className="admin-grid">
          {PAGE_NAMES.map(([page, name, hint]) => {
            const list = models[page] ?? [];
            const chosen = payload.default_models[page];
            const model = list.find((m) => m.id === chosen);
            const cheapest = model?.pricing?.["1K"];
            const price = model?.price_hint || (cheapest ? `${money(cheapest)} za zdjęcie 1K` : "");
            return (
              <SelectField
                key={page}
                label={name}
                hint={`${hint}${price ? ` Cena: ${price}` : ""}`}
                path={`default_models/${page}`}
                value={chosen}
                options={list.map((m) => [m.id, m.label])}
                onChange={(id) =>
                  draft.edit((old) => ({ ...old, default_models: { ...old.default_models, [page]: id } }))
                }
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}
