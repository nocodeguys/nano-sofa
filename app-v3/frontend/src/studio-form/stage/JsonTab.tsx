/* "•••": exactly what goes to the engine. */
import { useState } from "react";
import { Ic } from "@/ui/bits";
import { useStudio } from "../context";
import { CopyIcon } from "../icons";
import { preview } from "../request";

const TOKEN = /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;
const COLOURS = ["jk", "js", "jb", "jn"];

function coloured(json: string) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const match of json.matchAll(TOKEN)) {
    const kind = COLOURS[match.slice(1).findIndex((group) => group !== undefined)];
    parts.push(json.slice(at, match.index));
    parts.push(
      <span key={match.index} className={kind}>
        {match[0]}
      </span>,
    );
    at = match.index + match[0].length;
  }
  return [...parts, json.slice(at)];
}

export function JsonTab() {
  const { choices, lastRender } = useStudio();
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(preview(choices, lastRender), null, 2);
  async function copy() {
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  }
  return (
    <div className="stage-json">
      <div className="stage-json-head">
        <button type="button" className={`stage-json-copy${copied ? " ok" : ""}`} onClick={copy}>
          {copied ? Ic.check : <CopyIcon />} {copied ? "Skopiowano" : "Kopiuj"}
        </button>
      </div>
      <pre>
        <code>{coloured(json)}</code>
      </pre>
    </div>
  );
}
