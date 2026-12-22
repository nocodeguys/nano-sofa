import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, call } from "@/api/client";
import { dateTime, plural } from "@/lib/format";
import { ErrorBox, Spinner } from "@/ui/bits";
import { Confirm } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";
import { Changes } from "./Changes";
import { SectionIntro } from "./fields";
import type { Undo, Version } from "./types";
import type { Draft } from "./useDraft";

const AT_ONCE = 20;

function useVersions() {
  return useInfiniteQuery({
    queryKey: ["catalogue", "versions"],
    queryFn: ({ pageParam }) =>
      call(
        api.GET("/api/catalogue/versions", { params: { query: { limit: AT_ONCE, before: pageParam } } }),
      ) as Promise<Version[]>,
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => (page.length === AT_ONCE ? page.at(-1)?.id : undefined),
  });
}

export function History({ draft, onRestored }: { draft: Draft; onRestored: (undo: Undo) => void }) {
  const versions = useVersions();
  const toast = useToast();
  const [asking, setAsking] = useState<Version | null>(null);
  const current = draft.state?.published_id ?? 0;
  const run = <T,>(work: Promise<T>, done: (answer: T) => void) =>
    work.then(done).catch((e: Error) => toast(e.message, "error"));
  if (versions.isPending) return <Spinner />;
  return (
    <section className="admin-list" aria-label="Historia">
      <SectionIntro title="Historia" path="history">
        Każda publikacja zostaje na liście. Przywrócenie publikuje kopię starszej wersji, więc też można je
        cofnąć. Szkic zostaje bez zmian.
      </SectionIntro>
      <ErrorBox error={versions.error} onRetry={() => versions.refetch()} />
      {versions.data?.pages.flat().map((version) => (
        <article key={version.id} className="collection-card" aria-label={`Wersja ${version.id}`}>
          <div className="collection-head">
            <div>
              <h3>
                {version.note || (version.author ? "Bez notatki" : "Katalog startowy")}{" "}
                {version.current && <span className="repo-pill ok">obecna</span>}
              </h3>
              <small>
                wersja {version.id} · {dateTime(version.published_at)}
                {version.author && ` · ${version.author}`}
              </small>
            </div>
            {!version.current && (
              <div className="repo-actions">
                <button
                  type="button"
                  className="admin-button secondary"
                  disabled={!!draft.state?.draft || draft.dirty}
                  title={
                    draft.state?.draft
                      ? "Najpierw opublikuj albo odrzuć obecny szkic."
                      : "Otwiera tę wersję jako szkic"
                  }
                  onClick={() =>
                    run(draft.editVersion(version.id), () =>
                      toast(`Szkic zawiera teraz wersję ${version.id}.`),
                    )
                  }
                >
                  Popraw w szkicu
                </button>
                <button type="button" className="admin-button secondary" onClick={() => setAsking(version)}>
                  Przywróć tę wersję
                </button>
              </div>
            )}
          </div>
          {version.changes.length > 0 && (
            <details className="version-changes">
              <summary>
                {plural(version.changes.length, "zmiana", "zmiany", "zmian")}: {summary(version)}
              </summary>
              <Changes changes={version.changes} />
            </details>
          )}
        </article>
      ))}
      {versions.hasNextPage && (
        <button
          type="button"
          className="admin-button secondary"
          disabled={versions.isFetchingNextPage}
          onClick={() => versions.fetchNextPage()}
        >
          Pokaż starsze
        </button>
      )}
      {asking && (
        <Confirm
          title={`Przywrócić wersję ${asking.id}?`}
          text="Od następnego renderu wszyscy będą używać tamtych opisów, zdjęć i modeli."
          yes="Przywróć"
          onNo={() => setAsking(null)}
          onYes={() => {
            setAsking(null);
            run(draft.restore(asking.id, current), (answer) =>
              onRestored({ to: current, from: answer.published_id }),
            );
          }}
        />
      )}
    </section>
  );
}

function summary(version: Version): string {
  const texts = version.changes.slice(0, 3).map((c) => c.text);
  return texts.join(", ") + (version.changes.length > texts.length ? "…" : "");
}
