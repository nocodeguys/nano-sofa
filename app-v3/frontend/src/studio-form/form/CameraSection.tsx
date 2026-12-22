import {
  CAMERA_HEIGHTS,
  CAMERA_YAWS,
  DEPTHS_OF_FIELD,
  LENSES,
  SHADOWS,
  SHOT_TYPES,
  TIMES_OF_DAY,
} from "@/lib/options";
import { Section } from "@/ui/bits";
import { framePatch, framesFor, matchFrame, regionsFor, shotPatch } from "../camera";
import { useStudio } from "../context";
import { likeBase } from "../form";
import { FrameGlyph } from "../icons";
import { FrameSet } from "./FrameSet";
import { Chips, Select } from "./fields";

export function CameraSection() {
  const { choices, set } = useStudio();
  const { form, background } = choices;
  const frames = framesFor(form.kind);
  const asBase = likeBase(form);
  const frame = asBase ? null : matchFrame(form);
  const lens = LENSES.find((l) => l.id === form.lens)?.name.split(" — ")[0] ?? "—";
  const summary = asBase ? "jak na zdjęciu bazowym" : `${frame?.name ?? "własne ustawienia"} · ${lens}`;
  const tile = (id: string, name: string, hint: string, pick: () => void, on: boolean, missing = false) => (
    <button
      type="button"
      key={id}
      className={`cam frame${on ? " sel" : ""}${missing ? " off" : ""}`}
      aria-pressed={on}
      disabled={missing}
      title={missing ? "wgraj najpierw zdjęcie bazowe (sekcja 02)" : undefined}
      onClick={pick}
    >
      <span className="frame-glyph">
        <FrameGlyph id={id} />
      </span>
      <span className="cam-meta">
        <span className="cam-name">{name}</span>
        {hint && <span className="cam-prop">{hint}</span>}
      </span>
    </button>
  );
  return (
    <Section
      num="08"
      title="Kadr"
      summary={summary}
      help="Wybierz jeden kadr na render. Pełna karta produktu to zwykle te siedem ujęć plus aranżacja we wnętrzu (tło z sekcji 01)."
    >
      <div className="cam-grid frame-grid">
        {tile(
          "base",
          "Jak na zdjęciu",
          "kąt z sekcji 02",
          () => set({ preserveBaseCamera: true }),
          asBase,
          !form.base,
        )}
        {frames.map((f) =>
          tile(f.id, f.name, f.hint, () => set(framePatch(f, background)), frame?.id === f.id),
        )}
      </div>
      <FrameSet count={frames.length} />
      <details className="cam-advanced">
        <summary>Ustawienia zaawansowane — kadr, obiektyw, światło</summary>
        <fieldset className="sf-plain sf-gap" disabled={asBase}>
          <Shot />
        </fieldset>
        <Light />
      </details>
    </Section>
  );
}

function Shot() {
  const { choices, set } = useStudio();
  const { form } = choices;
  const regions = regionsFor(form.shot, form.kind);
  // a macro fills the frame wherever the camera stands
  const macro = form.shot === "detail_fabric" || form.shot === "detail_corner";
  return (
    <>
      <Chips
        label="typ kadru"
        value={form.shot}
        options={SHOT_TYPES}
        onChange={(shot) => set(shotPatch(shot, form))}
      />
      {regions && (
        <div className="sf-gap">
          <Chips
            label={form.shot === "close_up" ? "obszar zbliżenia" : "obszar detalu"}
            value={form.detailRegion}
            options={regions}
            onChange={(detailRegion) => set({ detailRegion })}
          />
        </div>
      )}
      <div className="tri-row">
        <Select
          label="kąt"
          value={form.yaw}
          options={CAMERA_YAWS}
          disabled={macro}
          onChange={(yaw) => set({ yaw })}
        />
        <Select
          label="wysokość kamery"
          value={form.height}
          options={CAMERA_HEIGHTS}
          disabled={macro}
          onChange={(height) => set({ height })}
        />
        <Select
          label="głębia ostrości"
          value={form.dof}
          options={DEPTHS_OF_FIELD}
          onChange={(dof) => set({ dof })}
        />
      </div>
    </>
  );
}

function Light() {
  const { choices, set } = useStudio();
  const { form, background } = choices;
  const { locked } = background;
  const by = locked ? " · katalog" : "";
  const title = locked ? "zablokowane przez tło katalogowe" : undefined;
  return (
    <div className="tri-row">
      <Select label="ogniskowa" value={form.lens} options={LENSES} onChange={(lens) => set({ lens })} />
      <Select
        label={`pora dnia${by}`}
        value={locked ? "noon_neutral" : form.tod}
        options={TIMES_OF_DAY}
        disabled={locked}
        title={title}
        onChange={(tod) => set({ tod })}
      />
      <Select
        label={`cienie${by}`}
        value={locked ? "soft_diffuse" : form.shadow}
        options={SHADOWS}
        disabled={locked}
        title={title}
        onChange={(shadow) => set({ shadow })}
      />
    </div>
  );
}
