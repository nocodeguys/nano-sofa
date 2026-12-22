import { useState } from "react";
import { Link } from "react-router";
import type { RenderDetails, RenderPicture, Trace } from "@/api/history";
import { useAppConfig } from "@/api/hooks";
import { thumb } from "@/lib/batch";
import { compareFields } from "@/lib/fields";
import { dateTime, money, plural } from "@/lib/format";
import { kindLabel } from "@/lib/kinds";
import { Choice } from "@/ui/bits";
import { FileGone, Film, OutputImage } from "@/ui/OutputImage";
import { PromptRecord } from "@/ui/PromptRecord";
import type { Side } from ".";
import { PromptDiff } from "./PromptDiff";

export function Comparison(props: {
  a: Side;
  b: Side;
  onPicture: (side: "a" | "b", index: number) => void;
  onSwap: () => void;
  onClear: () => void;
}) {
  const { a, b } = props;
  const [slider, setSlider] = useState(false);
  const canSlide = [a, b].every(
    (side) => side.picture && !side.picture.missing && side.picture.type !== "video",
  );
  return (
    <section className="comparison-panel" aria-label="Porównanie">
      <div className="comparison-title">
        <h2>A kontra B</h2>
        <div>
          <Choice
            value={slider && canSlide ? 1 : 0}
            options={[
              { value: 0, label: "obok siebie" },
              {
                value: 1,
                label: "suwak",
                unavailable: canSlide ? "" : "suwak działa tylko na dwóch zdjęciach",
              },
            ]}
            onChange={(value) => setSlider(value === 1)}
          />
          <button type="button" className="ghost-btn" onClick={props.onSwap}>
            Zamień A z B
          </button>
          <button type="button" className="ghost-btn" onClick={props.onClear}>
            Wyczyść wybór
          </button>
        </div>
      </div>
      {slider && canSlide && (
        <Slider a={(a.picture as RenderPicture).url} b={(b.picture as RenderPicture).url} />
      )}
      <div className="comparison-images">
        {(["a", "b"] as const).map((side) => (
          <Result
            key={side}
            letter={side.toUpperCase()}
            side={props[side]}
            small={slider && canSlide}
            onPicture={(index) => props.onPicture(side, index)}
          />
        ))}
      </div>
      <Audit a={a} b={b} />
      <SettingsTable a={a.render.data as RenderDetails} b={b.render.data as RenderDetails} />
      {a.trace && b.trace && <PromptDiff a={a.trace.prompt} b={b.trace.prompt} />}
    </section>
  );
}

function Slider({ a, b }: { a: string; b: string }) {
  const [split, setSplit] = useState(50);
  return (
    <div className="comparison-slider">
      <img src={b} alt="B" />
      <img src={a} alt="A" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <span className="line" style={{ left: `${split}%` }} />
      <input
        type="range"
        min={0}
        max={100}
        value={split}
        aria-label="Granica między A i B"
        onChange={(e) => setSplit(Number(e.target.value))}
      />
    </div>
  );
}

function Result(props: { letter: string; side: Side; small: boolean; onPicture: (index: number) => void }) {
  const { side } = props;
  const render = side.render.data as RenderDetails;
  const { picture } = side;
  return (
    <article className="ab-result">
      <div className="ab-result-head">
        <span className="ab-letter">{props.letter}</span>
        <div>
          <strong>{render.name || render.label}</strong>
          <small>
            {[
              render.model_label,
              render.result.resolution as string,
              kindLabel(render.kind),
              dateTime(render.finished_at),
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
        <span className={side.picture?.has_trace ? "trace-chip good" : "trace-chip"}>
          {side.picture?.has_trace ? "pełny zapis" : "bez zapisu promptu"}
        </span>
      </div>
      {!props.small && (
        <div className="ab-hero-image">
          {!picture || picture.missing ? (
            <FileGone />
          ) : picture.type === "video" ? (
            <Film src={picture.url} />
          ) : (
            <OutputImage src={picture.url} alt={`Wariant ${props.letter}`} />
          )}
        </div>
      )}
      {render.pictures.length > 1 && (
        <div className="ab-pictures">
          {render.pictures.map((p, i) => (
            <button
              key={p.url}
              type="button"
              className={i === side.index ? "on" : ""}
              aria-label={`${props.letter}: zdjęcie ${i + 1}${p.color ? `, ${p.color}` : ""}`}
              onClick={() => props.onPicture(i)}
            >
              <OutputImage src={thumb(p.url, 240)} alt="" missing={p.missing} />
            </button>
          ))}
        </div>
      )}
      <dl className="ab-run-meta">
        <Figure label="czas" value={render.elapsed_s === null ? "—" : `${render.elapsed_s} s`} />
        <Figure label="koszt" value={money(render.cost)} />
        <Figure label="referencje" value={side.trace ? String(side.trace.references.length) : "—"} />
      </dl>
      <div className="ab-more">
        <PromptRecord picture={picture} />
        <Link to={`/history?render=${render.id}`}>szczegóły w Historii</Link>
      </div>
    </article>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const references = (trace: Trace | undefined) =>
  trace?.references.map((r) => `${r.role}:${r.sha256}`).join("|");

function Audit({ a, b }: { a: Side; b: Side }) {
  const ready = !!a.trace && !!b.trace;
  const count = (trace: Trace | undefined) =>
    trace ? plural(trace.references.length, "obraz", "obrazy", "obrazów") : "—";
  const code = (value: string | undefined) => value?.slice(0, 10) || "—";
  const left = a.render.data as RenderDetails;
  const right = b.render.data as RenderDetails;
  return (
    <div className="comparison-audit">
      <div className={`control-verdict ${ready ? "ready" : "legacy"}`}>
        <b>{ready ? "Można ocenić kontrolowany test" : "Porównanie wizualne — niepełne dane"}</b>
        <span>
          {ready
            ? "Obie generacje mają zapis promptu i referencji."
            : "Co najmniej jeden wynik nie ma zapisu promptu: dotyczy starszych zdjęć, filmów i części narzędzi Lab."}
        </span>
      </div>
      <Fact
        label="Prompt"
        same={ready && a.trace?.prompt_sha256 === b.trace?.prompt_sha256}
        known={ready}
        detail={`${code(a.trace?.prompt_sha256)} ↔ ${code(b.trace?.prompt_sha256)}`}
      />
      <Fact
        label="Referencje"
        same={references(a.trace) === references(b.trace)}
        known={ready}
        detail={`${count(a.trace)} ↔ ${count(b.trace)}`}
      />
      <Fact
        label="Pełne wejście"
        same={a.trace?.setup_fingerprint === b.trace?.setup_fingerprint}
        known={ready}
        detail={`${code(a.trace?.setup_fingerprint)} ↔ ${code(b.trace?.setup_fingerprint)}`}
      />
      <Fact
        label="Model"
        same={left.model === right.model}
        known={!!left.model && !!right.model}
        detail={`${left.model_label || "—"} ↔ ${right.model_label || "—"}`}
      />
    </div>
  );
}

function Fact(props: { label: string; same: boolean; known: boolean; detail: string }) {
  return (
    <div className="compare-fact">
      <span>{props.label}</span>
      <b className={props.same && props.known ? "same" : "different"}>
        {!props.known ? "brak danych" : props.same ? "identyczne" : "różne"}
      </b>
      <small>{props.detail}</small>
    </div>
  );
}

function SettingsTable({ a, b }: { a: RenderDetails; b: RenderDetails }) {
  const catalog = useAppConfig().data?.catalog;
  const { different, same } = compareFields(a.fields, b.fields, catalog);
  return (
    <div className="comparison-block">
      <h3>Różnice w ustawieniach</h3>
      {different.length === 0 ? (
        <p>Wszystkie ustawienia są takie same — różnica w obrazie to przypadek modelu.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Ustawienie</th>
              <th>A</th>
              <th>B</th>
            </tr>
          </thead>
          <tbody>
            {different.map((d) => (
              <tr key={d.key}>
                <th scope="row">{d.label}</th>
                <td>{d.a || "—"}</td>
                <td>{d.b || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {same > 0 && different.length > 0 && (
        <p className="faint">
          Poza tym{" "}
          {plural(
            same,
            "ustawienie jest takie samo",
            "ustawienia są takie same",
            "ustawień jest takich samych",
          )}
          .
        </p>
      )}
    </div>
  );
}
