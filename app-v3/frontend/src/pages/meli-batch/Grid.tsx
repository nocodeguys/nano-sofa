/* Meli Batch, left side: every photo of the batch, what is ready and what went wrong. */
import { useState } from "react";
import type { Batch } from "@/api/types";
import { fileSlug, money } from "@/lib/format";
import { downloadZip } from "@/lib/zip";
import { Choice } from "@/ui/bits";
import { Lightbox } from "@/ui/Lightbox";
import { useToast } from "@/ui/Toast";
import { fileName, pictureOf, sort, zipFiles } from "./photos";
import { Tile, type TileActions } from "./Tile";
import { useStable } from "./useStable";

export function Grid(props: {
  batch: Batch;
  product: string;
  actions: Omit<TileActions, "open">;
  onRetryFailed: () => void;
}) {
  const { batch, actions } = props;
  const [before, setBefore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [packing, setPacking] = useState(false);
  const toast = useToast();
  const { failed, withPicture, accepted } = sort(batch.items);
  const closed = batch.status === "cancelled";
  const tileActions = useStable({ ...actions, open: setOpen });
  const index = withPicture.findIndex((i) => i.id === open);
  const looked = withPicture[index];

  async function zip(items: typeof accepted) {
    setPacking(true);
    try {
      const colour = String(items.map(pictureOf).find(Boolean)?.result.color ?? "");
      await downloadZip(zipFiles(items), `meli-${fileSlug(props.product, colour) || "partia"}`);
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setPacking(false);
    }
  }

  return (
    <>
      <div className="mb-bar">
        <Choice
          value={before ? "before" : "after"}
          options={[
            { value: "after", label: "po" },
            { value: "before", label: "przed" },
          ]}
          onChange={(v) => setBefore(v === "before")}
        />
        <span className="mb-count" data-testid="count">
          {withPicture.length}/{batch.items.length} gotowych
          {failed.length > 0 && ` · ${failed.length} z błędem`}
          {accepted.length > 0 && ` · ${accepted.length} zaakceptowanych`}
          {batch.cost > 0 && ` · ≈ ${money(batch.cost)}`}
        </span>
        {failed.length > 0 && !closed && (
          <button type="button" className="mb-btn" onClick={props.onRetryFailed}>
            ponów nieudane ({failed.length})
          </button>
        )}
        {accepted.length > 0 && (
          <button type="button" className="ed-dl mb-zip" disabled={packing} onClick={() => zip(accepted)}>
            ↓ Pobierz zaakceptowane ({accepted.length}) · ZIP
          </button>
        )}
        {withPicture.length > 0 && (
          <button
            type="button"
            className={accepted.length ? "mb-btn" : "ed-dl mb-zip"}
            disabled={packing}
            onClick={() => zip(withPicture)}
          >
            {packing ? "Pakuję…" : `↓ Pobierz wszystkie (${withPicture.length}) · ZIP`}
          </button>
        )}
      </div>
      <div className="mb-grid">
        {batch.items.map((item) => (
          <Tile key={item.id} item={item} before={before} closed={closed} actions={tileActions} />
        ))}
      </div>
      {looked && (
        <Lightbox
          pictures={withPicture.map((item) => ({
            url: pictureOf(item)?.url ?? "",
            before: item.upload?.url,
            name: fileName(item),
            note: { accepted: "zaakceptowane", rejected: "odrzucone", "": undefined }[item.verdict],
          }))}
          index={index}
          onIndex={(i) => setOpen(withPicture[i]?.id ?? null)}
          onClose={() => setOpen(null)}
        >
          {(["accepted", "rejected"] as const).map((verdict) => (
            <button
              key={verdict}
              type="button"
              className={`ghost-btn${looked.verdict === verdict ? " on" : ""}`}
              aria-pressed={looked.verdict === verdict}
              onClick={() => actions.judge(looked, verdict)}
            >
              {verdict === "accepted" ? "Akceptuj" : "Odrzuć"}
            </button>
          ))}
        </Lightbox>
      )}
    </>
  );
}
