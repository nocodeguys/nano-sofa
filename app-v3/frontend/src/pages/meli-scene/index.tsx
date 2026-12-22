/* Meli Tła: a folder of bed packshots → masks → one common background → optional filling.
   Without an address of a batch: the list of earlier ones and a place to drop a folder. */
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { useAppConfig } from "@/api/hooks";
import type { Item } from "@/api/types";
import { droppedFiles, photosOnly, skippedNote } from "@/lib/files";
import { plural } from "@/lib/format";
import { useStored } from "@/lib/useStored";
import { Choice, ErrorBox, PageIntro, Section, Spinner } from "@/ui/bits";
import { useToast } from "@/ui/Toast";
import { FormFoot, Workspace } from "@/ui/Workspace";
import { BackgroundSection } from "./BackgroundSection";
import { Batches } from "./Batches";
import { FillSection } from "./FillSection";
import { Grid } from "./Grid";
import {
  about,
  NEW_SETTINGS,
  openStage,
  priceOf,
  type SceneModel,
  type SceneSettings,
  STEP_VERB,
  startView,
  type View,
} from "./model";
import { type FormProps, PhotosSection } from "./PhotosSection";
import { placeNow, useImage } from "./place";
import { Sending } from "./Status";
import { type ChoosePhotos, type Folder, useFolder } from "./useFolder";
import { useScene, useSceneModels } from "./useScene";
import "./scene.css";

export default function Page() {
  const id = useParams()["*"]?.split("/")[0] || undefined;
  const [size, setSize] = useStored<"1K" | "2K">("nano-meli-scene-size", "2K");
  const [changes, setChanges] = useState<Partial<SceneSettings>>({});
  const draft = useMemo(() => ({ ...NEW_SETTINGS, size, ...changes }), [size, changes]);
  const folder = useFolder(
    id,
    draft,
    useCallback(() => setChanges({}), []),
  );
  return (
    <div className="meli-scene">
      {id ? (
        <OpenScene key={id} id={id} folder={folder} onSize={setSize} />
      ) : (
        <NewScene
          folder={folder}
          draft={draft}
          onChange={(change) => {
            if (change.size) setSize(change.size);
            setChanges((old) => ({ ...old, ...change }));
          }}
        />
      )}
    </div>
  );
}

function useModel(chosen: string) {
  const config = useAppConfig();
  const engine = useSceneModels();
  const id = chosen || config.data?.default_models.retusz || engine.data?.default_model;
  const models = engine.data?.models ?? [];
  return { models, model: models.find((m) => m.id === id) ?? models[0], error: engine.error };
}

function Intro({ model }: { model: SceneModel | undefined }) {
  return (
    <PageIntro
      eyebrow={
        <>
          Lab · Meli Tła · {model?.label ?? "…"} · <Link to="/meli-batch">zmiana koloru drewna →</Link>
        </>
      }
    >
      Cały folder packshotów łóżek w jednym nowym otoczeniu: zaznacz łóżka, dodaj zdjęcie tła i zastosuj je do
      wszystkich, a na koniec, jeśli chcesz, wypełnij łóżka.
    </PageIntro>
  );
}

/** The pictures on the left; a folder can be dropped anywhere on them. */
function Stage({ onFiles, children }: { onFiles: ChoosePhotos; children: ReactNode }) {
  const toast = useToast();
  return (
    <section
      className="stage-canvas mb-stage"
      aria-label="Zdjęcia w partii"
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const files = await droppedFiles(e.dataTransfer);
        const note = skippedNote(files);
        if (note) toast(note, "error");
        const photos = photosOnly(files);
        if (photos.length) onFiles(photos);
      }}
    >
      {children}
    </section>
  );
}

function ModelChoice(props: { models: SceneModel[]; model?: SceneModel; onModel: (id: string) => void }) {
  if (props.models.length < 2 || !props.model) return null;
  return (
    <Section num="04" title="Model" summary={props.model.label}>
      <Choice
        value={props.model.id}
        options={props.models.map((m) => ({ value: m.id, label: m.label }))}
        onChange={props.onModel}
      />
    </Section>
  );
}

function NewScene(props: {
  folder: Folder;
  draft: SceneSettings;
  onChange: (change: Partial<SceneSettings>) => void;
}) {
  const { folder, draft } = props;
  const { models, model, error } = useModel(draft.model);
  const form: FormProps = {
    items: [],
    settings: draft,
    change: props.onChange,
    model,
    price: () => 0,
    onRun: async () => undefined,
  };
  return (
    <Workspace
      stage={
        <Stage onFiles={folder.choose}>
          <Sending folder={folder} />
          <div className="ed-placeholder ms-start">
            Tu pojawią się packshoty łóżek.
            <br />
            <span style={{ opacity: 0.6 }}>Upuść folder ze zdjęciami tutaj albo wybierz go po prawej.</span>
          </div>
          <Batches />
        </Stage>
      }
    >
      <Intro model={model} />
      <ErrorBox error={error} />
      <PhotosSection {...form} plan={undefined} folder={folder} onFiles={folder.choose} />
      <BackgroundSection
        {...form}
        plan={undefined}
        room={null}
        placed={null}
        onBackground={(background) => props.onChange({ background })}
        onPattern={async () => undefined}
      />
      <FillSection {...form} plan={undefined} />
      <ModelChoice models={models} model={model} onModel={(id) => props.onChange({ model: id })} />
      <FormFoot lead="Zacznij od folderu ze zdjęciami" meta={[model?.label ?? "—"]} />
    </Workspace>
  );
}

function OpenScene(props: { id: string; folder: Folder; onSize: (size: "1K" | "2K") => void }) {
  const { folder } = props;
  const scene = useScene(props.id);
  const { batch, items, plan, settings, run } = scene;
  const { models, model, error } = useModel(settings.model);
  const [chosenView, setView] = useState<View>();
  const view = chosenView ?? (batch ? startView(batch) : "photo");
  const room = useImage(
    settings.background ? `/api/uploads/${settings.background.id}/thumb?w=960` : undefined,
  );
  const placed = useMemo(() => {
    const own = new Set(items.filter((i) => i.params.place).map((i) => i.id));
    const beds = Object.entries(plan?.beds ?? {}).filter(([id]) => !own.has(id));
    return placeNow(
      settings,
      plan,
      beds.map(([, bed]) => bed),
    );
  }, [settings, plan, items]);
  const { size } = settings;
  const price = useCallback((item: Item) => priceOf(item, model, size), [model, size]);

  if (!batch) {
    return (
      <div className="center-note">
        {scene.query.error ? (
          <>
            <ErrorBox error={scene.query.error} />
            <Link to="/meli-scene">Wszystkie partie</Link>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    );
  }
  const choose: ChoosePhotos = (files) => folder.choose(files, items);
  const form: FormProps = {
    items,
    settings,
    change: (change, options) => {
      if (change.size) props.onSize(change.size);
      scene.change(change, options);
    },
    model,
    price,
    onRun: async (stage, options) => {
      await run(stage, options);
      setView(stage);
    },
  };
  const working = items.map(openStage).filter((stage) => stage !== undefined);
  const lead = batch.status === "paused" ? "Wstrzymane" : working[0] ? STEP_VERB[working[0]] : "Gotowe";
  return (
    <Workspace
      stage={
        <Stage onFiles={choose}>
          <Sending folder={folder} />
          <Grid
            scene={scene}
            batch={batch}
            view={view}
            onView={setView}
            room={room}
            placed={placed}
            price={price}
          />
        </Stage>
      }
    >
      <Intro model={model} />
      <ErrorBox error={error} />
      <PhotosSection {...form} plan={plan?.mask} folder={folder} onFiles={choose} />
      <BackgroundSection
        {...form}
        plan={plan}
        room={room}
        placed={placed}
        onBackground={(background) => {
          scene.change({ background });
          if (background && Object.values(items).some((i) => i.steps.length)) setView("background");
        }}
        onPattern={scene.readPattern}
      />
      <FillSection {...form} plan={plan?.fill} />
      <ModelChoice models={models} model={model} onModel={(id) => scene.change({ model: id })} />
      <FormFoot
        lead={`${lead}${working.length ? ` zostało ${working.length}` : ""}`}
        meta={[
          model?.label ?? "—",
          plural(items.length, "zdjęcie", "zdjęcia", "zdjęć"),
          `wydano ${about(batch.cost).slice(1)}`,
        ]}
      />
    </Workspace>
  );
}
