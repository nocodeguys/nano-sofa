import { useState } from "react";
import { BackdropProfile } from "./BackdropProfile";
import { AddEntry, changeAt, focused, useAdding, withoutAt } from "./entries";
import { HexField, ProblemBadge, RemoveButton, SectionIntro, TextField } from "./fields";
import { namedPicture, PicturePanel } from "./Pictures";
import type { Backdrop, Payload, Scene } from "./types";
import type { Draft } from "./useDraft";

const takenIds = (payload: Payload) =>
  [...payload.catalog.backdrops, ...payload.catalog.scenes].flatMap((e) => [
    e.id,
    ...((e.aliases as string[] | null | undefined) ?? []),
  ]);

interface ListProps {
  draft: Draft;
  payload: Payload;
  /** the problem to show, e.g. "backdrops/2/hex" */
  focus: string;
}

export function Backdrops({ draft, payload, focus }: ListProps) {
  const [open, setOpen] = useState(focused(focus, "backdrops", payload.catalog.backdrops));
  const adding = useAdding();
  const add = (id: string, name_pl: string) => {
    draft.list("backdrops", (old) => [...old, { id, name_pl, hex: "#F4F1EA", prompt_en: "", note_pl: "" }]);
    setOpen(id);
    adding.stop();
  };
  return (
    <section className="admin-list" aria-label="Tła">
      <SectionIntro
        title="Tła katalogowe"
        path="backdrops"
        action={
          <button type="button" className="admin-button secondary" onClick={adding.start}>
            + Dodaj tło
          </button>
        }
      >
        Studyjne cykloramy. Tło z ustawionym światłem katalogowym daje powtarzalne packshoty: światło i cień
        są stałe, a plansza i kolory pilnują odcienia.
      </SectionIntro>
      {payload.catalog.backdrops.map((backdrop, index) => (
        <BackdropCard
          key={index}
          backdrop={backdrop}
          path={`backdrops/${index}`}
          draft={draft}
          open={open === backdrop.id}
          onToggle={() => setOpen(open === backdrop.id ? null : backdrop.id)}
          onChange={(change) => draft.list("backdrops", (old) => changeAt(old, index, change))}
          onRemove={() => draft.list("backdrops", (old) => withoutAt(old, index))}
        />
      ))}
      {adding.open && (
        <AddEntry
          title="Nowe tło"
          example="np. Piaskowa cyklorama"
          taken={takenIds(payload)}
          onAdd={add}
          onClose={adding.stop}
        />
      )}
    </section>
  );
}

interface CardProps<T> {
  path: string;
  draft: Draft;
  open: boolean;
  onToggle: () => void;
  onChange: (change: Partial<T>) => void;
  onRemove: () => void;
}

function Head(props: {
  entry: Backdrop | Scene;
  note: string | null | undefined;
  picture: string | null;
  path: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { entry } = props;
  const look = props.picture
    ? { backgroundImage: `url("${props.picture}")` }
    : { background: entry.preview || (entry.hex as string | undefined) || undefined };
  return (
    <button className="material-head" type="button" aria-expanded={props.open} onClick={props.onToggle}>
      <span className="material-mini" style={look} />
      <span className="material-name">
        <strong>{entry.name_pl || entry.id}</strong>
        <span>{props.note}</span>
        <ProblemBadge path={props.path} />
      </span>
      <code>{entry.id}</code>
      <span className="material-caret">{props.open ? "−" : "+"}</span>
    </button>
  );
}

function BackdropCard(props: CardProps<Backdrop> & { backdrop: Backdrop }) {
  const { backdrop, path, draft, open, onChange } = props;
  const plate = namedPicture(draft.state?.files ?? {}, backdrop.plate);
  return (
    <article className={`material-card${open ? " open" : ""}`} aria-label={backdrop.name_pl}>
      <Head
        entry={backdrop}
        note={backdrop.note_pl}
        picture={null}
        path={path}
        open={open}
        onToggle={props.onToggle}
      />
      {open && (
        <div className="material-body">
          {!backdrop.transparent && (
            <div className="reference-stack">
              <PicturePanel
                draft={draft}
                area="backdrops"
                id={backdrop.id}
                slot="plate"
                url={plate}
                title="Plansza referencyjna"
                description="Zdjęcie pustego tła. Model bierze z niej ton i gradient ścian. Działa tylko z włączonym światłem katalogowym, a zbliżenia jej nie dostają."
                alt={`Plansza ${backdrop.name_pl}`}
              />
            </div>
          )}
          <div className="admin-grid">
            <TextField
              label="Nazwa w panelu"
              path={`${path}/name_pl`}
              value={backdrop.name_pl}
              onChange={(name_pl) => onChange({ name_pl })}
            />
            <HexField
              label="HEX"
              hint="Zmieniasz odcień? Wpisz go też w opisie dla modelu."
              path={`${path}/hex`}
              value={backdrop.hex}
              onChange={(hex) => onChange({ hex, preview: null })}
            />
            <TextField
              wide
              label="Krótki opis"
              path={`${path}/note_pl`}
              value={backdrop.note_pl}
              onChange={(note_pl) => onChange({ note_pl })}
            />
            <TextField
              wide
              rows={9}
              label="Opis tła dla modelu (EN)"
              hint="Opisz ściany, podłogę, gradient i cień. Kolor podaj jako HEX."
              path={`${path}/prompt_en`}
              value={backdrop.prompt_en}
              onChange={(prompt_en) => onChange({ prompt_en })}
            />
          </div>
          {!backdrop.transparent && <BackdropProfile backdrop={backdrop} path={path} onChange={onChange} />}
          <RemoveButton
            label="Usuń tło"
            name={backdrop.name_pl}
            blocked={
              backdrop.id === "ivory"
                ? "Tego tła nie można usunąć: silnik używa go, gdy zlecenie nie podaje innego."
                : undefined
            }
            onRemove={props.onRemove}
          />
        </div>
      )}
    </article>
  );
}

export function Scenes({ draft, payload, focus }: ListProps) {
  const [open, setOpen] = useState(focused(focus, "scenes", payload.catalog.scenes));
  const adding = useAdding();
  const add = (id: string, name_pl: string) => {
    draft.list("scenes", (old) => [...old, { id, name_pl, prop_pl: "", prompt_en: "" }]);
    setOpen(id);
    adding.stop();
  };
  return (
    <section className="admin-list" aria-label="Sceny">
      <SectionIntro
        title="Sceny"
        path="scenes"
        action={
          <button type="button" className="admin-button secondary" onClick={adding.start}>
            + Dodaj scenę
          </button>
        }
      >
        Wnętrza do zdjęć aranżacyjnych. Model dostaje opis sceny; zdjęcie jest tylko podglądem dla ludzi.
      </SectionIntro>
      {payload.catalog.scenes.map((scene, index) => (
        <SceneCard
          key={index}
          scene={scene}
          path={`scenes/${index}`}
          draft={draft}
          open={open === scene.id}
          onToggle={() => setOpen(open === scene.id ? null : scene.id)}
          onChange={(change) => draft.list("scenes", (old) => changeAt(old, index, change))}
          onRemove={() => draft.list("scenes", (old) => withoutAt(old, index))}
        />
      ))}
      {adding.open && (
        <AddEntry
          title="Nowa scena"
          example="np. Sypialnia prowansalska"
          taken={takenIds(payload)}
          onAdd={add}
          onClose={adding.stop}
        />
      )}
    </section>
  );
}

function SceneCard(props: CardProps<Scene> & { scene: Scene }) {
  const { scene, path, draft, open, onChange } = props;
  const picture = namedPicture(draft.state?.files ?? {}, scene.photo);
  return (
    <article className={`material-card${open ? " open" : ""}`} aria-label={scene.name_pl}>
      <Head
        entry={scene}
        note={scene.prop_pl}
        picture={picture}
        path={path}
        open={open}
        onToggle={props.onToggle}
      />
      {open && (
        <div className="material-body">
          <div className="reference-stack">
            <PicturePanel
              draft={draft}
              area="scenes"
              id={scene.id}
              slot="photo"
              url={picture}
              title="Zdjęcie podglądu"
              description="Pomaga wybrać scenę. Nie trafia do modelu, więc nie zmienia renderów."
              alt={`Podgląd sceny ${scene.name_pl}`}
            />
          </div>
          <div className="admin-grid">
            <TextField
              label="Nazwa w panelu"
              path={`${path}/name_pl`}
              value={scene.name_pl}
              onChange={(name_pl) => onChange({ name_pl })}
            />
            <TextField
              label="Krótki opis"
              path={`${path}/prop_pl`}
              value={scene.prop_pl}
              onChange={(prop_pl) => onChange({ prop_pl })}
            />
            <TextField
              wide
              rows={5}
              label="Opis sceny dla modelu (EN)"
              hint="Np. a scandinavian living room with light oak floors, white walls, and indoor plants"
              path={`${path}/prompt_en`}
              value={scene.prompt_en}
              onChange={(prompt_en) => onChange({ prompt_en })}
            />
          </div>
          <RemoveButton label="Usuń scenę" name={scene.name_pl} onRemove={props.onRemove} />
        </div>
      )}
    </article>
  );
}
