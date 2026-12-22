import { useMemo } from "react";
import { diffLines } from "@/lib/diff";
import { plural } from "@/lib/format";

/** Only the lines of the two prompts that are not the same. */
export function PromptDiff({ a, b }: { a: string; b: string }) {
  const lines = useMemo(() => diffLines(a, b), [a, b]);
  const changed = lines.filter((line) => line.side !== "both");
  const same = lines.length - changed.length;
  return (
    <div className="comparison-block">
      <h3>Różnice w prompcie</h3>
      {changed.length === 0 ? (
        <p>Model dostał dokładnie ten sam tekst.</p>
      ) : (
        <ul className="prompt-diff">
          {changed.map((line, i) => (
            <li key={i} className={line.side}>
              <b>{line.side.toUpperCase()}</b>
              {line.text}
            </li>
          ))}
        </ul>
      )}
      {same > 0 && changed.length > 0 && (
        <p className="faint">
          {plural(same, "linijka jest wspólna", "linijki są wspólne", "linijek jest wspólnych")}.
        </p>
      )}
    </div>
  );
}
