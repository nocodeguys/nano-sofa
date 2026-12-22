import { Section } from "@/ui/bits";
import { PhotoPicker } from "@/ui/PhotoPicker";
import { backgroundPatch } from "../camera";
import type { Background } from "../catalogue";
import { useStudio } from "../context";
import { TextInput } from "./fields";

const GROUPS: { kind: Background["kind"]; label: string; sub: string }[] = [
  { kind: "backdrop", label: "Cyklorama / studio", sub: "jednolite tło, cień kontaktowy" },
  { kind: "scene", label: "Wnętrze", sub: "aranżowana scena lifestyle" },
  { kind: "custom", label: "Własne zdjęcie", sub: "Twoje zdjęcie jako scena" },
];

export function BackgroundSection() {
  const { catalogue, choices, set, setKeepRoom } = useStudio();
  const { form, background } = choices;
  const pick = (to: Background) => set(backgroundPatch(background, to));
  const listed = catalogue.backgrounds.filter((b) => b.kind === background.kind);
  return (
    <Section
      id="section-01"
      num="01"
      title="Tło"
      summary={`${background.name}${background.locked ? " · katalog" : ""}`}
      help="Jedno miejsce na tło. Cyklorama to studio — te z dopiskiem „katalog” blokują światło, obiektyw i wysokość kamery, a render jest potem normalizowany do profilu. Wnętrze to scena lifestyle. Własne zdjęcie wgrywasz tutaj."
    >
      <div className="mode-switch sf-three">
        {GROUPS.map((g) => (
          <button
            type="button"
            key={g.kind}
            aria-pressed={background.kind === g.kind}
            className={background.kind === g.kind ? "selected" : ""}
            onClick={() => {
              const first = catalogue.backgrounds.find((b) => b.kind === g.kind);
              if (first) pick(first);
              set({ refsLock: false });
              setKeepRoom(false);
            }}
          >
            <span className="mode-title">{g.label}</span>
            <span className="mode-sub">{g.sub}</span>
          </button>
        ))}
      </div>

      <div className="env-grid sf-gap">
        {listed.map((b) => (
          <button
            type="button"
            key={b.id}
            aria-pressed={form.bg === b.id}
            className={`env${form.bg === b.id ? " sel" : ""}${b.transparent ? " checker" : ""}`}
            onClick={() => pick(b)}
          >
            <span className="env-thumb" style={{ background: b.preview }}>
              {b.kind === "scene" && (
                <>
                  <span className="floor" style={{ background: b.floor }} />
                  <span className="prop" />
                </>
              )}
              {b.kind === "custom" && <span className="upload-icon">+</span>}
            </span>
            <span className="env-meta">
              <span className="env-name">
                {b.name}
                {b.locked && " · katalog"}
              </span>
              <span className="env-prop">{b.kind === "backdrop" ? b.hex || "PNG z alfą" : b.prop}</span>
            </span>
          </button>
        ))}
      </div>

      {background.note && <div className="sf-note mono">{background.note}</div>}
      {background.locked && (
        <div className="sf-box">
          <strong>Tło katalogowe:</strong> światło jest zablokowane (południe, miękkie cienie), a render hero
          jest normalizowany do profilu. Kadr, obiektyw, głębia i region detalu są Twoje — obiektyw startuje
          od 85 mm, f/8; kontrakt kadrowania działa dla ujęcia hero.
        </div>
      )}
      {background.kind === "custom" && (
        <div className="env-custom">
          <PhotoPicker
            testId="room-photo"
            photo={form.bgPhoto}
            onPhoto={(bgPhoto) => set({ bgPhoto })}
            title="Wgraj zdjęcie tła"
            hint="model umieści produkt w tym wnętrzu i dopasuje światło"
          />
          <TextInput
            label="notatka"
            value={form.bgNote}
            placeholder="np. salon na poddaszu, popołudnie"
            onChange={(bgNote) => set({ bgNote })}
          />
        </div>
      )}
    </Section>
  );
}
