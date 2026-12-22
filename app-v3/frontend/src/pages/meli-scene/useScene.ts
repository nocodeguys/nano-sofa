/* One open batch: the photos, its settings, what each step would take, and the actions. */
import { keepPreviousData, replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, call } from "@/api/client";
import { showBatch, useBatch, useBatchActions, useEngine } from "@/api/hooks";
import type { Batch } from "@/api/types";
import { useToast } from "@/ui/Toast";
import { NEW_SETTINGS, type SceneModel, type ScenePlan, type SceneSettings, type Stage } from "./model";

const SAVE_AFTER = 400;
type Change = Partial<SceneSettings>;

export interface RunOptions {
  item_ids?: string[];
  only_missing?: boolean;
  limit?: number;
}

export function useSceneModels() {
  return useEngine<{ models: SceneModel[]; default_model: string }>("retusz/config");
}

/** What the server would do now; asked again after every change of the batch. */
function usePlan(id: string, version: number | undefined) {
  const last = useRef<ScenePlan>(undefined);
  return useQuery({
    queryKey: ["scene-plan", id, version],
    queryFn: async () => {
      const params = { path: { batch_id: id } };
      const plan = await call(api.GET("/api/meli-scene/{batch_id}/plan", { params }));
      // Parts that did not change stay the same objects, so their tiles are not drawn again.
      last.current = replaceEqualDeep(last.current, plan);
      return last.current as ScenePlan;
    },
    enabled: version !== undefined,
    placeholderData: keepPreviousData,
    gcTime: 10_000,
  });
}

/** Changes show at once and are saved shortly after the last one (sliders, typing). */
function useSettings(saved: SceneSettings, save: (change: Change) => Promise<unknown>) {
  const toast = useToast();
  const [unsaved, setUnsaved] = useState<Change>({});
  const waiting = useRef<Change>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback((): Promise<unknown> => {
    clearTimeout(timer.current);
    const change = waiting.current;
    if (Object.keys(change).length === 0) return sending.current;
    waiting.current = {};
    sending.current = sending.current
      .catch(() => undefined)
      .then(() => saveRef.current(change))
      .then(
        () =>
          // Forget what the server has now, unless it was changed again meanwhile.
          setUnsaved((now) =>
            Object.fromEntries(
              Object.entries(now).filter(([key, value]) => change[key as keyof Change] !== value),
            ),
          ),
        (error: Error) => {
          waiting.current = { ...change, ...waiting.current };
          toast(`Nie zapisano ustawień: ${error.message}`, "error");
          throw error;
        },
      );
    return sending.current;
  }, [toast]);

  const change = useCallback(
    (next: Change, { slow = false } = {}) => {
      waiting.current = { ...waiting.current, ...next };
      setUnsaved((old) => ({ ...old, ...next }));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush().catch(() => undefined), slow ? SAVE_AFTER : 0);
    },
    [flush],
  );
  useEffect(() => () => void flush().catch(() => undefined), [flush]);
  const settings = useMemo(() => ({ ...saved, ...unsaved }), [saved, unsaved]);
  return { settings, change, flush };
}

export type Verdict = "" | "accepted" | "rejected";

/** A click on "accept" shows at once, also when ten follow each other quickly. */
function useVerdicts(batch: Batch | undefined, send: (item: string, verdict: Verdict) => Promise<unknown>) {
  const toast = useToast();
  const [pending, setPending] = useState<Record<string, Verdict>>({});
  const sending = useRef(new Set<Promise<boolean>>());
  const items = useMemo(
    () =>
      batch?.items.map((item) => {
        const verdict = pending[item.id];
        return verdict === undefined || verdict === item.verdict ? item : { ...item, verdict };
      }) ?? [],
    [batch, pending],
  );
  const judge = useCallback(
    async (item: string, verdict: Verdict) => {
      setPending((old) => ({ ...old, [item]: verdict }));
      const saved = send(item, verdict).then(
        () => true,
        (error: Error) => {
          toast(error.message, "error");
          return false;
        },
      );
      sending.current.add(saved);
      await saved;
      sending.current.delete(saved);
      setPending((old) => {
        if (old[item] !== verdict) return old; // changed again meanwhile
        const { [item]: _done, ...rest } = old;
        return rest;
      });
    },
    [send, toast],
  );
  /** For what the server decides by the verdicts: null = it knows them all, otherwise a
   *  promise of whether the last ones arrived. */
  const savingVerdicts = useCallback(
    () => (sending.current.size ? Promise.all(sending.current).then((all) => all.every(Boolean)) : null),
    [],
  );
  return { items, judge, savingVerdicts };
}

export function useScene(id: string) {
  const client = useQueryClient();
  const query = useBatch(id);
  const batch = query.data;
  const plan = usePlan(id, batch?.version).data;
  const common = useBatchActions(id);
  const stored = batch?.settings;
  const saved = useMemo(() => ({ ...NEW_SETTINGS, ...stored }) as SceneSettings, [stored]);
  const { settings, change, flush } = useSettings(saved, (settings) => common.update({ settings }));
  const send = useCallback((item: string, verdict: Verdict) => common.patchItem(item, { verdict }), [common]);
  const { items, judge, savingVerdicts } = useVerdicts(batch, send);

  const actions = useMemo(() => {
    const path = { batch_id: id };
    const show = async (request: Promise<Batch>) => showBatch(client, await request);
    return {
      run: async (stage: Stage, options: RunOptions = {}) => {
        await flush();
        await savingVerdicts(); // accepted photos are not made again
        const body = { stage, only_missing: true, ...options };
        await show(call(api.POST("/api/meli-scene/{batch_id}/run", { params: { path }, body })));
      },
      readPattern: async () => {
        await flush();
        await show(call(api.POST("/api/meli-scene/{batch_id}/pattern", { params: { path } })));
      },
      stop: () => show(call(api.POST("/api/meli-scene/{batch_id}/stop", { params: { path } }))),
      ownMask: (item_id: string, upload_id: string) =>
        show(
          call(
            api.POST("/api/meli-scene/{batch_id}/items/{item_id}/mask", {
              params: { path: { ...path, item_id } },
              body: { upload_id, name: "" },
            }),
          ),
        ),
      restore: (item_id: string) =>
        show(
          call(
            api.POST("/api/meli-scene/{batch_id}/items/{item_id}/restore", {
              params: { path: { ...path, item_id } },
            }),
          ),
        ),
    };
  }, [client, id, flush, savingVerdicts]);

  return { id, query, batch, items, plan, settings, change, judge, savingVerdicts, ...common, ...actions };
}
export type Scene = ReturnType<typeof useScene>;
