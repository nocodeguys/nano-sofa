import type { CostLine } from "@/api/history";
import { useCosts, useHistoryFilters } from "@/api/history";
import { money, plural } from "@/lib/format";
import { kindLabel } from "@/lib/kinds";
import { Choice, ErrorBox, Spinner } from "@/ui/bits";
import { useParam } from "@/ui/RenderBrowser";
import { CostChart } from "./CostChart";
import { dayInPoland, periodLabel, type Range, rangeDays, withEmptyPeriods } from "./periods";

const RANGES: { value: Range; label: string }[] = [
  { value: "30", label: "ostatnie 30 dni" },
  { value: "month", label: "ten miesiąc" },
  { value: "year", label: "ten rok" },
  { value: "all", label: "wszystko" },
  { value: "own", label: "własny zakres" },
];

export default function Costs() {
  const [params, change] = useParam();
  const offered = useHistoryFilters().data;
  const range = RANGES.find((r) => r.value === params.get("zakres"))?.value ?? "30";
  const days =
    range === "own"
      ? { first_day: params.get("od") || undefined, last_day: params.get("do") || undefined }
      : rangeDays(range, dayInPoland(new Date()));
  const longRange = range === "year" || range === "all";
  const by = (params.get("po") ?? (longRange ? "month" : "day")) === "month" ? "month" : "day";
  const costs = useCosts({
    ...days,
    by,
    kind: params.get("strona") || undefined,
    user: Number(params.get("osoba")) || undefined,
  });
  const report = costs.data;
  const cut = (day: string | undefined) => (by === "month" ? day?.slice(0, 7) : day);
  const periods = withEmptyPeriods(report?.periods ?? [], cut(days.first_day), cut(days.last_day));

  return (
    <>
      <div className="render-filters">
        <Choice value={range} options={RANGES} onChange={(zakres) => change({ zakres })} />
        {range === "own" && (
          <>
            <DayInput label="od" value={params.get("od")} onChange={(od) => change({ od })} />
            <DayInput label="do" value={params.get("do")} onChange={(day) => change({ do: day })} />
          </>
        )}
        <Choice
          value={by}
          options={[
            { value: "day", label: "dziennie" },
            { value: "month", label: "miesięcznie" },
          ]}
          onChange={(po) => change({ po })}
        />
        <select
          className="select"
          aria-label="Strona"
          value={params.get("strona") ?? ""}
          onChange={(e) => change({ strona: e.target.value })}
        >
          <option value="">wszystkie strony</option>
          {offered?.kinds.map((kind) => (
            <option key={kind} value={kind}>
              {kindLabel(kind)}
            </option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Osoba"
          value={params.get("osoba") ?? ""}
          onChange={(e) => change({ osoba: e.target.value })}
        >
          <option value="">wszystkie osoby</option>
          {offered?.people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox error={costs.error} onRetry={() => costs.refetch()} />
      {costs.isPending && <Spinner />}
      {report && (
        <div className={costs.isPlaceholderData ? "costs stale" : "costs"}>
          <Totals total={report.total} />
          {report.periods.length === 0 ? (
            <div className="render-empty">W tym czasie nic nie powstało.</div>
          ) : (
            <>
              <CostChart
                title={by === "day" ? "Koszt dzień po dniu" : "Koszt miesiąc po miesiącu"}
                periods={periods}
              />
              <div className="cost-tables">
                <Breakdown title="Osoby" lines={report.people} />
                <Breakdown title="Strony" lines={report.kinds} name={kindLabel} />
                <Breakdown title="Modele" lines={report.models} />
              </div>
              <PeriodTable lines={report.periods} />
            </>
          )}
          <p className="cost-note">
            Kwoty to szacunek według cenników modeli (USD, bez podatku); rachunek wystawia dostawca. Usunięcie
            zdjęć nie zmienia tego zestawienia.
          </p>
        </div>
      )}
    </>
  );
}

function DayInput(props: { label: string; value: string | null; onChange: (day: string) => void }) {
  return (
    <label>
      {props.label}
      <input
        type="date"
        className="input"
        value={props.value ?? ""}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

function Totals({ total }: { total: CostLine }) {
  const tiles = [
    { label: "Razem", value: money(total.cost), main: true },
    { label: "Gotowe zdjęcia i filmy", value: total.renders.toLocaleString("pl-PL") },
    { label: "Średnio za jedno", value: total.renders ? money(total.cost / total.renders) : "—" },
    { label: "Nieudane próby", value: total.failed.toLocaleString("pl-PL") },
  ];
  return (
    <dl className="cost-totals" data-testid="cost-totals">
      {tiles.map((tile) => (
        <div key={tile.label} className={tile.main ? "main" : ""}>
          <dt>{tile.label}</dt>
          <dd>{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Breakdown(props: { title: string; lines: CostLine[]; name?: (key: string) => string }) {
  const top = Math.max(...props.lines.map((l) => l.cost), 0.000001);
  return (
    <table className="cost-table">
      <caption>{props.title}</caption>
      <thead className="visually-hidden">
        <tr>
          <th>Nazwa</th>
          <th>Koszt</th>
          <th>Gotowe</th>
        </tr>
      </thead>
      <tbody>
        {props.lines.map((line) => (
          <tr key={line.key}>
            <th scope="row">
              {props.name?.(line.key) ?? line.label}
              <span className="cost-bar" style={{ width: `${(line.cost / top) * 100}%` }} />
            </th>
            <td>{money(line.cost)}</td>
            <td>{plural(line.renders, "gotowe", "gotowe", "gotowych")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The chart in numbers, newest first. */
function PeriodTable({ lines }: { lines: CostLine[] }) {
  return (
    <details className="cost-periods">
      <summary>Pokaż jako tabelę</summary>
      <table className="cost-table">
        <thead>
          <tr>
            <th>Kiedy</th>
            <th>Koszt</th>
            <th>Gotowe</th>
            <th>Nieudane</th>
          </tr>
        </thead>
        <tbody>
          {lines.toReversed().map((line) => (
            <tr key={line.key}>
              <th scope="row">{periodLabel(line.key, true)}</th>
              <td>{money(line.cost)}</td>
              <td>{line.renders}</td>
              <td>{line.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
