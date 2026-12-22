/* Meli: the wood of one bed in another colour, nothing else. One open photo = one
   batch, every colour tried = a new item in it. */
import { useState } from "react";
import { Link } from "react-router";
import type { Batch, JobItem } from "@/api/types";
import { progress } from "@/lib/batch";
import { money, plural, stem } from "@/lib/format";
import { usePhotoBatch } from "@/lib/usePhotoBatch";
import { ErrorBox, PageIntro, Section, Spinner } from "@/ui/bits";
import { FormProblem } from "@/ui/FormProblem";
import { PausedNote } from "@/ui/PausedNote";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { RecentBatches } from "@/ui/RecentBatches";
import { useToast } from "@/ui/Toast";
import { FormFoot, Workspace } from "@/ui/Workspace";
import { Stage } from "./Stage";
import { ColourSection, coverageLabel } from "./shared/ColourSection";
import { type MeliForm, missingColour, recolorFields, sampleIds } from "./shared/form";
import { ModelSection } from "./shared/ModelSection";
import { useMeli } from "./shared/useMeli";

const savedForm = (batch: Batch) => batch.items.at(-1)?.params.form as Partial<MeliForm> | undefined;

export default function MeliPage() {
  const open = usePhotoBatch("/meli", "meli");
  const { batch, photo } = open;
  const meli = useMeli("meli", batch, savedForm);
  const { form, change, choice } = meli;
  const [error, setError] = useState<Error | null>(null);
  const toast = useToast();

  function send() {
    const why = photo ? missingColour(form, choice) : "Wgraj zdjęcie łóżka (sekcja 01).";
    if (why || !photo) return setError(new Error(why ?? ""));
    setError(null);
    const entry: JobItem = {
      action: "meli.recolor",
      key: "render",
      name: choice.colourLabel,
      upload_id: photo.id,
      params: { form },
      fields: recolorFields(form, choice),
      files: [
        { field: "base", upload: photo.id },
        ...sampleIds(form, choice).map((id) => ({ field: "references", upload: id })),
      ],
    };
    open.add(entry, form.product.trim() || stem(photo.name)).catch(setError);
  }

  const waiting = batch ? progress(batch).open : 0;
  const price = meli.price(choice.resolution);
  return (
    <Workspace
      stage={
        open.loading ? (
          <Spinner page />
        ) : (
          <Stage
            photo={photo}
            product={form.product}
            items={batch?.items ?? []}
            shown={open.shown}
            view={open.view}
            show={open.show}
            onRetry={(item) => open.actions.retry([item]).catch((e: Error) => toast(e.message, "error"))}
          />
        )
      }
    >
      <PageIntro
        eyebrow={
          <>
            Lab · Meli · <Link to="/">← wróć do zdjęć</Link>
          </>
        }
      >
        Zmiana koloru drewna na zdjęciu łóżka z litego drewna. Zmienia się wyłącznie drewno łóżka — kadr,
        światło, tło, pościel i wszystkie detale zostają jak na zdjęciu źródłowym.
      </PageIntro>
      <ErrorBox error={meli.configError} onRetry={meli.reloadConfig} />
      <ErrorBox error={open.problem} />
      {batch && <PausedNote batch={batch} onResume={open.actions.resume} />}
      <FormProblem error={error} />

      <Section
        num="01"
        title="Zdjęcie łóżka"
        summary={photo ? `${photo.width}×${photo.height}` : "wymagane"}
        help="Zdjęcie, na którym zmieni się tylko kolor drewna. Proporcje wyniku dobieramy do zdjęcia."
      >
        <PhotoPicker
          photo={photo}
          onPhoto={(next) => {
            setError(null);
            open.choose(next);
          }}
          title="Upuść zdjęcie łóżka tutaj"
          testId="photo"
        />
        <label className="field-lbl meli-gap" htmlFor="meli-product">
          model produktu
        </label>
        <input
          id="meli-product"
          className="input"
          placeholder="np. Meli 160"
          value={form.product}
          maxLength={80}
          onChange={(e) => change({ product: e.target.value })}
        />
        <div className="hint">zapisywany w metadanych i nazwie pobranego pliku — nie wpływa na prompt</div>
      </Section>
      <ColourSection num="02" meli={meli} />
      <ModelSection num="03" meli={meli} />
      <RecentBatches
        num="04"
        title="Ostatnie zdjęcia"
        kind="meli"
        page="/meli"
        openId={batch?.id ?? null}
        about={(b) => plural(b.item_count, "kolor", "kolory", "kolorów")}
      />

      <FormFoot
        lead={waiting ? `W toku: ${plural(waiting, "kolor", "kolory", "kolorów")}` : "Gotowe do generowania"}
        meta={[
          choice.model?.label,
          `${choice.colourLabel || "brak koloru"}, ${coverageLabel(meli)}`,
          batch && `to zdjęcie razem ${money(batch.cost)}`,
        ]}
        action={{
          label: open.sending ? "Wysyłam…" : "Zmień kolor drewna",
          cost: price ? `~${money(price)}` : undefined,
          onClick: send,
          disabled: open.sending,
        }}
      />
    </Workspace>
  );
}
