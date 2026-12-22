/* A place of its own for one photo: a bunk bed, or a bed photographed from another side. */
import { useState } from "react";
import type { Item } from "@/api/types";
import { ErrorBox } from "@/ui/bits";
import { Dialog } from "@/ui/Dialog";
import { BedPreview, PlaceSliders } from "./BedPreview";
import { about, type Bed, type Place, pictureOf } from "./model";
import { widthLimit } from "./place";

export function OwnPlace(props: {
  item: Item;
  room: HTMLImageElement;
  bed: Bed;
  common: Place;
  price: number;
  onSave: (place: Place | null, render: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { item, room, bed, common } = props;
  const own = (item.params.place ?? null) as Place | null;
  const [place, setPlace] = useState<Place>(own ?? common);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const limit = widthLimit([bed], room.naturalWidth / room.naturalHeight, place.feet);
  const placed = { ...place, width: Math.min(place.width, limit), limit };
  const save = (value: Place | null, render: boolean) => async () => {
    setBusy(true);
    setError(null);
    try {
      await props.onSave(value, render);
      props.onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  const { limit: _limit, ...mine } = placed;
  return (
    <Dialog title={`Ustawienie tylko dla: ${item.name}`} onClose={props.onClose}>
      <BedPreview
        room={room}
        photoUrl={item.upload?.url}
        maskUrl={pictureOf(item, "mask")?.mask_url}
        bed={bed}
        place={placed}
        label="Podgląd własnego ustawienia"
        style={{ width: "100%", borderRadius: 8, display: "block" }}
      />
      <PlaceSliders place={placed} onMove={setPlace} />
      <p className="hint">To zdjęcie nie będzie już szło za wspólnym ustawieniem partii.</p>
      <ErrorBox error={error} />
      <div className="dialog-actions">
        {own && (
          <button type="button" className="ghost-btn" disabled={busy} onClick={save(null, false)}>
            Wróć do wspólnego
          </button>
        )}
        <button type="button" className="ghost-btn" disabled={busy} onClick={save(mine, false)}>
          Zapisz
        </button>
        <button type="button" className="primary-btn" disabled={busy} onClick={save(mine, true)}>
          Zapisz i zrób tło · {about(props.price)}
        </button>
      </div>
    </Dialog>
  );
}
