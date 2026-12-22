/* Meli, left side: the bed before and after, and every colour tried on it. */
import { useState } from "react";
import type { Item, Step, Upload } from "@/api/types";
import { downloadUrl, isOpen, resultOf, thumb } from "@/lib/batch";
import { fileSlug, money } from "@/lib/format";
import { Lightbox } from "@/ui/Lightbox";
import { ResultStage } from "@/ui/ResultStage";

const lastStep = (item: Item | undefined): Step | undefined => item?.steps.at(-1);

function colourOf(item: Item | undefined): string {
  return String(resultOf(lastStep(item))?.color ?? item?.name ?? "");
}

export function Stage(props: {
  photo: Upload | null;
  product: string;
  items: Item[];
  shown: Item | undefined;
  view: string | null;
  show: (item?: string, view?: string) => void;
  onRetry: (item: string) => void;
}) {
  const { photo, items, show } = props;
  const [zoom, setZoom] = useState<number | null>(null);
  const step = lastStep(props.shown);
  const renders = items.filter((i) => resultOf(lastStep(i)));
  const after = renders.find((i) => i === props.shown) ?? renders.at(-1);
  const result = resultOf(lastStep(after));
  const view = result && props.view !== "before" && (props.view || resultOf(step)) ? "after" : "before";
  const working = !props.view && step && isOpen(step);
  const fileName = (item: Item | undefined) =>
    `meli-${fileSlug(props.product, colourOf(item)) || "lozko"}.${resultOf(lastStep(item))?.format ?? "jpg"}`;
  return (
    <>
      <ResultStage<"before" | "after">
        photo={photo}
        picture={
          photo && {
            src: thumb(view === "after" && result?.image_url ? result.image_url : photo.url, 960),
            alt: view === "after" ? "po zmianie koloru" : "zdjęcie źródłowe",
            width: photo.width,
            height: photo.height,
          }
        }
        empty={
          <>
            Tu pojawi się łóżko w nowym kolorze drewna.
            <br />
            <span className="faint">
              Wgraj zdjęcie po prawej, wybierz kolor i naciśnij „Zmień kolor drewna”.
            </span>
          </>
        }
        working={
          working
            ? { step, text: "Zmieniam kolor drewna…", note: `${step.model} · ${props.shown?.name ?? ""}` }
            : null
        }
        failed={step?.status === "failed" ? step : undefined}
        onRetry={() => props.shown && props.onRetry(props.shown.id)}
        views={
          result
            ? [
                { value: "after", label: "po" },
                { value: "before", label: "przed" },
              ]
            : []
        }
        view={view}
        onView={(next) => show(props.shown?.id, next)}
        strip={items.toReversed().map((item) => {
          const url = resultOf(lastStep(item))?.image_url;
          return {
            id: item.id,
            label: colourOf(item),
            src: url ? thumb(url, 240) : null,
            step: lastStep(item),
          };
        })}
        shownId={props.shown?.id}
        onPick={(id) => show(id)}
        onOpen={() => view === "after" && after && setZoom(renders.indexOf(after))}
      >
        {view === "after" && result?.image_url && (
          <>
            <a className="ed-dl" href={downloadUrl(result.image_url, fileName(after))} download>
              ⭳ Pobierz {(result.format ?? "jpg").toUpperCase()}
            </a>
            <span>
              {colourOf(after)} · krycie {String(result.opacity_label ?? "")}
              {result.opacity === "sample" ? "" : ` ${result.opacity}%`}
            </span>
            <span>· {String(result.model ?? "")}</span>
            <span>
              · {[result.resolution, result.quality, result.aspect].filter(Boolean).map(String).join(" · ")}
            </span>
            <span>· ≈ {money(lastStep(after)?.cost ?? 0)}</span>
            <span>· {((result.elapsed_ms ?? 0) / 1000).toFixed(1)}s</span>
          </>
        )}
      </ResultStage>
      {zoom !== null && (
        <Lightbox
          pictures={renders.map((item) => ({
            url: resultOf(lastStep(item))?.image_url ?? "",
            before: photo?.url,
            name: fileName(item),
            note: colourOf(item),
          }))}
          index={zoom}
          onIndex={setZoom}
          onClose={() => setZoom(null)}
        />
      )}
    </>
  );
}
