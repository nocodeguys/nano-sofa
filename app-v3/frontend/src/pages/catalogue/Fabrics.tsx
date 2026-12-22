import { useState } from "react";
import { plural } from "@/lib/format";
import { AddEntry, changeAt, focused, useAdding, withoutAt } from "./entries";
import { ProblemBadge, RemoveButton, SectionIntro, SelectField, TextField } from "./fields";
import { PREVIEWS } from "./options";
import { PicturePanel, pictureUrl } from "./Pictures";
import type { Material, Payload } from "./types";
import type { Draft } from "./useDraft";

const VIEWS = [
  {
    role: "macro",
    ending: "",
    title: "Wzorzec faktury",
    description:
      "Makro lub płaska próbka. Model kopiuje z niej mikrosplot i skalę, bez koloru i geometrii. Zdjęcia są zapisywane jako JPEG do 2048 px.",
  },
  {
    role: "left",
    ending: "-left",
    title: "Widok pod kątem — lewa strona",
    description:
      "Płaska próbka oglądana z lewej. Razem z prawym kątem pokazuje kierunkowy połysk i relief włókien.",
  },
  {
    role: "right",
    ending: "-right",
    title: "Widok pod kątem — prawa strona",
    description:
      "Płaska próbka oglądana z prawej. Model porównuje oba kąty zamiast kopiować jedno ustawienie światła.",
  },
  {
    role: "behavior",
    ending: "-behavior",
    title: "Zagięcie / zachowanie materiału",
    description:
      "Próbka na krzywiźnie lub zagnieceniu. Pokazuje zmianę włosa, mikrocienie i zachowanie skali splotu na załamaniu.",
  },
  {
    role: "application",
    ending: "-application",
    title: "Materiał na meblu / konkurencja",
    description:
      "Zdjęcie pełnego mebla pokazujące wygląd tkaniny z dystansu. Model nie może kopiować bryły, szwów, pikowania, wnętrza ani stylizacji.",
  },
];

const PREVIEW_HINT =
  "Wygląd próbki w aplikacji. „Bouclé” i „sztruks” dodają też do opisu dla modelu słowa o pętelkach i prążkach.";

export function Fabrics({ draft, payload, focus }: { draft: Draft; payload: Payload; focus: string }) {
  const fabrics = payload.catalog.materials;
  const [open, setOpen] = useState<string | null>(focused(focus, "materials", fabrics) ?? "boucle");
  const [preview, setPreview] = useState("weave");
  const adding = useAdding();
  const add = (id: string, name: string) => {
    const fabric: Material = {
      id,
      name_pl: name,
      prop_pl: "",
      finish_pl: "matowy",
      tex: preview,
      noun_en: "",
      texture_en: "",
      avoid_en: [],
    };
    draft.list("materials", (old) => [...old, fabric]);
    setOpen(id);
    adding.stop();
  };
  return (
    <section className="admin-list" aria-label="Tkaniny">
      <SectionIntro
        title="Tkaniny"
        path="materials"
        action={
          <button type="button" className="admin-button secondary" onClick={adding.start}>
            + Dodaj tkaninę
          </button>
        }
      >
        Opisy i zdjęcia wzorcowe są razem. Nowa tkanina działa od razu po publikacji, na wszystkich stronach.
      </SectionIntro>
      {fabrics.map((fabric, index) => (
        <FabricCard
          key={index}
          fabric={fabric}
          path={`materials/${index}`}
          draft={draft}
          open={open === fabric.id}
          onToggle={() => setOpen(open === fabric.id ? null : fabric.id)}
          usedBy={payload.catalog.collections.filter((c) => c.material === fabric.id).map((c) => c.name_pl)}
          onChange={(change) => draft.list("materials", (old) => changeAt(old, index, change))}
          onRemove={() => draft.list("materials", (old) => withoutAt(old, index))}
        />
      ))}
      {adding.open && (
        <AddEntry
          title="Nowa tkanina"
          example="np. Valetta"
          taken={fabrics.map((f) => f.id)}
          onAdd={add}
          onClose={adding.stop}
        >
          <SelectField
            wide
            label="Typ podglądu"
            hint={PREVIEW_HINT}
            path=""
            value={preview}
            options={PREVIEWS}
            onChange={setPreview}
          />
        </AddEntry>
      )}
    </section>
  );
}

function FabricCard(props: {
  fabric: Material;
  path: string;
  draft: Draft;
  open: boolean;
  usedBy: string[];
  onToggle: () => void;
  onChange: (change: Partial<Material>) => void;
  onRemove: () => void;
}) {
  const { fabric, path, draft, open, onChange } = props;
  const files = draft.state?.files ?? {};
  const pictures = VIEWS.map((view) => pictureUrl(files, "materials", fabric.id + view.ending));
  const count = pictures.filter(Boolean).length;
  const facts = [
    fabric.prop_pl,
    fabric.finish_pl,
    count ? plural(count, "zdjęcie", "zdjęcia", "zdjęć") : "bez zdjęć — tylko opis",
  ];
  const blocked = props.usedBy.length
    ? `Używa jej kolekcja: ${props.usedBy.join(", ")}. Najpierw zmień tam tkaninę albo usuń kolekcję.`
    : fabric.id === "boucle"
      ? "Tej tkaniny nie można usunąć: silnik używa jej, gdy zlecenie nie podaje innej."
      : undefined;
  return (
    <article className={`material-card${open ? " open" : ""}`} aria-label={fabric.name_pl}>
      <button className="material-head" type="button" aria-expanded={open} onClick={props.onToggle}>
        <span className="material-mini">
          <span className={`fabric-overlay ${fabric.tex}`} />
        </span>
        <span className="material-name">
          <strong>{fabric.name_pl || fabric.id}</strong>
          <span>{facts.filter(Boolean).join(" · ")}</span>
          <ProblemBadge path={path} />
        </span>
        <code>{fabric.id}</code>
        <span className="material-caret">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="material-body">
          <div className="reference-stack">
            {VIEWS.map((view, i) => (
              <PicturePanel
                key={view.role}
                draft={draft}
                area="materials"
                id={fabric.id}
                slot={view.role}
                url={pictures[i] ?? null}
                title={view.title}
                description={view.description}
                alt={`${view.title} — ${fabric.name_pl}`}
              />
            ))}
          </div>
          <div className="admin-grid">
            <TextField
              label="Nazwa w panelu"
              path={`${path}/name_pl`}
              value={fabric.name_pl}
              onChange={(name_pl) => onChange({ name_pl })}
            />
            <TextField
              label="Krótki opis"
              path={`${path}/prop_pl`}
              value={fabric.prop_pl}
              onChange={(prop_pl) => onChange({ prop_pl })}
            />
            <TextField
              label="Wykończenie"
              path={`${path}/finish_pl`}
              value={fabric.finish_pl}
              onChange={(finish_pl) => onChange({ finish_pl })}
            />
            <SelectField
              label="Typ podglądu"
              hint={PREVIEW_HINT}
              path={`${path}/tex`}
              value={fabric.tex}
              options={PREVIEWS}
              onChange={(tex) => onChange({ tex })}
            />
            <TextField
              wide
              label="Nazwa dla modelu (EN)"
              hint="To krótkie określenie ma duży wpływ na interpretację materiału. Musi mówić o tej samej tkaninie co opis faktury."
              path={`${path}/noun_en`}
              value={fabric.noun_en}
              onChange={(noun_en) => onChange({ noun_en })}
            />
            <TextField
              wide
              rows={7}
              label="Opis faktury dla modelu (EN)"
              hint="Opisz skalę splotu, relief, włókna, matowość i zachowanie światła."
              path={`${path}/texture_en`}
              value={fabric.texture_en}
              onChange={(texture_en) => onChange({ texture_en })}
            />
            <TextField
              wide
              rows={4}
              label="Czego model ma unikać (EN)"
              hint="Jedno wykluczenie w każdym wierszu."
              path={`${path}/avoid_en`}
              value={(fabric.avoid_en ?? []).join("\n")}
              onChange={(text) => onChange({ avoid_en: text ? text.split("\n") : [] })}
            />
          </div>
          <RemoveButton
            label="Usuń tkaninę"
            name={fabric.name_pl}
            blocked={blocked}
            onRemove={props.onRemove}
          />
        </div>
      )}
    </article>
  );
}
