import { useState } from "react";
import { Link } from "react-router";
import { useBatches } from "@/api/hooks";
import type { BatchSummary } from "@/api/types";
import { thumb } from "@/lib/batch";
import { dateTime, money } from "@/lib/format";
import { Section, Spinner } from "./bits";

const STEP = 6;

/** Earlier work of this page, newest first. Every row opens the batch again. */
export function RecentBatches(props: {
  num: string;
  title: string;
  kind: string;
  page: string;
  openId: string | null;
  about: (batch: BatchSummary) => string;
}) {
  const [limit, setLimit] = useState(STEP);
  const { data, isPending } = useBatches({ kind: [props.kind], limit });
  if (!isPending && !data?.length) return null;
  return (
    <Section num={props.num} title={props.title}>
      {isPending && <Spinner />}
      <ul className="recent">
        {data?.map((batch) => (
          <li key={batch.id}>
            <Link
              to={`${props.page}/${batch.id}`}
              aria-current={batch.id === props.openId ? "page" : undefined}
            >
              <span className="thumb">
                {batch.preview_url && <img src={thumb(batch.preview_url, 240)} alt="" loading="lazy" />}
              </span>
              <span className="copy">
                <span className="t">{batch.title || "bez nazwy"}</span>
                <span className="s">
                  {[dateTime(batch.created_at), props.about(batch), batch.cost > 0 && money(batch.cost)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {data?.length === limit && (
        <button type="button" className="meli-own" onClick={() => setLimit(limit + 3 * STEP)}>
          pokaż starsze
        </button>
      )}
    </Section>
  );
}
