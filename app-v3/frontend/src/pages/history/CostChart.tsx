import type { CostLine } from "@/api/history";
import { money, plural } from "@/lib/format";
import { periodLabel, roundTop } from "./periods";

const LABELS = 7;

/** One column per day or month. The numbers are also in the table below the chart. */
export function CostChart({ title, periods }: { title: string; periods: CostLine[] }) {
  const top = roundTop(Math.max(...periods.map((p) => p.cost)));
  const every = Math.max(1, Math.ceil(periods.length / LABELS));
  return (
    <figure className="cost-chart">
      <figcaption>{title}</figcaption>
      <div className="cost-plot">
        <div className="cost-axis" aria-hidden="true">
          <span>{money(top)}</span>
          <span>{money(top / 2)}</span>
          <span>$0</span>
        </div>
        <div
          className="cost-columns"
          role="img"
          aria-label={`${title}: ${plural(periods.length, "słupek", "słupki", "słupków")}, najwyżej ${money(Math.max(...periods.map((p) => p.cost)))}`}
        >
          {periods.map((period, i) => (
            <div key={period.key} className={`cost-column${i > periods.length / 2 ? " right" : ""}`}>
              <span className="cost-fill" style={{ height: `${(period.cost / top) * 100}%` }} />
              {i % every === 0 && <span className="cost-label">{periodLabel(period.key)}</span>}
              <span className="cost-tip">
                <b>{money(period.cost)}</b>
                {periodLabel(period.key, true)}
                <br />
                {plural(period.renders, "gotowe", "gotowe", "gotowych")}
                {period.failed > 0 && `, ${plural(period.failed, "nieudane", "nieudane", "nieudanych")}`}
              </span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}
