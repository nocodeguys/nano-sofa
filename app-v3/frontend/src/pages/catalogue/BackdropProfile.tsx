/* The catalogue look of a backdrop: fixed light, camera to start with, tone correction. */
import { Field, FieldProblem, SelectField } from "./fields";
import { CAMERA, LIGHT, TONE_NUMBERS, TONES } from "./options";
import type { Backdrop } from "./types";

type Tones = Record<string, unknown>;
const DEFAULT_LIGHT = { tod: "noon_neutral", shadow: "soft_diffuse" };
const DEFAULT_CAMERA = { shot: "hero", lens: "85mm_product", dof: "deep", height: "eye" };

const toRgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const toHex = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3
    ? `#${rgb.map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase()
    : "";

function without(values: Tones, key: string): Tones {
  return Object.fromEntries(Object.entries(values).filter(([k]) => k !== key));
}

export function BackdropProfile(props: {
  backdrop: Backdrop;
  path: string;
  onChange: (change: Partial<Backdrop>) => void;
}) {
  const { backdrop, path, onChange } = props;
  const locked = !!backdrop.locks;
  const toggle = () =>
    onChange(
      locked
        ? { locks: null, camera_defaults: null, normalize: null }
        : { locks: DEFAULT_LIGHT, camera_defaults: backdrop.camera_defaults ?? DEFAULT_CAMERA },
    );
  return (
    <fieldset className="profile">
      <legend>Profil katalogowy</legend>
      <label className="check">
        <input type="checkbox" checked={locked} onChange={toggle} />
        Stałe światło katalogowe
        <small>Światło i cień są takie same na każdym zdjęciu, a kreator nie pozwala ich zmienić.</small>
      </label>
      {locked && (
        <>
          <div className="admin-grid">
            {LIGHT.map(({ key, label, options }) => (
              <SelectField
                key={key}
                label={label}
                path={`${path}/locks/${key}`}
                value={backdrop.locks?.[key]}
                options={options}
                onChange={(value) => onChange({ locks: { ...backdrop.locks, [key]: value } })}
              />
            ))}
            {CAMERA.map(({ key, label, options }) => (
              <SelectField
                key={key}
                label={`${label} na start`}
                path={`${path}/camera_defaults/${key}`}
                value={backdrop.camera_defaults?.[key]}
                options={options}
                onChange={(value) =>
                  onChange({ camera_defaults: { ...backdrop.camera_defaults, [key]: value } })
                }
              />
            ))}
          </div>
          <ToneCorrection
            tones={backdrop.normalize ?? null}
            hex={backdrop.hex}
            path={`${path}/normalize`}
            onChange={(normalize) => onChange({ normalize })}
          />
        </>
      )}
    </fieldset>
  );
}

/** Evens out the backdrop after the render, so its shade does not drift between photos. */
function ToneCorrection(props: {
  tones: Tones | null;
  hex: string;
  path: string;
  onChange: (tones: Tones | null) => void;
}) {
  const { tones, path, onChange } = props;
  const start = () => {
    const rgb = /^#[0-9A-F]{6}$/i.test(props.hex) ? toRgb(props.hex) : [250, 250, 250];
    onChange({ background: rgb, top_rgb: rgb, floor_rgb: rgb, calibrate_only: true });
  };
  const set = (key: string, value: unknown) =>
    onChange(value === undefined ? without(tones ?? {}, key) : { ...tones, [key]: value });
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={!!tones} onChange={() => (tones ? onChange(null) : start())} />
        Korekta tła po renderze
        <small>Wyrównuje odcień tła do podanych kolorów, żeby nie różnił się między zdjęciami.</small>
      </label>
      <FieldProblem path={path} />
      {tones && (
        <details className="tones">
          <summary>Kolory i cień korekty</summary>
          <div className="admin-grid thirds">
            {TONES.map(({ key, label }) => (
              <ToneColour
                key={key}
                label={label}
                path={`${path}/${key}`}
                value={toHex(tones[key])}
                onChange={(hex) => set(key, hex ? toRgb(hex) : undefined)}
              />
            ))}
            {TONE_NUMBERS.map(({ key, label, step }) => (
              <Field key={key} label={label} path={`${path}/${key}`}>
                {(id) => (
                  <input
                    id={id}
                    type="number"
                    step={step}
                    placeholder="domyślnie"
                    value={typeof tones[key] === "number" ? tones[key] : ""}
                    onChange={(e) => set(key, e.target.value === "" ? undefined : Number(e.target.value))}
                  />
                )}
              </Field>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

function ToneColour(props: { label: string; path: string; value: string; onChange: (hex: string) => void }) {
  return (
    <Field label={props.label} path={props.path}>
      {(id) => (
        <span className="hex-field">
          <input
            id={id}
            type="color"
            value={props.value || "#FAFAFA"}
            onChange={(e) => props.onChange(e.target.value.toUpperCase())}
          />
          {props.value ? (
            <>
              <code>{props.value}</code>
              <button
                type="button"
                className="icon-delete"
                aria-label={`${props.label} — wróć do domyślnego`}
                onClick={() => props.onChange("")}
              >
                ×
              </button>
            </>
          ) : (
            <small>domyślnie</small>
          )}
        </span>
      )}
    </Field>
  );
}
