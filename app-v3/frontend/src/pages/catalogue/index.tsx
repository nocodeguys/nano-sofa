/* Katalog: change what everybody renders with, try it, publish it, undo it. */
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { dateTime, plural } from "@/lib/format";
import { ErrorBox, PageIntro, Spinner } from "@/ui/bits";
import { Confirm } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";
import { Backdrops, Scenes } from "./Backdrops";
import { AREA_NAMES } from "./Changes";
import { Collections } from "./Collections";
import { Colours } from "./Colours";
import { Fabrics } from "./Fabrics";
import { type Focus, NOWHERE, Problems } from "./fields";
import { History } from "./History";
import { MeliPalette } from "./MeliPalette";
import { Models } from "./Models";
import { Publish } from "./Publish";
import { TestRender } from "./TestRender";
import type { CatalogueState, Payload, Problem, Undo } from "./types";
import { type Draft, useDraft } from "./useDraft";
import "@/styles/admin.css";
import "./catalogue.css";

const TABS: [id: string, area: string][] = [
  ["tkaniny", "materials"],
  ["kolekcje", "collections"],
  ["kolory", "colors"],
  ["tla", "backdrops"],
  ["sceny", "scenes"],
  ["meli", "meli"],
  ["modele", "default_models"],
];

export default function CataloguePage() {
  const draft = useDraft();
  if (draft.state && draft.payload) {
    return <Catalogue draft={draft} state={draft.state} payload={draft.payload} />;
  }
  if (draft.query.error) {
    return (
      <div className="center-note">
        <ErrorBox error={draft.query.error} onRetry={() => draft.query.refetch()} />
      </div>
    );
  }
  return <Spinner page label="Ładuję katalog…" />;
}

function Catalogue({ draft, state, payload }: { draft: Draft; state: CatalogueState; payload: Payload }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get("widok") ?? "tkaniny";
  const show = (view: string) => setParams(view === "tkaniny" ? {} : { widok: view });
  const [publishing, setPublishing] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [focus, setFocus] = useState<Focus>(NOWHERE);
  const toast = useToast();
  const { catalog } = payload;
  const counts: Record<string, number> = {
    materials: catalog.materials.length,
    collections: catalog.collections.length,
    colors: catalog.colors.length,
    backdrops: catalog.backdrops.length,
    scenes: catalog.scenes.length,
    meli: payload.meli.colors.length,
  };
  const goTo = (problem: Problem) => {
    const area = problem.path.split("/")[0];
    show(TABS.find(([, name]) => name === area)?.[0] ?? "tkaniny");
    setFocus((old) => ({ path: problem.path, asked: old.asked + 1 }));
  };
  const takeBack = async ({ to, from }: Undo) => {
    try {
      await draft.restore(to, from);
      setUndo(null);
      toast("Cofnięto publikację. Znów działa poprzednia wersja.");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const problems = useMemo(() => ({ list: state.problems, focus }), [state.problems, focus]);
  const facts = [
    plural(catalog.materials.length, "tkanina", "tkaniny", "tkanin"),
    plural(catalog.collections.length, "kolekcja", "kolekcje", "kolekcji"),
    plural(catalog.colors.length, "kolor", "kolory", "kolorów"),
  ];
  return (
    <div className="catalogue">
      <main className="admin-shell">
        <PageIntro
          eyebrow="Katalog · źródło prawdy"
          aside={
            <div className="admin-health">
              <span className={`health-dot ${state.draft ? "draft" : ""}`} />
              <div>
                <strong>{state.draft ? "Szkic czeka na publikację" : "Opublikowany"}</strong>
                <small>{facts.join(" · ")}</small>
              </div>
            </div>
          }
        >
          Materiały, kolekcje, kolory, tła i modele, które widzi konfigurator i model. Zmieniasz wspólny
          szkic, sprawdzasz go na próbnym renderze i publikujesz — działa od następnego zdjęcia.
        </PageIntro>

        {undo?.from === state.published_id && (
          <div className="published-note" role="status">
            <span>
              <strong>Opublikowano.</strong> Następny render każdej osoby użyje nowej wersji.
            </span>
            <button type="button" className="admin-button secondary" onClick={() => takeBack(undo)}>
              Cofnij publikację
            </button>
            <button type="button" className="icon-delete" aria-label="Zamknij" onClick={() => setUndo(null)}>
              ×
            </button>
          </div>
        )}
        <DraftPanel draft={draft} state={state} />

        <nav className="admin-tabs" aria-label="Części katalogu">
          {TABS.map(([id, area]) => (
            <TabButton key={id} on={tab === id} onClick={() => show(id)}>
              {AREA_NAMES[area]} {counts[area] !== undefined && <span>{counts[area]}</span>}
            </TabButton>
          ))}
          <TabButton on={tab === "proba"} onClick={() => show("proba")}>
            Próba
          </TabButton>
          <TabButton on={tab === "historia"} onClick={() => show("historia")}>
            Historia
          </TabButton>
        </nav>

        <Problems.Provider value={problems}>
          {tab === "tkaniny" && (
            <Fabrics key={focus.asked} focus={focus.path} draft={draft} payload={payload} />
          )}
          {tab === "kolekcje" && <Collections draft={draft} payload={payload} />}
          {tab === "kolory" && <Colours draft={draft} payload={payload} />}
          {tab === "tla" && (
            <Backdrops key={focus.asked} focus={focus.path} draft={draft} payload={payload} />
          )}
          {tab === "sceny" && <Scenes key={focus.asked} focus={focus.path} draft={draft} payload={payload} />}
          {tab === "meli" && <MeliPalette draft={draft} payload={payload} />}
          {tab === "modele" && <Models draft={draft} payload={payload} />}
          {tab === "proba" && <TestRender draft={draft} state={state} payload={payload} />}
          {tab === "historia" && <History draft={draft} onRestored={setUndo} />}
        </Problems.Provider>
      </main>
      <SaveBar
        draft={draft}
        state={state}
        onTry={tab === "proba" ? undefined : () => show("proba")}
        onPublish={() =>
          draft
            .save()
            .then(() => setPublishing(true))
            .catch(() => undefined)
        }
      />
      {publishing && (
        <Publish
          draft={draft}
          state={state}
          onClose={() => setPublishing(false)}
          onShow={goTo}
          onPublished={(done) => {
            setPublishing(false);
            setUndo(done);
          }}
        />
      )}
    </div>
  );
}

function TabButton(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (props.on) button.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.on]);
  return (
    <button
      ref={button}
      type="button"
      className={props.on ? "on" : ""}
      aria-current={props.on ? "page" : undefined}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function DraftPanel({ draft, state }: { draft: Draft; state: CatalogueState }) {
  const [asking, setAsking] = useState(false);
  const toast = useToast();
  const info = state.draft;
  return (
    <section className="repo-panel" aria-label="Stan katalogu">
      <div>
        <div className="repo-title">
          Szkic{" "}
          {info ? (
            <span className="repo-pill warn">nieopublikowany</span>
          ) : (
            <span className="repo-pill ok">brak zmian</span>
          )}
        </div>
        <div className="repo-body">
          {info ? (
            <>
              {plural(state.changes.length, "zmiana", "zmiany", "zmian")}. Ostatni zapis: {info.author},{" "}
              {dateTime(info.updated_at)}. Szkic jest wspólny dla wszystkich administratorów.
              {!info.from_current &&
                " Uwaga: po rozpoczęciu szkicu ktoś zmienił opublikowaną wersję — sprawdź listę zmian przed publikacją."}
            </>
          ) : (
            "Pierwsza zmiana na tej stronie utworzy szkic. Aplikacja używa opublikowanej wersji, dopóki szkicu nie opublikujesz."
          )}
        </div>
      </div>
      <div className="repo-actions">
        <a
          className="admin-button secondary"
          href="/api/catalogue/export"
          download
          title="ZIP z opublikowanym katalogiem: catalog.json, palette.json i zdjęcia"
        >
          Pobierz kopię
        </a>
        {info && (
          <button type="button" className="admin-button secondary danger" onClick={() => setAsking(true)}>
            Odrzuć zmiany
          </button>
        )}
      </div>
      {asking && (
        <Confirm
          title="Odrzucić wszystkie zmiany?"
          text="Szkic zniknie, także zmiany innych administratorów. Opublikowany katalog zostaje bez zmian."
          yes="Odrzuć zmiany"
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            draft
              .discard()
              .then(() => toast("Szkic odrzucony."))
              .catch((e: Error) => toast(e.message, "error"));
          }}
        />
      )}
    </section>
  );
}

function SaveBar(props: { draft: Draft; state: CatalogueState; onTry?: () => void; onPublish: () => void }) {
  const { draft, state } = props;
  const errors = state.problems.filter((p) => p.level === "error").length;
  let text = "Katalog jest opublikowany, szkic nie ma zmian.";
  let tone = "";
  if (draft.saving) [text, tone] = ["Zapisuję szkic…", "working"];
  else if (draft.dirty) [text, tone] = ["Masz niezapisane zmiany.", "working"];
  else if (errors) [text, tone] = [`Szkic zapisany. Do poprawy przed publikacją: ${errors}.`, "error"];
  else if (state.draft) [text, tone] = ["Szkic zapisany na serwerze.", "success"];
  return (
    <footer className="admin-savebar">
      {draft.error ? (
        <div className="save-message error" role="alert">
          {draft.error.message}{" "}
          {draft.conflict ? (
            <>
              <button type="button" onClick={() => draft.joinEdits().catch(() => undefined)}>
                Dołącz moje zmiany
              </button>{" "}
              <button type="button" onClick={() => draft.dropEdits()}>
                Wczytaj nowszą wersję
              </button>
            </>
          ) : (
            <button type="button" onClick={() => draft.save().catch(() => undefined)}>
              Zapisz ponownie
            </button>
          )}
        </div>
      ) : (
        <div className={`save-message ${tone}`} role="status">
          {text}
        </div>
      )}
      <div className="save-actions">
        {props.onTry && (
          <button
            type="button"
            className="admin-button secondary"
            disabled={!state.draft && !draft.dirty}
            onClick={props.onTry}
          >
            Wypróbuj
          </button>
        )}
        <button
          type="button"
          className="admin-button primary"
          disabled={(!state.draft && !draft.dirty) || draft.conflict}
          onClick={props.onPublish}
        >
          Zobacz zmiany i opublikuj
        </button>
      </div>
    </footer>
  );
}
