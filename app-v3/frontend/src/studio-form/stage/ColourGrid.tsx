/* All colours of the catalogue as small squares: the groups first, then each collection. */
import { Fragment } from "react";
import type { Colour } from "@/api/types";
import type { StudioCatalogue } from "../catalogue";

/** Dark letters on a pale colour, light ones on a dark one. */
function isPale(hex: string): boolean {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return 0.3 * r + 0.59 * g + 0.11 * b > 165;
}

export function ColourSquare(props: {
  name: string;
  hex: string;
  title?: string;
  selected: boolean;
  badge?: string;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className={`sf-square${props.selected ? " on" : ""}`}
      style={{ background: props.hex }}
      title={props.title ?? props.name}
      aria-pressed={props.selected}
      disabled={props.disabled}
      onClick={props.onPick}
    >
      {props.badge && <span className="sf-badge">{props.badge}</span>}
      <span className={`sf-square-name${isPale(props.hex) ? " dark" : ""}`}>{props.name}</span>
    </button>
  );
}

export function ColourGrid(props: {
  catalogue: StudioCatalogue;
  selected: string[];
  badge?: (id: string) => string;
  full?: boolean;
  onPick: (colour: Colour) => void;
  children?: React.ReactNode;
}) {
  const square = (c: Colour) => {
    const on = props.selected.includes(c.id);
    return (
      <ColourSquare
        key={c.id}
        name={c.name_pl}
        hex={c.hex}
        selected={on}
        badge={on ? props.badge?.(c.id) : undefined}
        disabled={props.full && !on}
        onPick={() => props.onPick(c)}
      />
    );
  };
  return (
    <div className="sf-squares">
      {props.catalogue.groups.map(square)}
      {props.catalogue.collections.map((c) => (
        <Fragment key={c.id}>
          <div className="sf-squares-label">
            {c.name}
            {c.fabric && ` · ${c.fabric.name}`}
          </div>
          {c.colours.map(square)}
        </Fragment>
      ))}
      {props.children}
    </div>
  );
}
