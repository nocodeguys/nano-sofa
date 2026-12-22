/* Finding finished renders: filters (kept in the address), tiles, "show older".
   Historia opens the clicked one, Porównywarka selects it. */
import { type ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { type HistoryFilter, type Render, useHistory, useHistoryFilters } from "@/api/history";
import { thumb } from "@/lib/batch";
import { dateTime, money, plural } from "@/lib/format";
import { kindLabel } from "@/lib/kinds";
import { ErrorBox, Ic, Spinner } from "./bits";
import { FileGone, OutputImage } from "./OutputImage";
import "./renders.css";

const PAGE = 60;

type Change = (part: Record<string, string>, how?: { back: boolean }) => void;

/** Several values of the address at once; an empty one disappears.
    `back`: the Back button of the browser takes this change back. */
export function useParam(): [URLSearchParams, Change] {
  const [params, setParams] = useSearchParams();
  const change: Change = (part, how) =>
    setParams(
      (old) => {
        for (const [key, value] of Object.entries(part)) value ? old.set(key, value) : old.delete(key);
        return old;
      },
      { replace: !how?.back },
    );
  return [params, change];
}

function toFilter(params: URLSearchParams): HistoryFilter {
  const get = (key: string) => params.get(key) || undefined;
  const state = params.get("stan");
  return {
    state: state === "accepted" || state === "failed" ? state : "all",
    kind: params.getAll("strona").filter(Boolean),
    user: Number(params.get("osoba")) || undefined,
    model: get("model"),
    q: get("szukaj"),
    first_day: get("od"),
    last_day: get("do"),
    masks: params.get("maski") === "1" || undefined,
    limit: PAGE,
  };
}

export function RenderBrowser(props: {
  /** ids drawn as chosen */
  selected?: string[];
  onPick: (render: Render) => void;
  aside?: ReactNode;
}) {
  const [params, change] = useParam();
  const history = useHistory(toFilter(params));
  const renders = history.data?.pages.flatMap((page) => page.renders) ?? [];
  const total = history.data?.pages[0]?.total ?? 0;
  const filtered = ["stan", "strona", "osoba", "model", "szukaj", "od", "do", "maski"].some((k) =>
    params.get(k),
  );
  return (
    <>
      <Filters params={params} change={change} filtered={filtered} />
      <div className="render-count">
        <span aria-live="polite">{history.data && plural(total, "wynik", "wyniki", "wyników")}</span>
        {props.aside}
      </div>
      <ErrorBox error={history.error} onRetry={() => history.refetch()} />
      {history.isPending && <Spinner />}
      {history.data && renders.length === 0 && (
        <div className="render-empty">
          {filtered
            ? "Nic nie pasuje do tych filtrów."
            : "Jeszcze nic tu nie ma. Każde gotowe zdjęcie pojawi się samo."}
        </div>
      )}
      <ul className={`render-grid${history.isPlaceholderData ? " stale" : ""}`}>
        {renders.map((render) => (
          <li key={render.id}>
            <Tile
              render={render}
              selected={props.selected?.includes(render.id)}
              onPick={() => props.onPick(render)}
            />
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <div className="render-more">
          <button
            type="button"
            className="ghost-btn"
            disabled={history.isFetchingNextPage}
            onClick={() => history.fetchNextPage()}
          >
            {history.isFetchingNextPage ? "Wczytuję starsze…" : "Pokaż starsze"}
          </button>
        </div>
      )}
    </>
  );
}

function Filters(props: {
  params: URLSearchParams;
  change: (part: Record<string, string>) => void;
  filtered: boolean;
}) {
  const { params, change, filtered } = props;
  const offered = useHistoryFilters().data;
  const select = (key: string, label: string, options: [string, string][]) => (
    <select
      className="select"
      aria-label={label}
      value={params.get(key) ?? ""}
      onChange={(e) => change({ [key]: e.target.value })}
    >
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
  const kinds = (offered?.kinds ?? []).map((kind): [string, string] => [kind, kindLabel(kind)]);
  kinds.sort((a, b) => a[1].localeCompare(b[1], "pl"));
  return (
    <search className="render-filters">
      <Search value={params.get("szukaj") ?? ""} onSearch={(szukaj) => change({ szukaj })} />
      {select("strona", "Strona", [["", "wszystkie strony"], ...kinds])}
      {select("osoba", "Osoba", [
        ["", "wszystkie osoby"],
        ...(offered?.people ?? []).map((p): [string, string] => [String(p.id), p.name]),
      ])}
      {select("model", "Model", [
        ["", "wszystkie modele"],
        ...(offered?.models ?? []).map((m): [string, string] => [m.id, m.label]),
      ])}
      {select("stan", "Stan", [
        ["", "wszystkie wyniki"],
        ["accepted", "tylko zaakceptowane"],
        ["failed", "tylko nieudane"],
      ])}
      <label>
        od
        <input
          type="date"
          className="input"
          value={params.get("od") ?? ""}
          max={params.get("do") ?? undefined}
          onChange={(e) => change({ od: e.target.value })}
        />
      </label>
      <label>
        do
        <input
          type="date"
          className="input"
          value={params.get("do") ?? ""}
          min={params.get("od") ?? undefined}
          onChange={(e) => change({ do: e.target.value })}
        />
      </label>
      <label title="czarno-białe maski z Retuszu i Meli Tła">
        <input
          type="checkbox"
          checked={params.get("maski") === "1"}
          onChange={(e) => change({ maski: e.target.checked ? "1" : "" })}
        />
        maski
      </label>
      {filtered && (
        <button
          type="button"
          className="ghost-btn"
          onClick={() =>
            change({ szukaj: "", strona: "", osoba: "", model: "", stan: "", od: "", do: "", maski: "" })
          }
        >
          Wyczyść
        </button>
      )}
    </search>
  );
}

/** Asks the server when the person stops typing, not after every letter. */
function Search({ value, onSearch }: { value: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => onSearch(text.trim()), 350);
    return () => clearTimeout(timer);
  });
  return (
    <input
      type="search"
      className="input"
      aria-label="Szukaj w nazwach"
      placeholder="Szukaj w nazwach…"
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

function Tile(props: { render: Render; selected?: boolean; onPick: () => void }) {
  const { render } = props;
  return (
    <button
      type="button"
      className={`render-tile${props.selected ? " selected" : ""}`}
      aria-pressed={props.selected}
      onClick={props.onPick}
    >
      <span className="render-thumb">
        <Preview render={render} />
        {render.verdict === "accepted" && !render.superseded && (
          <span className="render-badge good" title="zaakceptowane">
            {Ic.check}
          </span>
        )}
        {render.pictures[0]?.type === "video" && <span className="render-badge">▶ film</span>}
        {render.pictures.length > 1 && <span className="render-badge">{render.pictures.length} zdj.</span>}
      </span>
      <span className="render-copy">
        <strong>{render.name || render.label}</strong>
        <span>
          {[kindLabel(render.kind), render.model_label].filter(Boolean).join(" · ")}
          {render.superseded && " · zastąpione"}
        </span>
        <small>
          {[dateTime(render.finished_at), render.cost > 0 && money(render.cost), render.user_name]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </span>
    </button>
  );
}

function Preview({ render }: { render: Render }) {
  if (render.status === "failed") return <span className="render-failed">nie udało się</span>;
  const picture = render.pictures[0];
  if (!picture || picture.missing) return <FileGone />;
  if (picture.type === "video") return <video src={`${picture.url}#t=0.1`} preload="metadata" muted />;
  return <OutputImage src={thumb(picture.url, 480)} alt="" lazy />;
}
