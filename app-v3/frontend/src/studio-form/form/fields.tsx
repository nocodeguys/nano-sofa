/* Small inputs of the studio form, each with its label. */
import { type ReactNode, useId } from "react";
import type { Option } from "@/lib/options";
import { normalizeHex, typedHex } from "../catalogue";

export function Labelled(props: { label: ReactNode; note?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label className="field-lbl" htmlFor={id}>
        {props.label}
      </label>
      {props.children(id)}
      {props.note && <div className="sf-note mono">{props.note}</div>}
    </div>
  );
}

export function Select(props: {
  label: ReactNode;
  value: string;
  options: Option[];
  onChange: (id: string) => void;
  disabled?: boolean;
  title?: string;
  note?: ReactNode;
}) {
  return (
    <Labelled label={props.label} note={props.note}>
      {(id) => (
        <select
          id={id}
          className="select"
          value={props.value}
          disabled={props.disabled}
          title={props.title}
          onChange={(e) => props.onChange(e.target.value)}
        >
          {props.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
    </Labelled>
  );
}

export function TextInput(props: {
  label: ReactNode;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  maxLength?: number;
  note?: ReactNode;
}) {
  return (
    <Labelled label={props.label} note={props.note}>
      {(id) => (
        <input
          id={id}
          className="input"
          value={props.value}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Labelled>
  );
}

/** A colour by eye and by its exact number. */
export function HexInput(props: {
  value: string;
  onChange: (hex: string) => void;
  onEnter?: () => void;
  start: string;
  placeholder?: string;
  children?: ReactNode;
}) {
  return (
    <div className="sf-hex">
      <input
        type="color"
        aria-label="Wybierz kolor"
        value={normalizeHex(props.value) || props.start}
        onChange={(e) => props.onChange(e.target.value.toUpperCase())}
      />
      <input
        type="text"
        className="input"
        aria-label="Kolor HEX"
        placeholder={props.placeholder ?? "#RRGGBB"}
        value={props.value}
        onChange={(e) => {
          const hex = typedHex(e.target.value);
          if (hex !== null) props.onChange(hex);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          props.onEnter?.();
        }}
      />
      {props.children}
    </div>
  );
}

/** Buttons of which one is on. */
export function Chips(props: {
  label: string;
  value: string;
  options: Option[];
  onChange: (id: string) => void;
}) {
  return (
    <>
      <div className="field-lbl">{props.label}</div>
      <fieldset className="chip-row sf-plain" aria-label={props.label}>
        {props.options.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.hint}
            aria-pressed={o.id === props.value}
            className={`chip${o.id === props.value ? " on" : ""}`}
            onClick={() => props.onChange(o.id)}
          >
            {o.name}
          </button>
        ))}
      </fieldset>
    </>
  );
}
