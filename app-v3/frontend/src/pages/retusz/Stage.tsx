/* Retusz, left side: before / mask / after, and every edit of the open photo. */
import { useState } from "react";
import type { Item, Material, Step, Upload } from "@/api/types";
import { downloadUrl, isOpen, resultOf, thumb } from "@/lib/batch";
import { money } from "@/lib/format";
import { Lightbox } from "@/ui/Lightbox";
import { ResultStage, type StagePicture } from "@/ui/ResultStage";
import { editLabel, fileName, type Mask, type RetuszForm, workingText } from "./form";

type View = "before" | "mask" | "after";
/** The browser would need hundreds of megabytes to show a bigger picture whole. */
const MAX_WHOLE = 4200;

const lastStep = (item: Item | undefined): Step | undefined => item?.steps.at(-1);

export function Stage(props: {
  form: RetuszForm;
  photo: Upload | null;
  items: Item[];
  shown: Item | undefined;
  view: string | null;
  show: (item?: string, view?: string) => void;
  mask: Mask | null;
  materials: Material[];
  modelName: (id: string) => string;
  onRetry: (item: string) => void;
}) {
  const { form, photo, items, shown, mask, materials, show } = props;
  const [zoom, setZoom] = useState<number | null>(null);
  const step = lastStep(shown);
  const isMask = step?.key === "mask";

  // "po" shows the picked edit, or the newest one when a mask is picked
  const renders = items.filter((i) => lastStep(i)?.key !== "mask" && resultOf(lastStep(i)));
  const after = renders.find((i) => i === shown) ?? renders.at(-1);
  const afterStep = lastStep(after);
  const result = resultOf(afterStep);

  const views: { value: View; label: string }[] = [{ value: "before", label: "przed" }];
  if (mask) views.push({ value: "mask", label: "maska" });
  if (result) views.push({ value: "after", label: "po" });
  const own = resultOf(step) ? (isMask ? "mask" : "after") : "before";
  const view = views.find((v) => v.value === props.view)?.value ?? own;
  const working = !props.view && step && isOpen(step);

  const label = editLabel(afterStep, materials);
  const picture = ((): StagePicture | null => {
    if (!photo) return null;
    const size = { width: photo.width, height: photo.height };
    if (view === "mask" && mask) return { src: thumb(mask.url, 960), alt: "maska", ...size };
    if (view === "after" && result?.image_url)
      return {
        src: thumb(result.image_url, 960),
        alt: "po edycji",
        width: result.width ?? photo.width,
        height: result.height ?? photo.height,
        clear: result.transparent === true,
      };
    return { src: thumb(photo.url, 960), alt: "przed", ...size };
  })();

  return (
    <>
      <ResultStage<View>
        photo={photo}
        picture={picture}
        empty={
          <>
            Tu pojawi się wynik edycji.
            <br />
            <span className="faint">Wgraj zdjęcie po prawej i wybierz rodzaj edycji.</span>
          </>
        }
        working={working ? { step, text: workingText(step), note: props.modelName(step.model) } : null}
        failed={step?.status === "failed" ? step : undefined}
        onRetry={() => shown && props.onRetry(shown.id)}
        views={views}
        view={view}
        onView={(next) => show(shown?.id, next)}
        strip={items.toReversed().map((item) => {
          const s = lastStep(item);
          const r = resultOf(s);
          const url = r?.image_url ?? r?.mask_url;
          return { id: item.id, label: editLabel(s, materials), src: url ? thumb(url, 240) : null, step: s };
        })}
        shownId={shown?.id}
        onPick={(id) => show(id)}
        onOpen={() => {
          const index = view === "after" && after ? renders.indexOf(after) : -1;
          if (index >= 0) setZoom(index);
        }}
      >
        {view === "after" && result?.image_url && (
          <>
            <a
              className="ed-dl"
              href={downloadUrl(result.image_url, fileName(form, label, result.format))}
              download
            >
              ⭳ Pobierz {(result.format ?? "jpg").toUpperCase()}
            </a>
            <span>{label}</span>
            <span>
              · {result.width}×{result.height}
            </span>
            <span>· ≈ {money(afterStep?.cost ?? 0)}</span>
            <span>· {((result.elapsed_ms ?? 0) / 1000).toFixed(1)}s</span>
          </>
        )}
        {view === "mask" && mask?.coverage != null && (
          <span>maska: {Math.round(mask.coverage * 100)}% kadru</span>
        )}
      </ResultStage>
      {zoom !== null && (
        <Lightbox
          pictures={renders.map((item) => {
            const s = lastStep(item);
            const r = resultOf(s);
            const url = r?.image_url ?? "";
            const text = editLabel(s, materials);
            const big = Math.max(r?.width ?? 0, r?.height ?? 0) > MAX_WHOLE;
            return {
              url,
              preview: big ? thumb(url, 960) : undefined,
              before: photo?.url,
              name: fileName(form, text, r?.format),
              note: big ? `${text} · podgląd, pełny rozmiar po pobraniu` : text,
            };
          })}
          index={zoom}
          onIndex={setZoom}
          onClose={() => setZoom(null)}
        />
      )}
    </>
  );
}
