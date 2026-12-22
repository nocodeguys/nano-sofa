/* What pages use to read and change things on the server. */
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { ApiError, api, call, sendFile } from "./client";
import type { AppConfig, Batch, JobItem, JobOrder, Upload } from "./types";

const FOREVER = Number.POSITIVE_INFINITY;
export type Which = "published" | "draft";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => call(api.GET("/api/auth/me")),
    staleTime: FOREVER,
    retry: false,
  });
}

export function useSystem() {
  return useQuery({
    queryKey: ["system"],
    queryFn: () => call(api.GET("/api/system")),
    refetchInterval: 30_000,
  });
}

/** The catalogue, default models and limits. "draft" = the unpublished catalogue (admins). */
export function useAppConfig(which: Which = "published") {
  return useQuery({
    queryKey: ["app-config", which],
    queryFn: async () =>
      (await call(api.GET("/api/app-config", { params: { query: { which } } }))) as unknown as AppConfig,
    staleTime: 60_000,
  });
}

/** A read-only answer of the picture engine: "config", "retusz/config", "meli/config", "video-models", "eta", "param-docs". */
export function useEngine<T>(path: string, params: Record<string, string> = {}) {
  return useQuery({
    queryKey: ["engine", path, params],
    queryFn: async (): Promise<T> => {
      const query = new URLSearchParams(params).toString();
      const response = await fetch(`/api/engine/${path}${query ? `?${query}` : ""}`);
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new ApiError(
          body?.error ?? "Nie udało się pobrać ustawień.",
          body?.error_code ?? "",
          response.status,
        );
      return body as T;
    },
    staleTime: 60_000,
  });
}

export function uploadPhoto(
  file: File,
  onProgress?: (share: number) => void,
  signal?: AbortSignal,
): Promise<Upload> {
  const form = new FormData();
  form.append("file", file, file.name);
  return sendFile<Upload>("/api/uploads", form, onProgress, signal);
}

// ---- batches -----------------------------------------------------------------
const batchKey = (id: string) => ["batch", id];

export function isWorking(batch: Batch | undefined): boolean {
  return !!batch && ((batch.step_counts.queued ?? 0) > 0 || (batch.step_counts.running ?? 0) > 0);
}

/** Put a batch the server just returned on the screen (never an older one over a newer one). */
export function showBatch(client: QueryClient, batch: Batch) {
  client.setQueryData<Batch>(batchKey(batch.id), (old) => (old && old.version > batch.version ? old : batch));
  client.invalidateQueries({ queryKey: ["batches"] });
}

async function fetchBatch(client: QueryClient, id: string): Promise<Batch> {
  const old = client.getQueryData<Batch>(batchKey(id));
  const params = { path: { batch_id: id }, query: old ? { since: old.version } : {} };
  const answer = await call(api.GET("/api/batches/{batch_id}", { params }));
  const got = "unchanged" in answer ? (old as Batch) : answer;
  // A click may have been answered while this request was on its way; that answer is newer.
  const shown = client.getQueryData<Batch>(batchKey(id));
  return shown && shown.version > got.version ? shown : got;
}

/** A batch that keeps itself up to date: every 1.5 s while something is being made. */
export function useBatch(id: string | null | undefined) {
  const client = useQueryClient();
  return useQuery({
    queryKey: batchKey(id ?? "none"),
    queryFn: () => fetchBatch(client, id as string),
    enabled: !!id,
    refetchInterval: (query) => (isWorking(query.state.data) ? 1500 : 15_000),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 3,
  });
}

export function useBatches(
  filter: { kind?: string[]; mine?: boolean; limit?: number; offset?: number } = {},
) {
  return useQuery({
    queryKey: ["batches", filter],
    queryFn: () => call(api.GET("/api/batches", { params: { query: filter } })),
    refetchInterval: 15_000,
  });
}

/** Order renders. The token belongs to this call: sent again after a lost answer, it is still one batch. */
export function useOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (order: JobOrder) =>
      call(api.POST("/api/jobs", { body: { client_token: crypto.randomUUID(), ...order } })),
    onSuccess: (batch) => showBatch(client, batch),
  });
}

export type ItemPatch = {
  verdict?: "" | "accepted" | "rejected";
  name?: string;
  params?: Record<string, unknown>;
};

/** Everything a person can do with an open batch. Each call shows its answer at once. */
export function useBatchActions(id: string) {
  const client = useQueryClient();
  return useMemo(() => {
    const path = { batch_id: id };
    const run = async (request: Promise<Batch>) => {
      const batch = await request;
      showBatch(client, batch);
      return batch;
    };
    return {
      pause: () => run(call(api.POST("/api/batches/{batch_id}/pause", { params: { path } }))),
      resume: () => run(call(api.POST("/api/batches/{batch_id}/resume", { params: { path } }))),
      cancel: () => run(call(api.POST("/api/batches/{batch_id}/cancel", { params: { path } }))),
      retry: (item_ids?: string[]) =>
        run(call(api.POST("/api/batches/{batch_id}/retry", { params: { path }, body: { item_ids } }))),
      update: (body: { title?: string; settings?: Record<string, unknown> }) =>
        run(call(api.PATCH("/api/batches/{batch_id}", { params: { path }, body }))),
      addItem: (body: JobItem) =>
        run(call(api.POST("/api/batches/{batch_id}/items", { params: { path }, body }))),
      patchItem: (item_id: string, body: ItemPatch) =>
        run(
          call(
            api.PATCH("/api/batches/{batch_id}/items/{item_id}", {
              params: { path: { ...path, item_id } },
              body,
            }),
          ),
        ),
      deleteItem: (item_id: string) =>
        run(
          call(
            api.DELETE("/api/batches/{batch_id}/items/{item_id}", { params: { path: { ...path, item_id } } }),
          ),
        ),
      redo: (item_id: string, body: JobItem) =>
        run(
          call(
            api.POST("/api/batches/{batch_id}/items/{item_id}/steps", {
              params: { path: { ...path, item_id } },
              body,
            }),
          ),
        ),
      remove: async () => {
        await call(api.DELETE("/api/batches/{batch_id}", { params: { path } }));
        client.removeQueries({ queryKey: batchKey(id) });
        client.invalidateQueries({ queryKey: ["batches"] });
      },
    };
  }, [client, id]);
}
