/* Editorial: a picture from a description, without a photo of the product. */
import { Link } from "react-router";
import { useAppConfig, useEngine, useSystem } from "@/api/hooks";
import type { EngineConfig } from "@/api/types";
import { downloadUrl } from "@/lib/batch";
import { fileSlug, money } from "@/lib/format";
import { engineProblem } from "@/lib/models";
import { EDITORIAL_STYLES } from "@/lib/options";
import type { Change } from "@/lib/useBatchForm";
import { useKept } from "@/lib/useKept";
import { sameSettings, shortTitle, useRenderPage } from "@/lib/useRenderPage";
import { ErrorBox, PageIntro, Section, Spinner } from "@/ui/bits";
import { OutputImage } from "@/ui/OutputImage";
import { RenderStage } from "@/ui/RenderStage";
import { FormFoot, Workspace } from "@/ui/Workspace";
import { ArtDirection } from "./ArtDirection";
import { type EditorialForm, EMPTY, fitToModel, frameStyle, moodboardLimit, toJob } from "./form";
import { ModelAndFormat } from "./ModelAndFormat";
import { Moodboard } from "./Moodboard";
import "./editorial.css";

export default function EditorialPage() {
  const system = useSystem().data;
  const app = useAppConfig();
  const engine = useEngine<EngineConfig>("config");
  const page = useRenderPage("editorial", "/editorial");
  const shown = page.batch?.settings.form as EditorialForm | undefined;
  // an open picture shows what it was made with, until the person changes something
  const [touched, setTouched] = useKept<EditorialForm | null>("editorial", null);
  const saved = { ...EMPTY, ...(touched ?? shown) };

  const models = engine.data?.editorial_models ?? [];
  const wanted = saved.model || app.data?.default_models.editorial;
  const model = models.find((m) => m.id === wanted) ?? models[0];
  const form = fitToModel(saved, model);
  const change: Change<EditorialForm> = (part) =>
    setTouched((old) => {
      const now = { ...EMPTY, ...(old ?? shown) };
      return { ...now, ...(typeof part === "function" ? part(now) : part) };
    });

  const style = EDITORIAL_STYLES.find((s) => s.id === form.style);
  const problem = (model && engineProblem(model.engine, system)) || "";
  const tooShort = form.prompt.trim().length < 3;
  const busy = page.sending || page.working;
  const price = model?.engine === "gemini" ? model.pricing[form.res] : undefined;

  const stage = (
    <RenderStage
      page={page}
      onReuse={shown && !sameSettings(shown, form) ? () => setTouched({ ...EMPTY, ...shown }) : undefined}
      frame={frameStyle((page.id && shown?.aspect) || form.aspect)}
      empty={
        <>
          Twój kadr pojawi się tutaj.
          <div className="frame-note">Opisz zdjęcie po prawej i naciśnij „Generuj kadr”.</div>
        </>
      }
      doing="Komponuję kadr…"
      note={shown && `${shown.model} · ${shown.aspect} · ${shown.res}`}
      picture={(result) => <OutputImage src={result.image_url ?? ""} alt="wygenerowany kadr" />}
      meta={(result, step) => (
        <>
          <a
            className="ed-dl"
            href={downloadUrl(
              result.image_url ?? "",
              `${fileSlug("editorial", page.batch?.title)}.${extension(result.image_url)}`,
            )}
          >
            ⭳ Pobierz {extension(result.image_url).toUpperCase()}
          </a>
          <span>
            {[
              step.model,
              result.resolution,
              result.quality as string,
              shown?.aspect,
              `≈ ${money(step.cost)}`,
              result.elapsed_ms && `${Math.round(result.elapsed_ms / 100) / 10} s`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {result.warning && <span role="note">{result.warning}</span>}
        </>
      )}
    />
  );

  return (
    <Workspace stage={stage}>
      <PageIntro
        eyebrow={
          <>
            Lab · editorial · <Link to="/">← wróć do zdjęć</Link>
          </>
        }
      >
        Kadr od zera, bez zdjęcia bazowego: okładka, hero na stronę, kampania. Opisujesz, model komponuje;
        pickery sceny, światła i palety trzymają spójność z marką, a wybrana tkanina dokłada swoje referencje.
      </PageIntro>
      <ErrorBox error={app.error ?? engine.error} />
      <ErrorBox error={page.sendError} />
      {!app.data || !engine.data ? (
        (app.isPending || engine.isPending) && <Spinner />
      ) : (
        <div className="one-form">
          <Section
            num="01"
            title="Brief"
            help="Opisz, co ma być na zdjęciu — scena, nastrój, bohater kadru. Twój opis prowadzi; pickery niżej tylko doprecyzowują."
          >
            <textarea
              className="input"
              rows={5}
              aria-label="Opis zdjęcia"
              placeholder="np. Przytulna sypialnia o świcie, tapicerowane łóżko z baldachimem z lnu, poranna mgła za oknem, minimalistyczna kompozycja z dużą ilością spokojnej przestrzeni…"
              value={form.prompt}
              onChange={(e) => change({ prompt: e.target.value })}
            />
            <div className="field-lbl">styl / przeznaczenie</div>
            <div className="ed-style">
              {EDITORIAL_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={form.style === s.id}
                  className={form.style === s.id ? "on" : ""}
                  onClick={() => change({ style: s.id })}
                >
                  <div className="nm">{s.name}</div>
                  <div className="pr">{s.prop}</div>
                </button>
              ))}
            </div>
            <Moodboard
              photos={form.refs}
              limit={moodboardLimit(model)}
              onAdd={(photo) =>
                change((now) => ({ refs: [...now.refs.filter((r) => r.id !== photo.id), photo] }))
              }
              onRemove={(id) => change((now) => ({ refs: now.refs.filter((r) => r.id !== id) }))}
            />
            {form.mat && model && (
              <div className="hint">
                wybrana tkanina dokłada komplet referencji materiału (makro, ujęcia boczne, zachowanie,
                aplikacja — ile jest w Katalogu){form.color ? " i plamkę dokładnego koloru" : ""};{" "}
                {model.label.split(" · ")[0]} zmieści łącznie {model.max_refs} obraz(ów)
              </div>
            )}
          </Section>
          <ModelAndFormat form={form} models={models} model={model} system={system} onChange={change} />
          <ArtDirection form={form} catalog={app.data.catalog} onChange={change} />
          <FormFoot
            lead={
              busy
                ? "Komponuję…"
                : problem || (tooShort ? "Opisz, co ma być na zdjęciu" : "Gotowe do generowania")
            }
            meta={[
              model?.short,
              [form.aspect, form.res, form.quality].filter(Boolean).join(" · "),
              style?.name,
            ]}
            action={{
              label: busy ? "Generuję…" : "Generuj kadr",
              cost: price ? money(price) : undefined,
              disabled: busy || tooShort || !!problem || !model,
              onClick: () => page.send(shortTitle(form.prompt), toJob(form), { form }),
            }}
          />
        </div>
      )}
    </Workspace>
  );
}

function extension(url = ""): string {
  return url.split(".").pop() || "jpg";
}
