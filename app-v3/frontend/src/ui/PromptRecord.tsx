import { useState } from "react";
import { type RenderPicture, useTrace } from "@/api/history";
import { plural } from "@/lib/format";
import { ErrorBox, Spinner } from "./bits";

/** The exact text the model got, loaded when somebody opens it. */
export function PromptRecord({ picture }: { picture: RenderPicture | undefined }) {
  const [open, setOpen] = useState(false);
  const known = !!picture?.has_trace;
  const trace = useTrace(open && known ? picture.generation_id : "");
  if (!known) return <p className="prompt-record">Dokładny prompt nie został zapisany dla tego zdjęcia.</p>;
  return (
    <details className="prompt-record" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Pokaż rzeczywisty prompt</summary>
      {trace.isLoading && <Spinner />}
      <ErrorBox error={trace.error} compact />
      {trace.data && (
        <>
          <pre className="prompt-text">{trace.data.prompt}</pre>
          <p>
            {plural(trace.data.references.length, "obraz", "obrazy", "obrazów")} wysłane do modelu
            {trace.data.references.length > 0 && `: ${trace.data.references.map((r) => r.role).join(", ")}`}
          </p>
        </>
      )}
    </details>
  );
}
