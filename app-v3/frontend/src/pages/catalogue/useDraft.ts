/* The shared draft: edits show at once and are saved a moment later.

   Only one request runs at a time, and every one names the revision it was made
   from. When somebody else saved first, the server refuses (409): the edits stay
   on the screen and the person decides what to do with them. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, call, sendFile } from "@/api/client";
import { merge, same } from "./merge";
import type { Area, CatalogueState, ListName, Lists, MeliColour, Payload } from "./types";

const KEY = ["catalogue", "state"];
const SAVE_AFTER_MS = 800;
const LOOK_EVERY_MS = 20_000;
const CONFLICT = "CATALOGUE_CONFLICT";

/** Edits the server does not have yet, and the state they were made on. */
interface Unsaved {
  base: CatalogueState;
  payload: Payload;
}

const answerOf = async (request: Promise<unknown>) => (await request) as CatalogueState;

export function useDraft() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => answerOf(call(api.GET("/api/catalogue"))),
    refetchInterval: LOOK_EVERY_MS,
  });
  const [unsaved, setUnsaved] = useState<Unsaved | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const mine = useRef<Unsaved | null>(null);
  const stopped = useRef(false); // after a conflict, until the person decided
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const actions = useMemo(() => {
    const latest = () => client.getQueryData<CatalogueState>(KEY);
    const keep = (next: Unsaved | null) => {
      mine.current = next;
      setUnsaved(next);
    };

    /** Show the server's answer; what was typed while it travelled is put on top. */
    function accept(answer: CatalogueState, sent?: Payload) {
      const published = latest()?.published_id;
      client.setQueryData(KEY, answer);
      client.invalidateQueries({ queryKey: ["app-config"] });
      if (published !== answer.published_id) {
        client.invalidateQueries({ queryKey: ["engine"] });
        client.invalidateQueries({ queryKey: ["catalogue", "versions"] });
      }
      const now = mine.current;
      if (!now) return;
      const payload = merge(sent ?? now.base.payload, now.payload, answer.payload);
      keep(same(payload, answer.payload) ? null : { base: answer, payload });
    }

    function inLine<T>(work: () => Promise<T>): Promise<T> {
      const next = line.current.then(async () => {
        setSaving(true);
        try {
          const result = await work();
          setError(null);
          return result;
        } catch (e) {
          if (e instanceof ApiError && e.code === CONFLICT) {
            await client.refetchQueries({ queryKey: KEY });
            // Without edits of our own the fresh state is all there is to know.
            stopped.current = mine.current !== null;
          }
          if (mine.current) setError(e as ApiError);
          throw e;
        } finally {
          setSaving(false);
        }
      });
      line.current = next.catch(() => undefined);
      return next;
    }

    function save(): Promise<void> {
      clearTimeout(timer.current);
      return inLine(async () => {
        const sent = mine.current;
        if (!sent) return;
        const body = { revision: sent.base.revision, payload: sent.payload };
        accept(await answerOf(call(api.PUT("/api/catalogue/draft", { body }))), sent.payload);
      });
    }

    /** Anything else than typing: first save what was typed, then ask with the newest revision. */
    async function ask(request: (revision: number) => Promise<unknown>): Promise<CatalogueState> {
      await save();
      return inLine(async () => {
        const answer = await answerOf(request(latest()?.revision ?? 0));
        accept(answer);
        return answer;
      });
    }

    function edit(change: (old: Payload) => Payload) {
      const base = mine.current?.base ?? latest();
      if (!base) return;
      keep({ base, payload: change(mine.current?.payload ?? base.payload) });
      clearTimeout(timer.current);
      if (!stopped.current) timer.current = setTimeout(() => save().catch(() => undefined), SAVE_AFTER_MS);
    }

    return {
      edit,
      save,
      /** Change one of the lists: edits.list("materials", (old) => …) */
      list<N extends ListName>(name: N, change: (old: Lists[N]) => Lists[N]) {
        edit((old) => ({ ...old, catalog: { ...old.catalog, [name]: change(old.catalog[name]) } }));
      },
      meli(change: (old: MeliColour[]) => MeliColour[]) {
        edit((old) => ({ ...old, meli: { ...old.meli, colors: change(old.meli.colors) } }));
      },
      /** After a conflict: put my edits on top of the newer draft. */
      async joinEdits() {
        const now = mine.current;
        const newest = await client.fetchQuery<CatalogueState>({ queryKey: KEY, staleTime: 0 });
        stopped.current = false;
        if (now) keep({ base: newest, payload: merge(now.base.payload, now.payload, newest.payload) });
        await save();
      },
      /** After a conflict: forget my edits. */
      async dropEdits() {
        clearTimeout(timer.current);
        stopped.current = false;
        keep(null);
        setError(null);
        await client.refetchQueries({ queryKey: KEY });
      },
      addPicture: (area: Area, entry_id: string, role: string, file: File) =>
        ask((revision) => {
          const form = new FormData();
          form.append("file", file, file.name);
          for (const [key, value] of Object.entries({ revision, area, entry_id, role })) {
            form.append(key, String(value));
          }
          return sendFile("/api/catalogue/draft/pictures", form);
        }),
      removePicture: (area: Area, entry_id: string, role: string) =>
        ask((revision) =>
          call(
            api.DELETE("/api/catalogue/draft/pictures", {
              params: { query: { revision, area, entry_id, role } },
            }),
          ),
        ),
      async discard() {
        clearTimeout(timer.current);
        stopped.current = false;
        keep(null);
        return inLine(async () => {
          const params = { query: { revision: latest()?.revision ?? 0 } };
          accept(await answerOf(call(api.DELETE("/api/catalogue/draft", { params }))));
        });
      },
      publish: (note: string) =>
        ask((revision) => call(api.POST("/api/catalogue/publish", { body: { revision, note } }))),
      restore: (version_id: number, current_id: number) =>
        ask(() =>
          call(
            api.POST("/api/catalogue/versions/{version_id}/restore", {
              params: { path: { version_id } },
              body: { current_id },
            }),
          ),
        ),
      editVersion: (version_id: number) =>
        ask(() =>
          call(api.POST("/api/catalogue/versions/{version_id}/edit", { params: { path: { version_id } } })),
        ),
    };
  }, [client]);

  // Leaving the page saves at once; closing the window asks first.
  const leave = useCallback(() => {
    if (mine.current && !stopped.current) actions.save().catch(() => undefined);
  }, [actions]);
  useEffect(() => leave, [leave]);
  const dirty = unsaved !== null;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return {
    ...actions,
    query,
    state: query.data,
    payload: unsaved?.payload ?? query.data?.payload,
    dirty,
    saving,
    error,
    conflict: error?.code === CONFLICT,
  };
}

export type Draft = ReturnType<typeof useDraft>;
