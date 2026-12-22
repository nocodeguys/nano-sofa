/* One render with the draft beside one with the published catalogue. */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useAppConfig, useBatch, useEngine, useOrder } from "@/api/hooks";
import type { AppConfig, Batch, JobItem, Upload } from "@/api/types";
import { currentStep, resultOf } from "@/lib/batch";
import { money, plural } from "@/lib/format";
import { useUploading } from "@/lib/uploading";
import { useStored } from "@/lib/useStored";
import { Choice, ErrorBox, Spinner } from "@/ui/bits";
import { Lightbox } from "@/ui/Lightbox";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { SectionIntro, SelectField } from "./fields";
import { usePageModels } from "./Models";
import { RecentTests, TestSide } from "./TestResults";
import {
  type Changed,
  changedEntries,
  covers,
  itemOf,
  orderOf,
  priceOf,
  type Setup,
  START,
} from "./testOrder";
import type { CatalogueState, Payload } from "./types";
import type { Draft } from "./useDraft";

const settingOf = (batch: Batch | undefined, key: string) => {
  const value = batch?.settings[key];
  return typeof value === "string" ? value : null;
};

export function TestRender(props: { draft: Draft; state: CatalogueState; payload: Payload }) {
  const { draft, state } = props;
  const drafted = useAppConfig(state.draft ? "draft" : "published").data;
  const published = useAppConfig("published").data;
  if (!drafted || !published) return <Spinner />;
  return <Test draft={draft} state={state} drafted={drafted} published={published} />;
}

function Test(props: { draft: Draft; state: CatalogueState; drafted: AppConfig; published: AppConfig }) {
  const { draft, state, drafted, published } = props;
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const open = params.get("proba");
  const uploading = useUploading();
  const [photo, setPhoto] = useStored<Upload | null>("katalog.proba.zdjecie", null);
  const [stored, setSetup] = useStored<Setup>("katalog.proba", START);
  const change = (values: Partial<Setup>) => setSetup((old) => ({ ...START, ...old, ...values }));
  const models = usePageModels();
  const palette = useEngine<{ palette: { id: string }[] }>("meli/config").data?.palette ?? [];
  const setup = complete({ ...START, ...stored }, state, drafted, models);
  const draftBatch = useBatch(open);
  const done = draftBatch.data?.step_counts.done ?? 0;
  useEffect(() => {
    if (done) client.invalidateQueries({ queryKey: ["batches"] }); // its picture for the list below
  }, [done, client]);
  const publishedBatch = useBatch(settingOf(draftBatch.data, "published_batch"));
  const [paid, setPaid] = useState<Batch | null>(null); // the second order failed, the first render exists
  const order = useOrder();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [big, setBig] = useState(false);

  const wood = setup.what === "wood";
  const list = (wood ? models.meli : models.studio) ?? [];
  const model = list.find((m) => m.id === setup.model);
  const name = nameOf(setup, state, drafted);
  const item = photo && itemOf(setup, photo, name);
  const comparable = isPublished(setup, published, palette);
  const ready =
    item && [publishedBatch.data, paid ?? undefined].find((b) => covers(b, item, state.published_id));
  const renders = 1 + (comparable && !ready ? 1 : 0);
  const price = priceOf([...(models.studio ?? []), ...list], setup.model, setup.res);
  const estimate =
    price === null
      ? model?.price_hint && `${renders} × ${model.price_hint}`
      : `ok. ${money(price * renders)}`;
  const errors = state.problems.filter((p) => p.level === "error").length;
  const blocked = !state.draft
    ? "Szkic nie ma zmian, więc nie ma czego porównać."
    : errors
      ? `Najpierw popraw błędy w szkicu (${errors}).`
      : !photo
        ? "Dodaj zdjęcie mebla."
        : "";

  const run = async (wanted: JobItem) => {
    setSending(true);
    setError(null);
    try {
      await draft.save();
      let beside: Batch | undefined = ready || undefined;
      if (comparable && !beside) {
        beside = await order.mutateAsync(orderOf("published", wanted, {}));
        setPaid(beside);
      }
      const settings = beside ? { published_batch: beside.id } : {};
      const batch = await order.mutateAsync(orderOf("draft", wanted, settings));
      setParams({ widok: "proba", proba: batch.id });
    } catch (e) {
      setError(e);
    } finally {
      setSending(false);
    }
  };

  const pictures = [draftBatch.data, publishedBatch.data].map((batch) => {
    const first = batch?.items[0];
    return first ? (resultOf(currentStep(first))?.image_url ?? null) : null;
  });
  return (
    <section className="admin-list" aria-label="Próba">
      <SectionIntro title="Próbny render" path="test">
        To samo zdjęcie i ustawienia, raz z opublikowanym katalogiem, raz ze szkicem. Próby kosztują tyle co
        zwykłe rendery.
      </SectionIntro>
      <div className="test-layout">
        <form className="collection-card test-form" onSubmit={(e) => e.preventDefault()}>
          <PhotoPicker photo={photo} onPhoto={setPhoto} title="Zdjęcie mebla do prób" testId="test-photo" />
          <ChangedChips
            entries={changedEntries(state, drafted, published)}
            onPick={(entry) => change(pick(entry, drafted))}
          />
          {state.payload.meli.colors.length > 0 && (
            <Choice
              label="Co sprawdzasz"
              value={setup.what}
              options={[
                { value: "fabric", label: "Tkanina i tło" },
                { value: "wood", label: "Kolor drewna Meli" },
              ]}
              onChange={(what) => change({ what, model: "" })}
            />
          )}
          {wood ? (
            <SelectField
              label="Kolor drewna"
              path=""
              value={setup.wood}
              options={state.payload.meli.colors.map((c) => [c.id, c.name_pl])}
              onChange={(value) => change({ wood: value })}
            />
          ) : (
            <FabricSetup setup={setup} drafted={drafted} onChange={change} />
          )}
          <SelectField
            label="Model"
            path=""
            value={setup.model}
            options={list.map((m) => [m.id, m.label])}
            onChange={(value) => change({ model: value })}
          />
          <Choice
            label="Rozdzielczość"
            value={setup.res}
            options={["1K", "2K"].map((value) => ({ value, label: value }))}
            onChange={(res) => change({ res })}
          />
          <button
            type="button"
            className="admin-button primary"
            disabled={!!blocked || sending || uploading || !item || draft.conflict}
            onClick={() => item && run(item)}
          >
            {sending ? "Wysyłam…" : `Zrób próbę${estimate ? ` · ${estimate}` : ""}`}
          </button>
          <small className="test-note">
            {blocked ||
              (comparable
                ? ready
                  ? "Obecna wersja ma już taki render — powstanie tylko nowy ze szkicu."
                  : `Powstaną ${plural(renders, "zdjęcie", "zdjęcia", "zdjęć")}: obecna wersja i szkic.`
                : "Tej pozycji nie ma jeszcze w opublikowanym katalogu — powstanie tylko render ze szkicu.")}
          </small>
          <ErrorBox error={error} />
        </form>
        <div className="test-results">
          {open ? (
            <>
              <TestSide
                title="Opublikowany"
                batch={publishedBatch.data}
                empty={
                  settingOf(draftBatch.data, "published_batch")
                    ? "Wczytuję…"
                    : "Tej pozycji nie było w opublikowanym katalogu."
                }
                error={publishedBatch.error}
                onOpen={() => setBig(true)}
              />
              <TestSide
                title="Szkic"
                batch={draftBatch.data}
                empty="Wczytuję…"
                error={draftBatch.error}
                onOpen={() => setBig(true)}
              />
            </>
          ) : (
            <div className="admin-empty wide">
              Tu pojawią się dwa rendery obok siebie: z obecnym katalogiem i ze szkicem.
            </div>
          )}
          <RecentTests open={open} onOpen={(id) => setParams({ widok: "proba", proba: id })} />
        </div>
      </div>
      {big && (pictures[0] || pictures[1]) && (
        <Lightbox
          pictures={[
            {
              url: (pictures[0] ?? pictures[1]) as string,
              before: pictures[0] ? pictures[1] : null,
              name: draftBatch.data?.title ?? "Próba",
            },
          ]}
          beforeLabel="Porównaj z opublikowanym"
          index={0}
          onIndex={() => undefined}
          onClose={() => setBig(false)}
        />
      )}
    </section>
  );
}

function FabricSetup(props: {
  setup: Setup;
  drafted: AppConfig;
  onChange: (values: Partial<Setup>) => void;
}) {
  const { setup, onChange } = props;
  const { materials, backdrops, scenes, color_index, collections } = props.drafted.catalog;
  const collectionName = (id: string) => collections.find((c) => c.id === id)?.name_pl ?? "";
  // A colour of a collection belongs to its fabric; group colours go with any.
  const colours = color_index.filter((c) => !c.material || c.material === setup.fabric);
  return (
    <>
      <Choice
        label="Mebel"
        value={setup.product}
        options={[
          { value: "bed", label: "Łóżko" },
          { value: "sofa", label: "Sofa" },
        ]}
        onChange={(product) => onChange({ product })}
      />
      <SelectField
        label="Tkanina"
        path=""
        value={setup.fabric}
        options={materials.map((m) => [m.id, m.name_pl])}
        onChange={(fabric) => {
          const fits = color_index.some(
            (c) => c.id === setup.colour && (!c.material || c.material === fabric),
          );
          onChange({ fabric, colour: fits ? setup.colour : START.colour });
        }}
      />
      <SelectField
        label="Kolor"
        path=""
        value={setup.colour}
        options={colours.map((c) => [
          c.id,
          c.collection ? `${collectionName(c.collection)} · ${c.name_pl}` : c.name_pl,
        ])}
        onChange={(colour) => onChange({ colour })}
      />
      <SelectField
        label="Tło"
        path=""
        value={setup.background}
        options={[...backdrops, ...scenes].map((b) => [b.id, b.name_pl])}
        onChange={(background) => onChange({ background })}
      />
      <Choice
        label="Kadr"
        value={setup.shot}
        options={[
          { value: "hero", label: "Cały mebel" },
          { value: "detail_fabric", label: "Zbliżenie tkaniny" },
        ]}
        onChange={(shot) => onChange({ shot })}
      />
    </>
  );
}

function ChangedChips({ entries, onPick }: { entries: Changed[]; onPick: (entry: Changed) => void }) {
  if (!entries.length) return null;
  return (
    <div className="changed-chips">
      <div className="field-lbl">Zmienione w szkicu</div>
      {entries.slice(0, 12).map((entry) => (
        <button key={entry.kind + entry.id} type="button" className="ghost-btn" onClick={() => onPick(entry)}>
          {entry.name}
        </button>
      ))}
    </div>
  );
}

function pick(entry: Changed, drafted: AppConfig): Partial<Setup> {
  if (entry.kind === "wood") return { what: "wood", wood: entry.id, model: "" };
  if (entry.kind === "background") return { what: "fabric", background: entry.id };
  if (entry.kind === "fabric") return { what: "fabric", fabric: entry.id, colour: START.colour };
  const colour = drafted.catalog.color_index.find((c) => c.id === entry.id);
  return { what: "fabric", colour: entry.id, ...(colour?.material ? { fabric: colour.material } : {}) };
}

/** Remembered choices that no longer exist get the usual ones. */
function complete(
  setup: Setup,
  state: CatalogueState,
  drafted: AppConfig,
  models: ReturnType<typeof usePageModels>,
): Setup {
  const { materials, backdrops, scenes, color_index } = drafted.catalog;
  const has = (list: { id: string }[], id: string) => list.some((e) => e.id === id);
  const woods = state.payload.meli.colors;
  const what = woods.length ? setup.what : "fabric";
  const page = what === "wood" ? "meli" : "studio";
  return {
    ...setup,
    what,
    fabric: has(materials, setup.fabric) ? setup.fabric : START.fabric,
    colour: has(color_index, setup.colour) ? setup.colour : START.colour,
    background: has([...backdrops, ...scenes], setup.background) ? setup.background : START.background,
    wood: has(woods, setup.wood) ? setup.wood : (woods[0]?.id ?? ""),
    model: has(models[page] ?? [], setup.model) ? setup.model : (state.payload.default_models[page] ?? ""),
  };
}

function nameOf(setup: Setup, state: CatalogueState, drafted: AppConfig): string {
  const find = (list: { id: string; name_pl?: string }[], id: string) =>
    list.find((e) => e.id === id)?.name_pl ?? id;
  if (setup.what === "wood") return find(state.payload.meli.colors, setup.wood);
  const { materials, color_index } = drafted.catalog;
  return `${find(materials, setup.fabric)}, ${find(color_index, setup.colour)}`;
}

/** Can the published catalogue make this render at all? */
function isPublished(setup: Setup, published: AppConfig, palette: { id: string }[]): boolean {
  const { materials, backdrops, scenes, color_index } = published.catalog;
  const has = (list: { id: string }[], id: string) => list.some((e) => e.id === id);
  if (setup.what === "wood") return has(palette, setup.wood);
  return (
    has(materials, setup.fabric) &&
    has(color_index, setup.colour) &&
    has([...backdrops, ...scenes], setup.background)
  );
}
