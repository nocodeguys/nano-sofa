/* The drawn sofa or bed that follows the form, until there is a real picture. */
import type { CSSProperties } from "react";
import { useStudio } from "../context";

const Legs = ({ className }: { className: string }) => (
  <div className={className}>
    <span />
    <span />
    <span />
    <span />
  </div>
);

export function Mockup() {
  const { form, colour, fabric } = useStudio().choices;
  const own = form.color === "custom";
  const tex = fabric?.tex || "linen";
  const hex = own ? form.colorCustomHex : colour?.hex;
  const style = { "--mat-color": hex || "#6F8C68", "--shadow-strength": 0.34 } as CSSProperties;
  const cloth = (
    <>
      <div className={`fabric-overlay ${tex}`} />
      <div className="fabric-sheen" />
    </>
  );
  return (
    <>
      {form.kind === "bed" ? (
        <div
          className={`bed mat-${tex}`}
          style={{ ...style, width: "68%", bottom: "30%" }}
          data-testid="drawing"
        >
          <div className="bed-headboard">{cloth}</div>
          <div className="bed-base">{cloth}</div>
          <div className="bed-mattress" />
          <div className="bed-pillow p1" />
          <div className="bed-pillow p2" />
          {form.bedLegs && <Legs className="bed-legs" />}
        </div>
      ) : (
        <div className={`sofa mat-${tex}`} style={style} data-testid="drawing">
          {cloth}
          <Legs className="sofa-legs" />
        </div>
      )}
      {fabric && (
        <div className="fabric-caption">
          <span className="fc-mat">{fabric.name}</span>
          <span className="fc-dot">·</span>
          <span className="fc-finish">{fabric.finish}</span>
          <span className="fc-sep" />
          <span
            className="fc-chip"
            style={{ background: hex || "conic-gradient(#d8d3c8,#f2eee4,#d8d3c8)" }}
          />
          <span>{own ? "własny odcień" : colour?.name_pl}</span>
          {hex && <span className="fc-hex">{hex}</span>}
        </div>
      )}
    </>
  );
}
