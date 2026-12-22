/* What is going on: photos on their way, renders in progress, a paused batch, failures. */
import { useState } from "react";
import type { Batch, Item } from "@/api/types";
import { plural } from "@/lib/format";
import { useToast } from "@/ui/Toast";
import { countStage, STAGE_NAME, STAGES, stepOf } from "./model";
import type { Folder } from "./useFolder";
import type { Scene } from "./useScene";

const photos = (n: number) => plural(n, "zdjęcie", "zdjęcia", "zdjęć");

function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress className="ms-bar" value={done} max={Math.max(1, total)} aria-label={label} />;
}

export function Sending({ folder }: { folder: Folder }) {
  const failed = folder.list.filter((s) => s.error);
  const left = folder.list.length - failed.length;
  if (!folder.list.length) return null;
  return (
    <div className="ms-status" role="status">
      {left > 0 && (
        <>
          <div className="ms-row">
            <span>
              Wysyłam zdjęcia: {folder.total - folder.list.length} z {folder.total}. Nie zamykaj tej karty —
              wysłane zdjęcia i tak zostają.
            </span>
            <button type="button" className="mb-btn" onClick={folder.interrupt}>
              Przerwij wysyłanie
            </button>
          </div>
          <Bar done={folder.total - folder.list.length} total={folder.total} label="Wysłane zdjęcia" />
        </>
      )}
      {failed.length > 0 && (
        <div className="ms-row warn">
          <span>
            Nie doszło: {photos(failed.length)} ({failed[0]?.file.name}
            {failed.length > 1 && "…"}) — {failed[0]?.error}
          </span>
          <button type="button" className="mb-btn" onClick={folder.retry}>
            Wyślij ponownie
          </button>
        </div>
      )}
    </div>
  );
}

/** The same button must not be pressed twice while the server answers. */
function useClick() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const click = (action: () => Promise<unknown>) => async () => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return { busy, click };
}

export function Work({ scene, batch, items }: { scene: Scene; batch: Batch; items: Item[] }) {
  const { busy, click } = useClick();
  const counts = STAGES.map((stage) => ({ stage, ...countStage(items, stage) }));
  const active = counts.filter((c) => c.running + c.waiting + c.paused > 0);
  const failing = counts.find((c) => c.failed > 0);
  const paused = batch.status === "paused";
  const mine = batch.pause_code === "USER";

  return (
    <>
      {paused && (
        <div className="ed-err ms-paused" role="alert">
          <strong>{mine ? "Partia wstrzymana." : "Partia zatrzymała się sama."}</strong>{" "}
          {batch.pause_reason || "Czeka, aż ją wznowisz. Gotowe zdjęcia zostają."}
          {!mine && " Gdy to naprawisz, kliknij „Wznów” — gotowe zdjęcia zostają, reszta pójdzie dalej."}
          <span className="ms-row">
            <button type="button" className="ghost-btn" disabled={busy} onClick={click(scene.resume)}>
              Wznów
            </button>
            {active.length > 0 && (
              <button type="button" className="ghost-btn" disabled={busy} onClick={click(scene.stop)}>
                Anuluj to, co czeka
              </button>
            )}
          </span>
        </div>
      )}
      {active.length > 0 && (
        <div className="ms-status" role="status">
          {active.map((c) => {
            const total = c.done + c.running + c.waiting + c.paused + c.failed;
            const parts = [
              `gotowe ${c.done} z ${total}`,
              c.running && `pracują ${c.running}`,
              c.waiting && `czekają ${c.waiting}`,
              c.paused && `wstrzymane ${c.paused}`,
              c.failed && `nieudane ${c.failed}`,
            ];
            return (
              <div key={c.stage}>
                {STAGE_NAME[c.stage]}: {parts.filter(Boolean).join(" · ")}
                <Bar done={c.done + c.failed} total={total} label={`Postęp: ${STAGE_NAME[c.stage]}`} />
              </div>
            );
          })}
          {!paused && (
            <div className="ms-row">
              <span className="faint">możesz zamknąć tę kartę — zdjęcia robią się na serwerze</span>
              <button type="button" className="mb-btn" disabled={busy} onClick={click(scene.pause)}>
                Wstrzymaj
              </button>
              <button
                type="button"
                className="mb-btn"
                disabled={busy}
                onClick={click(scene.stop)}
                title="to, co się właśnie robi, dokończy się; reszta wypada z kolejki"
              >
                Anuluj resztę
              </button>
            </div>
          )}
        </div>
      )}
      {failing && !active.length && !paused && (
        <div className="ms-status warn">
          <div className="ms-row">
            <span>
              {STAGE_NAME[failing.stage]}: {photos(failing.failed)} z błędem — powód jest na kaflu
            </span>
            <button
              type="button"
              className="mb-btn"
              disabled={busy}
              onClick={click(() =>
                scene.run(failing.stage, {
                  item_ids: items
                    .filter((i) => stepOf(i, failing.stage)?.status === "failed")
                    .map((i) => i.id),
                }),
              )}
            >
              Ponów nieudane
            </button>
          </div>
        </div>
      )}
    </>
  );
}
