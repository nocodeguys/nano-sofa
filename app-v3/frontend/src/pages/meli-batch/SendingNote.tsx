import { plural } from "@/lib/format";
import type { useUploads } from "@/lib/useUploads";

/** Photos on their way to the server. Failed ones stay here with the reason. */
export function SendingNote({ uploads }: { uploads: ReturnType<typeof useUploads> }) {
  const failed = uploads.list.filter((s) => s.error);
  const going = uploads.list.length - failed.length;
  if (!uploads.list.length) return null;
  const share = uploads.list.reduce((sum, s) => sum + (s.error ? 0 : s.share), 0) / Math.max(1, going);
  return (
    <div className="mb-sending" role="status">
      {going > 0 && (
        <>
          <div>
            Wysyłam {plural(going, "zdjęcie", "zdjęcia", "zdjęć")}… nie zamykaj strony{" "}
            <button type="button" className="meli-own" onClick={uploads.stop}>
              przerwij
            </button>
          </div>
          <progress max={1} value={share} aria-label="Wysyłanie zdjęć" />
        </>
      )}
      {failed.length > 0 && (
        <div className="ed-err compact">
          Nie udało się wysłać: {failed.map((s) => `${s.file.name} (${s.error})`).join(", ")}
          <button type="button" className="ghost-btn" onClick={uploads.retry}>
            Wyślij ponownie
          </button>
        </div>
      )}
    </div>
  );
}
