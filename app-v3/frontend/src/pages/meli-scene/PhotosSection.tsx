/* 01 — the folder of packshots, the size, and the masks. */
import type { Item } from "@/api/types";
import { Choice, Section } from "@/ui/bits";
import { FolderDrop } from "@/ui/FolderDrop";
import { about, countStage, type SceneModel, type SceneSettings, type StagePlan, stepOf } from "./model";
import { StageButtons } from "./StageButtons";
import type { ChoosePhotos, Folder } from "./useFolder";
import type { RunOptions } from "./useScene";

export interface FormProps {
  items: Item[];
  settings: SceneSettings;
  change: (change: Partial<SceneSettings>, options?: { slow?: boolean }) => void;
  model: SceneModel | undefined;
  price: (item: Item) => number;
  onRun: (stage: "mask" | "background" | "fill", options: RunOptions) => Promise<void>;
}

export function PhotosSection(
  props: FormProps & { plan: StagePlan | undefined; folder: Folder; onFiles: ChoosePhotos },
) {
  const { items, settings, model, folder } = props;
  const count = countStage(items, "mask");
  const oldSmall =
    settings.size === "2K" &&
    items.some((i) => stepOf(i, "mask")?.status === "done" && stepOf(i, "mask")?.fields.size === "1K");
  return (
    <Section
      num="01"
      title="Zdjęcia i maski"
      summary={items.length ? `maski ${count.done} / ${items.length}` : "wymagane"}
      help={
        <>
          Do {folder.max} zdjęć. Gemini zaznacza łóżko na każdym z nich; w widoku „maska” zostaje widoczne
          tylko to, co zaznaczył.
        </>
      }
    >
      <FolderDrop
        title={items.length ? `W partii: ${items.length} — upuść kolejne` : "Upuść folder z packshotami"}
        onFiles={props.onFiles}
      />
      {folder.note && <div className="hint">{folder.note}</div>}
      <div className="ms-gap" />
      <Choice
        label="rozmiar zdjęć — we wszystkich krokach"
        value={settings.size}
        options={[
          { value: "1K", label: `1K · do 1200 px${model ? ` · ${about(model.prices["1K"] ?? 0)}` : ""}` },
          {
            value: "2K",
            label: `2K · rozmiar packshotu${model ? ` · ${about(model.prices["2K"] ?? 0)}` : ""}`,
          },
        ]}
        onChange={(size) => props.change({ size })}
      />
      <div className="hint">
        cena za jedno zdjęcie w jednym kroku
        {oldSmall && " · część masek zrobiono w 1K — do zdjęć 2K lepiej zaznaczyć je od nowa"}
      </div>
      <StageButtons stage="mask" plan={props.plan} items={items} price={props.price} onRun={props.onRun} />
      {count.done > 0 && (
        <div className="hint">
          sprawdź maski przed krokiem 2 · na kaflu: ↻ zaznacza ponownie, ↑ wgrywa własną maskę PNG
        </div>
      )}
    </Section>
  );
}
