/* The room with a bed standing in it, and the sliders that move the bed. */
import { type CSSProperties, useEffect, useRef } from "react";
import type { Bed, Place } from "./model";
import { clamp, drawPreview, MARGIN, type Placed, useCut } from "./place";

export function BedPreview(props: {
  room: HTMLImageElement;
  photoUrl?: string;
  maskUrl?: string;
  bed?: Bed;
  place: Place;
  width?: number;
  label: string;
  style?: CSSProperties;
}) {
  const { room, bed, place, width = 640 } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const cut = useCut(props.photoUrl, props.maskUrl);
  useEffect(() => {
    if (ref.current) drawPreview(ref.current, room, cut, bed, place);
  }, [room, cut, bed, place]);
  return (
    <canvas
      ref={ref}
      width={width}
      height={Math.round((width * room.naturalHeight) / room.naturalWidth)}
      role="img"
      aria-label={props.label}
      data-ready={cut ? "" : undefined}
      style={props.style}
    />
  );
}

export function PlaceSliders(props: { place: Placed; onMove: (place: Place) => void }) {
  const { width, centre, feet, limit } = props.place;
  const move = (change: Partial<Place>) => props.onMove({ width, centre, feet, ...change });
  return (
    <div className="ms-sliders">
      <Slider
        label="szerokość łóżka"
        value={width}
        min={Math.min(0.2, limit)}
        max={limit}
        onChange={(v) => move({ width: clamp(v, 0.1, 1) })}
      />
      <Slider label="lewo / prawo" value={centre} min={0} max={1} onChange={(v) => move({ centre: v })} />
      <Slider
        label="linia podłogi"
        value={feet}
        min={0.5}
        max={1 - MARGIN}
        onChange={(v) => move({ feet: v })}
      />
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step="0.005"
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <span className="mono">{Math.round(props.value * 100)}%</span>
    </label>
  );
}
