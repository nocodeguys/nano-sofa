/* Form fields of the catalogue. Each shows what the server found wrong in it. */
import { createContext, type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import { Confirm } from "@/ui/Dialog";
import type { Problem } from "./types";

/** The problem a person asked to see; `asked` counts, so the same one can be asked for again. */
export interface Focus {
  path: string;
  asked: number;
}
export const NOWHERE: Focus = { path: "", asked: 0 };

export const Problems = createContext<{ list: Problem[]; focus: Focus }>({ list: [], focus: NOWHERE });

/** Mistakes and advice about one field, e.g. "materials/2/hex". */
export function FieldProblem({ path }: { path: string }) {
  const { list, focus } = useContext(Problems);
  const found = list.filter((p) => p.path === path);
  const place = useRef<HTMLSpanElement>(null);
  const wanted = focus.path === path ? focus.asked : 0;
  useEffect(() => {
    if (wanted) place.current?.scrollIntoView({ block: "center" });
  }, [wanted]);
  if (!found.length) return null;
  return (
    <span ref={place} className="field-problems">
      {found.map((p) => (
        <small key={p.message} className={`field-problem ${p.level}`}>
          {p.message}
        </small>
      ))}
    </span>
  );
}

/** How many mistakes there are inside an entry ("materials/2"). */
export function ProblemBadge({ path }: { path: string }) {
  const count = useContext(Problems).list.filter(
    (p) => p.level === "error" && (p.path === path || p.path.startsWith(`${path}/`)),
  ).length;
  return count ? <span className="problem-badge">do poprawy: {count}</span> : null;
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  wide?: boolean;
  path: string;
}

/** `children` gets the id to put on its input, so that the label belongs to it. */
export function Field({
  label,
  hint,
  wide,
  path,
  children,
}: FieldProps & { children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={wide ? "admin-field wide" : "admin-field"}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small>{hint}</small>}
      <FieldProblem path={path} />
    </div>
  );
}

export function TextField({
  value,
  onChange,
  rows,
  disabled,
  placeholder,
  ...field
}: FieldProps & {
  value: string | null | undefined;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
  placeholder?: string;
}) {
  const shared = { value: value ?? "", disabled, placeholder };
  return (
    <Field {...field}>
      {(id) =>
        rows ? (
          <textarea id={id} {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input id={id} {...shared} onChange={(e) => onChange(e.target.value)} />
        )
      }
    </Field>
  );
}

export function SelectField({
  value,
  onChange,
  options,
  ...field
}: FieldProps & {
  value: string | null | undefined;
  onChange: (value: string) => void;
  options: [value: string, label: string][];
}) {
  const known = options.some(([v]) => v === (value ?? ""));
  return (
    <Field {...field}>
      {(id) => (
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          {!known && <option value={value ?? ""}>{value || "— wybierz —"}</option>}
          {options.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

const HEX = /^#[0-9A-F]{6}$/i;
export const pickerHex = (hex: string | null | undefined) =>
  HEX.test(hex ?? "") ? (hex as string) : "#888888";

export function HexField({
  value,
  onChange,
  ...field
}: FieldProps & { value: string | null | undefined; onChange: (value: string) => void }) {
  return (
    <Field {...field}>
      {(id) => (
        <span className="hex-field">
          <input
            type="color"
            aria-label={`${field.label} — próbnik`}
            value={pickerHex(value)}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
          />
          <input
            id={id}
            className="mono"
            value={value ?? ""}
            placeholder="#RRGGBB"
            onChange={(e) => onChange(e.target.value.trim().toUpperCase())}
          />
        </span>
      )}
    </Field>
  );
}

/** Removing an entry of the draft asks first; `blocked` says why it cannot be removed. */
export function RemoveButton(props: { label: string; name: string; blocked?: string; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="remove-entry">
      <button
        type="button"
        className="admin-text-button danger"
        disabled={!!props.blocked}
        onClick={() => setAsking(true)}
      >
        {props.label}
      </button>
      {props.blocked && <small>{props.blocked}</small>}
      {asking && (
        <Confirm
          title={`${props.label}?`}
          text={`„${props.name}” zniknie ze szkicu. Strony aplikacji zmienią się dopiero po publikacji.`}
          yes="Usuń"
          onYes={() => {
            setAsking(false);
            props.onRemove();
          }}
          onNo={() => setAsking(false)}
        />
      )}
    </div>
  );
}

export function SectionIntro(props: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  path: string;
}) {
  return (
    <div className="section-intro">
      <div>
        <h2>{props.title}</h2>
        <p>{props.children}</p>
        <FieldProblem path={props.path} />
      </div>
      {props.action}
    </div>
  );
}
