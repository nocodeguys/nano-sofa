/* The left side of an open batch: views, filters, downloads, and the photos. */
import { type MouseEvent, useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { uploadPhoto } from "@/api/hooks";
import type { Batch, Item } from "@/api/types";
import { money, plural } from "@/lib/format";
import { Choice } from "@/ui/bits";
import { Confirm } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";
import { FILTERS, type Filter, finalStage, matches, type Place, pictureOf, VIEWS, type View } from "./model";
import { OwnPlace } from "./OwnPlace";
import type { Placed } from "./place";
import { Review } from "./Review";
import { Work } from "./Status";
import { type Preview, Tile, type TileActions } from "./Tile";
import type { Scene } from "./useScene";

export function Grid(props: {
  scene: Scene;
  batch: Batch;
  view: View;
  onView: (view: View) => void;
  room: HTMLImageElement | null;
  placed: Placed | null;
  price: (item: Item) => number;
}) {
  const { scene, batch, view, onView, room, placed } = props;
  const { items, plan } = scene;
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [review, setReview] = useState<{ ids: string[]; index: number } | null>(null);
  const [placing, setPlacing] = useState("");
  const [removing, setRemoving] = useState<Item | null>(null);
  const maskInput = useRef<HTMLInputElement>(null);
  const maskFor = useRef("");
  const shown = useMemo(() => items.filter((i) => matches(i, filter)), [items, filter]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const outdated = useMemo(
    () => new Set(view === "background" || view === "fill" ? plan?.[view].outdated : []),
    [plan, view],
  );

  // The tiles keep the same functions, so a click does not draw 200 of them again.
  const latest = useRef({ shown, byId });
  latest.current = { shown, byId };
  const { run, restore, judge, deleteItem, patchItem, ownMask } = scene;
  const attempt = useCallback(
    (action: Promise<unknown>) => action.catch((e: Error) => toast(e.message, "error")),
    [toast],
  );
  const on = useMemo<TileActions>(
    () => ({
      open: (id) => {
        const ids = latest.current.shown.map((i) => i.id);
        setReview({ ids, index: Math.max(0, ids.indexOf(id)) });
      },
      judge,
      redo: (id, stage) => attempt(run(stage, { item_ids: [id] })),
      restore: (id) => attempt(restore(id)),
      ownMask: (id) => {
        maskFor.current = id;
        maskInput.current?.click();
      },
      ownPlace: setPlacing,
      remove: (id) => {
        const item = latest.current.byId.get(id);
        if (item?.steps.some((s) => s.status === "done")) setRemoving(item);
        else attempt(deleteItem(id));
      },
    }),
    [attempt, judge, run, restore, deleteItem],
  );

  const sendMask = async (file: File | undefined) => {
    if (!file) return;
    const id = maskFor.current;
    toast("Wysyłam maskę…");
    await attempt(uploadPhoto(file).then((upload) => ownMask(id, upload.id)));
  };

  const previews = useMemo(() => {
    const found = new Map<string, Preview>();
    if (view !== "background" || !room || !placed || !plan) return found;
    for (const item of items) {
      const bed = plan.beds[item.id];
      const place = (item.params.place as Place | null | undefined) ?? placed;
      if (bed && !pictureOf(item, "background")) found.set(item.id, { room, bed, place });
    }
    return found;
  }, [view, room, placed, plan, items]);

  const viewCount = (v: View) => (v === "photo" ? items.length : items.filter((i) => pictureOf(i, v)).length);
  const zipStage = view === "background" || view === "fill" ? view : "final";
  const inZip = (i: Item) => (zipStage === "final" ? !!finalStage(i) : !!pictureOf(i, zipStage));
  const accepted = items.filter((i) => i.verdict === "accepted" && inZip(i)).length;
  const zipAll = items.filter(inZip).length;
  const zipUrl = (which: "accepted" | "all") =>
    `/api/meli-scene/${batch.id}/zip?which=${which}&stage=${zipStage}`;
  // The server packs what it knows, so the verdicts just given have to reach it first.
  const onZip = (e: MouseEvent<HTMLAnchorElement>) => {
    const link = e.currentTarget;
    const saving = scene.savingVerdicts();
    if (!saving) return;
    e.preventDefault();
    saving.then((saved) => saved && link.click());
  };
  const placingItem = byId.get(placing);
  const placingBed = plan?.beds[placing];

  return (
    <>
      <div className="ms-top">
        <div className="ms-row ms-head">
          <Link className="mb-btn" to="/meli-scene">
            ← partie
          </Link>
          <BatchName
            key={batch.title}
            title={batch.title}
            onSave={(title) => attempt(scene.update({ title }))}
          />
          <span className="mono" title="razem z powtórkami">
            wydano {money(batch.cost)}
          </span>
        </div>
        <Choice
          value={view}
          options={VIEWS.map((v) => ({ ...v, label: `${v.label} ${viewCount(v.value)}` }))}
          onChange={onView}
        />
        <div className="ms-row">
          <Choice
            value={filter}
            options={FILTERS.map((f) => ({
              ...f,
              label: `${f.label} ${items.filter((i) => matches(i, f.value)).length}`,
            }))}
            onChange={setFilter}
          />
          {accepted > 0 && (
            <a className="ed-dl mb-zip" href={zipUrl("accepted")} onClick={onZip} download>
              ↓ Zaakceptowane ({accepted}) · ZIP
            </a>
          )}
          {zipAll > 0 && (
            <a className="mb-btn" href={zipUrl("all")} onClick={onZip} download>
              ↓ Wszystkie ({zipAll}) · ZIP
            </a>
          )}
        </div>
        <Work scene={scene} batch={batch} items={items} />
      </div>
      <input
        ref={maskInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        aria-label="Plik maski"
        onChange={(e) => {
          sendMask(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {shown.length === 0 && (
        <p className="ed-placeholder ms-none">
          {items.length ? "Żadne zdjęcie nie pasuje do tego filtra." : "W tej partii nie ma już zdjęć."}
        </p>
      )}
      <div className="mb-grid">
        {shown.map((item) => (
          <Tile
            key={item.id}
            item={item}
            view={view}
            outdated={outdated.has(item.id)}
            preview={previews.get(item.id) ?? null}
            on={on}
          />
        ))}
      </div>
      {review && (
        <Review
          items={review.ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)}
          index={review.index}
          view={view}
          onView={onView}
          onIndex={(index) => setReview({ ...review, index })}
          onClose={() => setReview(null)}
          price={props.price}
          on={on}
        />
      )}
      {placingItem && placingBed && room && placed && (
        <OwnPlace
          item={placingItem}
          room={room}
          bed={placingBed}
          common={placed}
          price={props.price(placingItem)}
          onClose={() => setPlacing("")}
          onSave={async (place, render) => {
            await patchItem(placingItem.id, { params: { place } });
            if (render) await run("background", { item_ids: [placingItem.id] });
          }}
        />
      )}
      {removing && (
        <Confirm
          title={`Usunąć ${removing.name}?`}
          text={`Zdjęcie zniknie z partii razem z gotowymi wynikami (${plural(removing.steps.filter((s) => s.status === "done").length, "plik", "pliki", "plików")}). Nie da się tego cofnąć.`}
          yes="Usuń zdjęcie"
          onNo={() => setRemoving(null)}
          onYes={() => {
            attempt(deleteItem(removing.id));
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}

function BatchName({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  return (
    <input
      className="ms-title"
      aria-label="Nazwa partii"
      defaultValue={title}
      placeholder="Partia bez nazwy"
      maxLength={200}
      onBlur={(e) => e.target.value.trim() !== title && onSave(e.target.value.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}
