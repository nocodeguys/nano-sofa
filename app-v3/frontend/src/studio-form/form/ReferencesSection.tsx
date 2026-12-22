import { type ReactNode, useRef } from "react";
import type { Upload } from "@/api/types";
import { thumb } from "@/lib/batch";
import { useHoldOrders } from "@/lib/uploading";
import { type Sending, useUploads } from "@/lib/useUploads";
import { Ic, Section } from "@/ui/bits";
import { PHOTO_TYPES } from "@/ui/PhotoPicker";
import { useStudio } from "../context";
import { pictureBudget } from "../request";

const MAX_SLOTS = 6; // more would not fit, whatever the model takes

export function ReferencesSection() {
  const { choices, set, lastRender } = useStudio();
  const { form, model, background } = choices;
  const slotOf = useRef(new Map<File, number>());
  const put = (slot: number, photo: Upload | null) =>
    set(({ refs }) => ({
      refs: Array.from({ length: MAX_SLOTS }, (_, i) => (i === slot ? photo : (refs[i] ?? null))),
    }));
  const uploads = useUploads((photo, file) => put(slotOf.current.get(file) ?? 0, photo));
  useHoldOrders(uploads.busy);
  if (background.locked) return null; // a catalogue backdrop takes no references

  // the base photo always takes one place
  const slots = Math.min(MAX_SLOTS, Math.max(0, (model.max_refs || 3) - 1));
  const filled = form.refs.filter(Boolean).length;
  const budget = pictureBudget(choices, lastRender);
  return (
    <Section
      num="09"
      title="Referencje"
      summary={slots === 0 ? "n/d" : `${filled} / ${slots}`}
      help={
        slots === 0
          ? "Wybrany model nie przyjmuje dodatkowych referencji — wystarczy samo zdjęcie bazowe."
          : `Maks. ${slots} dodatkowe obrazy dla wybranego modelu. Wybierz najtrafniejsze kadry, nie cały moodboard.`
      }
    >
      <div className="sf-box">
        <strong>
          Do modelu pójdzie {budget.sent.length} z {budget.cap}:
        </strong>{" "}
        {budget.sent.map((r, i) => `${i + 1}. ${r.label}`).join(" · ")}
        {budget.dropped.length > 0 && (
          <span className="sf-warn">
            {" "}
            — {budget.dropped.length} ponad limit modelu ({budget.dropped.map((r) => r.label).join(", ")})
          </span>
        )}
      </div>
      {slots > 0 && (
        <>
          <div className="refs">
            {Array.from({ length: slots }, (_, slot) => (
              <Slot
                key={slot}
                number={slot + 1}
                photo={form.refs[slot] ?? null}
                sending={uploads.list.findLast((s) => slotOf.current.get(s.file) === slot)}
                onFile={(file) => {
                  slotOf.current.set(file, slot);
                  uploads.add([file]);
                }}
                onClear={() => put(slot, null)}
              />
            ))}
          </div>
          <label className={`sf-lock${filled ? "" : " off"}`}>
            <input
              type="checkbox"
              checked={filled > 0 && form.refsLock}
              disabled={filled === 0}
              onChange={(e) => set({ refsLock: e.target.checked })}
            />
            <LockText ready={filled > 0} />
          </label>
        </>
      )}
    </Section>
  );
}

function LockText({ ready }: { ready: boolean }): ReactNode {
  return (
    <span>
      <strong>Użyj referencji jako wzorca</strong>
      {ready
        ? " — referencja staje się źródłem prawdy dla kąta kamery, kadrowania, oświetlenia, cieni i sceny. Ustawienia z sekcji 01 Tło i 08 Kadr są wtedy ignorowane. Kolor, materiał, nogi i rozmiar nadal pochodzą z kreatora."
        : " — wgraj najpierw referencję w slot powyżej, żeby włączyć tę opcję."}
    </span>
  );
}

function Slot(props: {
  number: number;
  photo: Upload | null;
  sending?: Sending;
  onFile: (file: File) => void;
  onClear: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { photo, sending, number } = props;
  const take = (files: FileList | null) => files?.[0] && props.onFile(files[0]);
  return (
    <div
      className={`ref-slot${photo ? " filled" : ""}`}
      style={photo ? { background: `url("${thumb(photo.url, 240)}") center / cover` } : undefined}
    >
      <button
        type="button"
        className="sf-cover"
        aria-label={photo ? `Zmień referencję ${number}` : `Wgraj referencję ${number}`}
        title={photo ? `${photo.name} · kliknij aby zmienić` : `slot ${number} — kliknij aby wgrać`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          take(e.dataTransfer.files);
        }}
      >
        {sending ? (
          <span role={sending.error ? "alert" : undefined}>
            {sending.error || `${Math.round(sending.share * 100)}%`}
          </span>
        ) : (
          !photo && (
            <span>
              <span className="sf-plus">+</span>
              slot {number}
            </span>
          )
        )}
      </button>
      {photo && (
        <button
          type="button"
          className="sf-x"
          aria-label={`Usuń referencję ${number}`}
          onClick={props.onClear}
        >
          {Ic.close}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
