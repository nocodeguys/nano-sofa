/* Meli Batch: the wood of many beds in one colour. Photos join the batch while they
   are being sent; the renders start when the colour is chosen and go on without this page. */
import { useState } from "react";
import { Link } from "react-router";
import type { Batch, Item } from "@/api/types";
import { money, plural } from "@/lib/format";
import { useUploading } from "@/lib/uploading";
import { ErrorBox, PageIntro, Section, Spinner } from "@/ui/bits";
import { FolderDrop } from "@/ui/FolderDrop";
import { FormProblem } from "@/ui/FormProblem";
import { PausedNote } from "@/ui/PausedNote";
import { RecentBatches } from "@/ui/RecentBatches";
import { useToast } from "@/ui/Toast";
import { FormFoot, Workspace } from "@/ui/Workspace";
import { ColourSection, coverageLabel } from "../meli/shared/ColourSection";
import { type MeliForm, missingColour, recolorFields, sampleIds } from "../meli/shared/form";
import { ModelSection } from "../meli/shared/ModelSection";
import { estimate, meanCost } from "../meli/shared/price";
import { useMeli } from "../meli/shared/useMeli";
import { Grid } from "./Grid";
import "./meli-batch.css";
import { pictureOf, sort } from "./photos";
import { type Asked, Question } from "./Question";
import { SendingNote } from "./SendingNote";
import { useMeliBatch } from "./useMeliBatch";

const TRIAL = 3;
const photos = (n: number) => plural(n, "zdjęcie", "zdjęcia", "zdjęć");
const savedForm = (batch: Batch) => batch.settings.form as Partial<MeliForm> | undefined;

export default function MeliBatchPage() {
  const open = useMeliBatch();
  const { batch, uploads, actions } = open;
  const meli = useMeli("meli-batch", batch, savedForm);
  const { form, change, choice, maxPhotos } = meli;
  const [error, setError] = useState<Error | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const uploading = useUploading();
  const toast = useToast();

  const items = batch?.items ?? [];
  const { waiting, busy: inWork, withPicture } = sort(items);
  const closed = batch?.status === "cancelled";
  const paused = batch?.status === "paused";
  const untouched = waiting.length === items.length;
  const targets = waiting.length ? waiting : items;
  const cost = (list: Item[]) =>
    estimate(
      list.flatMap((i) => (i.upload ? [i.upload] : [])),
      choice.model,
      meli.price,
      meanCost(batch, choice.model?.id ?? ""),
    );
  const about = (usd: number | null) => (usd === null ? "" : `~${money(usd)}`);

  const run = (what: Promise<unknown>) => {
    setBusy(true);
    what.catch((e: Error) => toast(e.message, "error")).finally(() => setBusy(false));
  };

  function addPhotos(files: File[]) {
    const room = Math.max(0, maxPhotos - items.length - uploads.list.length);
    if (files.length > room)
      toast(`Limit to ${photos(maxPhotos)} w jednej partii — nadmiarowe pominięto.`, "error");
    open.addPhotos(files.slice(0, room));
  }

  function start(list: Item[]) {
    const why = list.length ? missingColour(form, choice) : "Dodaj zdjęcia łóżek (sekcja 01).";
    if (why) return setError(new Error(why));
    setError(null);
    setBusy(true);
    open
      .start({
        fields: recolorFields(form, choice),
        samples: sampleIds(form, choice),
        item_ids: list.map((i) => i.id),
        title: [form.product.trim(), choice.colourLabel].filter(Boolean).join(" · "),
        settings: { form },
      })
      .catch(setError)
      .finally(() => setBusy(false));
  }

  const answers = {
    again: () => start(items),
    cancel: () => run(actions.cancel()),
    remove: (item: Item) => run(actions.deleteItem(item.id)),
  };

  const mainAction = () => {
    if (closed)
      return waiting.length
        ? {
            label: `Nowa partia z pozostałych (${waiting.length})`,
            onClick: () => run(open.continueWith(waiting.flatMap((i) => (i.upload ? [i.upload] : [])))),
            disabled: busy,
          }
        : undefined;
    if (paused) return { label: "Wznów partię", onClick: () => run(actions.resume()), disabled: busy };
    if (!waiting.length && inWork.length)
      return { label: "Zmieniam kolor…", onClick: () => {}, disabled: true };
    return {
      label:
        items.length && !untouched && waiting.length
          ? `Zmień kolor na pozostałych (${waiting.length})`
          : `Zmień kolor na wszystkich${items.length ? ` (${items.length})` : ""}`,
      cost: targets.length ? about(cost(targets)) || undefined : undefined,
      onClick: () => (items.length && !waiting.length ? setAsked({ kind: "again" }) : start(waiting)),
      disabled: busy,
    };
  };

  return (
    <Workspace
      stage={
        <div className="stage-canvas mb-stage meli-batch">
          {open.loading ? (
            <Spinner page />
          ) : batch && items.length ? (
            <Grid
              batch={batch}
              product={form.product}
              onRetryFailed={() => start(sort(items).failed)}
              actions={{
                judge: (item, verdict) =>
                  void actions
                    .patchItem(item.id, { verdict: item.verdict === verdict ? "" : verdict })
                    .catch((e: Error) => toast(e.message, "error")),
                redo: (item) => start([item]),
                remove: (item) =>
                  pictureOf(item) ? setAsked({ kind: "remove", item }) : answers.remove(item),
              }}
            />
          ) : (
            <div className="ed-placeholder mb-empty">
              Tu pojawią się zdjęcia łóżek w nowym kolorze drewna.
              <br />
              <span className="faint">
                Dodaj zdjęcia po prawej, wybierz kolor i naciśnij „Zmień kolor na wszystkich”.
              </span>
            </div>
          )}
        </div>
      }
    >
      <PageIntro
        eyebrow={
          <>
            Lab · Meli Batch · <Link to="/meli">← pojedyncze zdjęcie</Link>
          </>
        }
      >
        Zmiana koloru drewna na wielu zdjęciach łóżek naraz. Na każdym zdjęciu zmienia się wyłącznie drewno
        ramy łóżka — kadr, światło, tło, pościel i wszystkie detale zostają jak na zdjęciu źródłowym, a wynik
        wraca w tym samym rozmiarze. Partia robi się na serwerze: możesz zamknąć stronę i wrócić.
      </PageIntro>
      <ErrorBox error={meli.configError} onRetry={meli.reloadConfig} />
      <ErrorBox error={open.problem} />
      {batch && <PausedNote batch={batch} onResume={actions.resume} />}
      {closed && (
        <div className="ed-err" role="status">
          <strong>Partia anulowana.</strong> Gotowe zdjęcia zostają do pobrania.
        </div>
      )}
      <FormProblem error={error} />

      <Section
        num="01"
        title="Zdjęcia łóżek"
        summary={items.length ? `${items.length} / ${maxPhotos}` : "wymagane"}
        help={`Do ${maxPhotos} zdjęć w jednej partii. Każde dostaje ten sam kolor drewna i wraca we własnych proporcjach i rozmiarze.`}
      >
        <FolderDrop
          title={
            items.length
              ? `Dodano ${items.length} — upuść kolejne zdjęcia`
              : "Upuść folder ze zdjęciami łóżek"
          }
          onFiles={addPhotos}
          disabled={closed || items.length + uploads.list.length >= maxPhotos}
        />
        <SendingNote uploads={uploads} />
        {batch && (
          <Link className="meli-own mb-new" to="/meli-batch">
            nowa partia
          </Link>
        )}
        <label className="field-lbl meli-gap" htmlFor="batch-product">
          model produktu
        </label>
        <input
          id="batch-product"
          className="input"
          placeholder="np. Meli 160"
          value={form.product}
          maxLength={80}
          onChange={(e) => change({ product: e.target.value })}
        />
        <div className="hint">zapisywany w metadanych i nazwie paczki ZIP — nie wpływa na prompt</div>
      </Section>
      <ColourSection num="02" meli={meli} />
      <ModelSection num="03" meli={meli} fixedSize />
      <RecentBatches
        num="04"
        title="Wcześniejsze partie"
        kind="meli-batch"
        page="/meli-batch"
        openId={open.id}
        about={(b) => `${photos(b.item_count)}, gotowe ${b.step_counts.done ?? 0}`}
      />

      <FormFoot
        lead={
          closed
            ? `Partia anulowana, gotowe: ${withPicture.length} z ${items.length}`
            : paused
              ? ["Partia wstrzymana", batch?.pause_reason].filter(Boolean).join(": ")
              : inWork.length
                ? `Zmieniam kolor… ${items.length - inWork.length - waiting.length}/${items.length - waiting.length}`
                : withPicture.length
                  ? `Gotowe: ${withPicture.length} z ${items.length}`
                  : "Gotowe do generowania"
        }
        meta={[
          choice.model?.label,
          `${choice.colourLabel || "brak koloru"}, ${coverageLabel(meli)}`,
          !!batch?.cost && `wydano ${money(batch.cost)}`,
          !!inWork.length && cost(inWork) !== null && `zostało ${about(cost(inWork))}`,
          !!waiting.length && cost(waiting) === null && `cena: ${choice.model?.price_hint}`,
        ]}
        action={mainAction()}
      >
        {!closed && !paused && untouched && waiting.length > TRIAL && (
          <button
            type="button"
            className="copy"
            disabled={busy || uploading}
            onClick={() => start(waiting.slice(0, TRIAL))}
          >
            Wypróbuj na {TRIAL}
          </button>
        )}
        {inWork.length > 0 && !paused && (
          <button type="button" className="copy" disabled={busy} onClick={() => run(actions.pause())}>
            Wstrzymaj
          </button>
        )}
        {inWork.length > 0 && (
          <button type="button" className="copy" disabled={busy} onClick={() => setAsked({ kind: "cancel" })}>
            Anuluj
          </button>
        )}
      </FormFoot>

      {asked && (
        <Question
          asked={asked}
          again={`Zrobię od nowa całą partię: ${photos(items.length)}, kolor „${choice.colourLabel}”${
            cost(items) === null ? "" : `, ok. ${money(cost(items) ?? 0)}`
          }. Nowe wyniki zastąpią obecne.`}
          onNo={() => setAsked(null)}
          onYes={() => {
            setAsked(null);
            if (asked.kind === "remove") answers.remove(asked.item);
            else answers[asked.kind]();
          }}
        />
      )}
    </Workspace>
  );
}
