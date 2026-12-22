/* Retusz: edits of one finished photo. Colour and fabric inside a mask, the product
   without its background, a bigger size. One open photo = one batch. */
import { useState } from "react";
import { Link } from "react-router";
import { useAppConfig, useEngine } from "@/api/hooks";
import type { Batch, JobItem, Upload } from "@/api/types";
import { progress } from "@/lib/batch";
import { money, plural, stem } from "@/lib/format";
import { useBatchForm } from "@/lib/useBatchForm";
import { usePhotoBatch } from "@/lib/usePhotoBatch";
import { Choice, ErrorBox, PageIntro, Section, Spinner } from "@/ui/bits";
import { FormProblem } from "@/ui/FormProblem";
import { PausedNote } from "@/ui/PausedNote";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { RecentBatches } from "@/ui/RecentBatches";
import { useToast } from "@/ui/Toast";
import { FormFoot, Workspace } from "@/ui/Workspace";
import { EditSection } from "./EditSection";
import {
  EMPTY_FORM,
  editJob,
  editSize,
  MODES,
  maskJob,
  maskOf,
  missing,
  type RetuszConfig,
  type RetuszForm,
} from "./form";
import "./retusz.css";
import { Stage } from "./Stage";

const PRODUCTS = [
  { value: "sofa", label: "sofa" },
  { value: "bed", label: "łóżko" },
  { value: "chair", label: "fotel" },
];

/** The form of the last edit; a mask of another photo must not stay. */
function savedForm(batch: Batch): Partial<RetuszForm> {
  return { ownMask: null, ...(batch.items.at(-1)?.params.form as Partial<RetuszForm> | undefined) };
}

export default function RetuszPage() {
  const open = usePhotoBatch("/retusz", "retusz");
  const { batch, photo } = open;
  const [form, change] = useBatchForm("nano-retusz", EMPTY_FORM, batch, savedForm);
  const config = useEngine<RetuszConfig>("retusz/config");
  const catalogue = useAppConfig();
  const [error, setError] = useState<Error | null>(null);
  const toast = useToast();

  const models = config.data?.models ?? [];
  const model =
    models.find((m) => m.id === form.model) ?? models.find((m) => m.id === config.data?.default_model);
  const price = (size: string) => model?.prices[size];
  const colours = (catalogue.data?.catalog.color_index ?? []).filter((c) => c.fabric !== false);
  const materials = catalogue.data?.catalog.materials ?? [];
  const items = batch?.items ?? [];
  const mask = maskOf(form, items);
  const ready = { ...form, model: model?.id ?? form.model };

  function choosePhoto(next: Upload | null) {
    setError(null);
    change({ ownMask: null });
    open.choose(next);
  }

  function send(why: string | null, entry: (of: Upload) => JobItem) {
    if (why || !photo) return setError(new Error(why ?? "Wgraj zdjęcie (sekcja 01)."));
    setError(null);
    open.add(entry(photo), form.name.trim() || stem(photo.name)).catch(setError);
  }
  const makeMask = () => {
    change({ ownMask: null });
    send(photo ? null : "Wgraj zdjęcie (sekcja 01).", (of) => maskJob({ ...ready, ownMask: null }, of));
  };
  const edit = () =>
    send(missing(form, photo, mask), (of) =>
      editJob(
        ready,
        of,
        mask,
        colours.find((c) => c.id === form.colourId),
      ),
    );

  const verb = MODES.find((m) => m.value === form.mode)?.verb;
  const estimate = price(editSize(form, photo));
  const waiting = batch ? progress(batch).open : 0;

  return (
    <Workspace
      stage={
        open.loading ? (
          <Spinner page />
        ) : (
          <Stage
            form={form}
            photo={photo}
            items={items}
            shown={open.shown}
            view={open.view}
            show={open.show}
            mask={mask}
            materials={materials}
            modelName={(id) => models.find((m) => m.id === id)?.label ?? id}
            onRetry={(item) => open.actions.retry([item]).catch((e: Error) => toast(e.message, "error"))}
          />
        )
      }
    >
      <PageIntro
        eyebrow={
          <>
            Lab · Retusz · Nano Banana 3 · <Link to="/">← wróć do zdjęć</Link>
          </>
        }
      >
        Edycje gotowego zdjęcia na Nano Banana 3: zmiana koloru tylko w zaznaczonym obszarze (tło, nogi i
        cienie zostają bez zmian), packshot na przezroczystym tle i powiększenie do 8K.
      </PageIntro>

      <ErrorBox error={config.error} onRetry={() => config.refetch()} />
      <ErrorBox error={open.problem} />
      {config.data && models.length === 0 && (
        <ErrorBox error={new Error("Żaden model nie ma włączonego Retuszu (models.json, „retusz”).")} />
      )}
      {batch && <PausedNote batch={batch} onResume={open.actions.resume} />}
      <FormProblem error={error} />

      <div className="retusz-form">
        <Section num="01" title="Zdjęcie" summary={photo ? `${photo.width}×${photo.height}` : "wymagane"}>
          <PhotoPicker photo={photo} onPhoto={choosePhoto} title="Upuść zdjęcie tutaj" testId="photo" />
          <Choice
            label="co jest na zdjęciu"
            value={form.product}
            options={PRODUCTS}
            onChange={(product) => change({ product })}
          />
          <label className="field-lbl" htmlFor="retusz-name">
            nazwa produktu
          </label>
          <input
            id="retusz-name"
            className="input"
            placeholder="np. Aria 3"
            value={form.name}
            maxLength={80}
            onChange={(e) => change({ name: e.target.value })}
          />
          <div className="hint">do nazwy pobieranego pliku i listy ostatnich zdjęć</div>
        </Section>

        <EditSection
          form={form}
          change={change}
          photo={photo}
          mask={mask}
          colours={colours}
          materials={materials}
          config={config.data}
          price={price}
          busy={open.sending}
          onMakeMask={makeMask}
          onOwnMask={(ownMask) => {
            change({ ownMask });
            open.show(undefined, "mask");
          }}
        />

        <Section num="03" title="Model" summary={model?.label ?? "—"}>
          <Choice
            value={model?.id ?? ""}
            options={models.map((m) => ({ value: m.id, label: m.label }))}
            onChange={(id) => change({ model: id })}
          />
          {model?.note && <div className="hint">{model.note}</div>}
        </Section>

        <RecentBatches
          num="04"
          title="Ostatnie zdjęcia"
          kind="retusz"
          page="/retusz"
          openId={batch?.id ?? null}
          about={(b) => plural(b.item_count, "edycja", "edycje", "edycji")}
        />
      </div>

      <FormFoot
        lead={waiting ? `W toku: ${plural(waiting, "edycja", "edycje", "edycji")}` : "Gotowe"}
        meta={[
          model?.label,
          estimate ? `~${money(estimate)} za edycję` : "cena —",
          batch && `to zdjęcie razem ${money(batch.cost)}`,
        ]}
        action={{ label: open.sending ? "Wysyłam…" : verb, onClick: edit, disabled: open.sending }}
      />
    </Workspace>
  );
}
