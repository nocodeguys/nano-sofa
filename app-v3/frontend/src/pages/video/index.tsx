/* Wideo: a film from a description, with an optional first frame. */
import { Link } from "react-router";
import { useEngine, useSystem } from "@/api/hooks";
import { downloadUrl } from "@/lib/batch";
import { fileSlug, money } from "@/lib/format";
import { engineProblem } from "@/lib/models";
import { useKept } from "@/lib/useKept";
import { sameSettings, shortTitle, useRenderPage } from "@/lib/useRenderPage";
import { ErrorBox, PageIntro, Spinner } from "@/ui/bits";
import { Film } from "@/ui/OutputImage";
import { RenderStage } from "@/ui/RenderStage";
import { FormFoot, Workspace } from "@/ui/Workspace";
import {
  choose,
  EMPTY,
  fitToModel,
  formatLabel,
  priceLabel,
  toJob,
  type VideoForm,
  type VideoModels,
} from "./form";
import { VideoSections } from "./VideoSections";

export default function VideoPage() {
  const system = useSystem().data;
  const catalogue = useEngine<VideoModels>("video-models");
  const page = useRenderPage("video", "/video");
  const shown = page.batch?.settings.form as VideoForm | undefined;
  // an open picture shows what it was made with, until the person changes something
  const [touched, setTouched] = useKept<VideoForm | null>("video", null);
  const saved = { ...EMPTY, ...(touched ?? shown) };

  const models = catalogue.data?.models ?? [];
  const wanted = saved.model || catalogue.data?.default_model;
  const model = models.find((m) => m.id === wanted) ?? models[0];
  const form = fitToModel(saved, model);

  const shownModel = models.find((m) => m.id === shown?.model);
  const problem = engineProblem("gemini", system);
  const busy = page.sending || page.working;
  const empty = !form.prompt.trim();
  const tall = ((page.id && shown?.aspect) || form.aspect) === "9:16";

  const stage = (
    <RenderStage
      page={page}
      onReuse={shown && !sameSettings(shown, form) ? () => setTouched({ ...EMPTY, ...shown }) : undefined}
      frame={
        tall
          ? { aspectRatio: "9 / 16", width: "min(72%, 360px)" }
          : { aspectRatio: "16 / 9", width: "min(92%, 620px)" }
      }
      empty={
        <>
          Twój film pojawi się tutaj.
          <div className="frame-note">Opisz scenę po prawej i naciśnij „Generuj wideo”.</div>
        </>
      }
      doing="Renderuję wideo…"
      note={
        <>
          zwykle 1–3 min, czasem do 10
          {shown && (
            <>
              <br />
              {shownModel?.label} · {formatLabel(shown, shownModel)}
            </>
          )}
        </>
      }
      picture={(result) => <Film src={result.video_url ?? ""} autoPlay />}
      meta={(result, step) => (
        <>
          <a
            className="ed-dl"
            href={downloadUrl(result.video_url ?? "", `${fileSlug("wideo", page.batch?.title)}.mp4`)}
          >
            ⭳ Pobierz mp4
          </a>
          <span>
            {[
              result.model,
              result.resolution,
              result.aspect,
              result.duration && `${result.duration} s`,
              result.audio ? "z dźwiękiem" : "bez dźwięku",
              `≈ ${money(step.cost)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </>
      )}
    />
  );

  return (
    <Workspace stage={stage}>
      <PageIntro
        eyebrow={
          <>
            Wideo · Veo · <Link to="/">← wróć do zdjęć</Link>
          </>
        }
      >
        Wideo z opisu tekstowego: dowolny prompt, bez odnoszenia się do sofy czy łóżka. Modele Google Veo,
        natywny dźwięk, do 4K.
      </PageIntro>
      <ErrorBox error={catalogue.error} />
      <ErrorBox error={page.sendError} />
      {catalogue.isPending && <Spinner />}
      {catalogue.data && (
        <div className="one-form">
          <VideoSections
            form={form}
            models={models}
            model={model}
            hd={catalogue.data.hd}
            onChange={(part) =>
              setTouched((old) =>
                choose(
                  fitToModel({ ...EMPTY, ...(old ?? shown) }, model),
                  part,
                  (catalogue.data as VideoModels).hd,
                ),
              )
            }
          />
          <FormFoot
            lead={busy ? "Renderuję…" : problem || (empty ? "Opisz scenę filmu" : "Gotowe do generowania")}
            meta={[model?.label, formatLabel(form, model), model?.audio ? "audio" : "bez audio"]}
            action={{
              label: busy ? "Generuję…" : "Generuj wideo",
              cost: priceLabel(form, model),
              disabled: busy || empty || !!problem || !model,
              onClick: () => page.send(shortTitle(form.prompt), toJob(form), { form }),
            }}
          />
        </div>
      )}
    </Workspace>
  );
}
