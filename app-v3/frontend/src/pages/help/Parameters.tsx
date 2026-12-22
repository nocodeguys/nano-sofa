import { useAppConfig, useEngine } from "@/api/hooks";
import type { Catalogue } from "@/api/types";
import * as options from "@/lib/options";
import { ErrorBox, Spinner } from "@/ui/bits";

interface ParamDocs {
  groups: { key: string; title: string; table: string; clauses: Record<string, string> }[];
}
interface Entry {
  id: string;
  name: string;
  hex?: string;
}

const FIXED: Record<string, Entry[]> = {
  SHOT_TYPES: options.SHOT_TYPES,
  CAMERA_YAWS: options.CAMERA_YAWS,
  CAMERA_HEIGHTS: options.CAMERA_HEIGHTS,
  DEPTHS_OF_FIELD: options.DEPTHS_OF_FIELD,
  LENSES: options.LENSES,
  TIMES_OF_DAY: options.TIMES_OF_DAY,
  SHADOWS: options.SHADOWS,
  DETAIL_REGIONS_FABRIC: options.DETAIL_REGIONS_FABRIC,
  DETAIL_REGIONS_CORNER: options.DETAIL_REGIONS_CORNER,
  BEDDING_PRESETS: options.BEDDING_PRESETS,
  THROW_PRESETS: options.THROW_PRESETS,
  TIDY_LEVELS: options.TIDY_LEVELS,
  DENSITY_LEVELS: options.DENSITY_LEVELS,
  BED_ACCENTS: options.BED_ACCENTS,
};

function entries(table: string, catalog: Catalogue): Entry[] {
  const named = (list: { id: string; name_pl: string; hex?: string }[]) =>
    list.map((x) => ({ id: x.id, name: x.name_pl, hex: x.hex }));
  if (table === "COLORS") return named(catalog.color_index);
  if (table === "MATERIALS") return named(catalog.materials);
  if (table === "ENVIRONMENTS") return named([...catalog.backdrops, ...catalog.scenes]);
  return FIXED[table] ?? [];
}

/** The Polish option next to the English sentence the model gets, straight from the engine and the catalogue. */
export function Parameters() {
  const docs = useEngine<ParamDocs>("param-docs");
  const config = useAppConfig();
  const catalog = config.data?.catalog;
  const groups = (docs.data?.groups ?? [])
    .map((group) => ({
      ...group,
      rows: catalog ? entries(group.table, catalog).filter((entry) => group.clauses[entry.id]) : [],
    }))
    .filter((group) => group.rows.length > 0);
  return (
    <>
      <h2 id="parametry">Co robi każda opcja</h2>
      <p className="sec-note">
        Obok nazwy opcji jest zdanie, które dostaje model — po angielsku, dokładnie w tej postaci. Kolory,
        tkaniny i tła pochodzą z aktualnego katalogu.
      </p>
      <ErrorBox error={docs.error ?? config.error} />
      {(docs.isPending || config.isPending) && <Spinner />}
      <nav className="toc" aria-label="Opcje">
        {groups.map((group) => (
          <a key={group.key} href={`#g-${group.key}`}>
            {group.title}
          </a>
        ))}
      </nav>
      {groups.map((group) => (
        <section key={group.key}>
          <h3 id={`g-${group.key}`}>{group.title}</h3>
          <div className="card">
            <table>
              <tbody>
                {group.rows.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">
                      {entry.hex && <span className="sw" style={{ background: entry.hex }} />}
                      {entry.name} <span className="id">{entry.id}</span>
                    </th>
                    <td lang="en">{group.clauses[entry.id]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
