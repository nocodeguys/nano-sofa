/* Small pieces every page uses. The class names come from styles/studio.css. */
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import type { Step } from "@/api/types";

export function Spinner({ page = false, label = "Wczytuję…" }: { page?: boolean; label?: string }) {
  return (
    <output className={page ? "center-note" : "inline-note"}>
      <span className="spin" aria-hidden="true" /> {label}
    </output>
  );
}

/** Page introduction: a small line in capitals and one short paragraph. */
export function PageIntro({
  eyebrow,
  children,
  aside,
}: {
  eyebrow?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="page-intro">
      <div>
        {eyebrow && <div className="page-intro-eyebrow">{eyebrow}</div>}
        <p>{children}</p>
      </div>
      {aside}
    </div>
  );
}

/** A numbered card of the right-hand form. */
export function Section(props: {
  num: string;
  title: string;
  summary?: ReactNode;
  help?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="section" id={props.id} aria-label={props.title}>
      <div className="sec-head">
        <div className="num">{props.num}</div>
        <div className="title serif">{props.title}</div>
        <div className="summary">{props.summary}</div>
      </div>
      {props.help && <p className="sec-help">{props.help}</p>}
      <div className="sec-body">{props.children}</div>
    </section>
  );
}

/** One choice out of a few, as joined buttons. */
export function Choice<T extends string | number>(props: {
  label?: string;
  value: T;
  /** `unavailable`: the reason this one cannot be chosen now */
  options: { value: T; label: ReactNode; title?: string; unavailable?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <>
      {props.label && <div className="field-lbl">{props.label}</div>}
      <fieldset className="seg" disabled={props.disabled} aria-label={props.label}>
        {props.options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            title={o.unavailable || o.title}
            disabled={!!o.unavailable}
            aria-pressed={o.value === props.value}
            className={o.value === props.value ? "on" : ""}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </fieldset>
    </>
  );
}

/** Any failure: a thrown error, or a step that ended with one. */
export function ErrorBox({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}) {
  if (!error) return null;
  const step = typeof error === "object" && "error_code" in error ? (error as Step) : null;
  const message = step ? step.error : (error as Error).message;
  const detail = step ? step.error_detail : error instanceof ApiError ? error.detail : "";
  return (
    <div className={`ed-err${compact ? " compact" : ""}`} role="alert">
      {message}
      {detail && !compact && <div className="ed-err-detail">{detail}</div>}
      {onRetry && (
        <button type="button" className="ghost-btn" onClick={onRetry}>
          Ponów
        </button>
      )}
    </div>
  );
}

export const Ic = {
  sparkle: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill="currentColor" />
    </svg>
  ),
  upload: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
    </svg>
  ),
  check: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  ),
  close: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
};
