const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const SofaIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...line} aria-hidden="true">
    <path d="M3 14v-3a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3" />
    <path d="M3 18a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2 2 2 0 0 1 2 2v3z" />
    <path d="M21 18a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2 2 2 0 0 0-2 2v3z" />
    <path d="M5 14h14v4H5zM5 18v2M19 18v2" />
  </svg>
);

export const BedIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...line} aria-hidden="true">
    <path d="M2 16V7M22 16v-4a3 3 0 0 0-3-3H10v7M2 13h20M2 19v-3h20v3" />
    <circle cx="6" cy="11" r="2" />
  </svg>
);

export const CopyIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" {...line} aria-hidden="true">
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
  </svg>
);

export const DownloadIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...line} aria-hidden="true">
    <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
  </svg>
);

const INK = "#3A3B37";
const WOOD = "#9B7048";
const METAL = "#7A7770";

export function LegGlyph({ id }: { id: string }) {
  const seat = (height: number, fill = INK) => (
    <rect x="4" y="6" width="32" height={height} rx="3" fill={fill} />
  );
  return (
    <svg width="40" height="32" viewBox="0 0 40 32" aria-hidden="true">
      {id === "keep" && (
        <>
          {seat(12, "#E2DDD0")}
          <text x="20" y="28" fontSize="9" textAnchor="middle" fill={INK} fontFamily="Geist Mono">
            obecne
          </text>
        </>
      )}
      {id === "wood" && (
        <>
          {seat(12)}
          <path d="M10 18 L8 30 M30 18 L32 30" stroke={WOOD} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
      {id === "metal" && (
        <>
          {seat(12)}
          <path d="M10 18 L7 30 M30 18 L33 30" stroke={METAL} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {id === "block" && (
        <>
          {seat(12)}
          <path d="M7 18h6v10H7z M27 18h6v10h-6z" fill={WOOD} />
        </>
      )}
      {id === "hidden" && (
        <>
          {seat(16)}
          <rect x="6" y="22" width="28" height="6" fill="#1A1B19" />
        </>
      )}
      {id === "swivel" && (
        <>
          {seat(10)}
          <path d="M20 16 L20 24" stroke={METAL} strokeWidth="2" />
          <ellipse cx="20" cy="27" rx="9" ry="3" fill={METAL} />
        </>
      )}
    </svg>
  );
}

const FRAME_LINES: Record<string, string> = {
  base: "M8 6h48v28H8z M16 28l10-10 7 7 5-4 10 7 M41 14a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  hero: "M10 28l14 6 30-8-14-5z M10 28v3l14 6 30-8v-3 M40 21V9l14 4v13",
  front:
    "M17 8h30a5 5 0 0 1 5 5v4a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-4a5 5 0 0 1 5-5z M10 22h44a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z",
  side: "M8 32V8h5v15 M10 23h44a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z",
  back: "M17 6h30a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5V11a5 5 0 0 1 5-5z M8 28h48v4H8z",
  top: "M14 30l6-24h24l6 24z M21 8h22v5H21z M16 22h32",
  close: "M14 36V12a8 8 0 0 1 8-8h34 M14 26h42",
  fabric: "M8 10h48M8 17h48M8 24h48M8 31h48",
};

/** The furniture as the camera of this frame sees it. */
export function FrameGlyph({ id }: { id: string }) {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" {...line} strokeWidth={1.4} aria-hidden="true">
      <path d={FRAME_LINES[id]} />
      {id === "fabric" && (
        <path d="M14 6v28M24 6v28M34 6v28M44 6v28M54 6v28" strokeWidth="1.1" strokeDasharray="3 4" />
      )}
    </svg>
  );
}
