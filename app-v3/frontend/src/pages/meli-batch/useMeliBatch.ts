/* The open Meli Batch: photos join it while they are being sent, then a person starts it. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";
import { api, call } from "@/api/client";
import { showBatch, useBatch, useBatchActions } from "@/api/hooks";
import type { Batch, Upload } from "@/api/types";
import { useBatchId } from "@/lib/usePhotoBatch";
import { useUploads } from "@/lib/useUploads";

const names = new Intl.Collator("pl", { numeric: true });

type StartOrder = {
  fields: Record<string, string>;
  samples: string[];
  item_ids: string[];
  title: string;
  settings: Record<string, unknown>;
};

export function useMeliBatch() {
  const id = useBatchId();
  const navigate = useNavigate();
  const client = useQueryClient();
  const opened = useBatch(id);
  const actions = useBatchActions(id ?? "");
  // Photos join in the order they arrive; people look for them by name.
  const { data } = opened;
  const batch = useMemo(
    () => data && { ...data, items: data.items.toSorted((a, b) => names.compare(a.name, b.name)) },
    [data],
  );

  // Photos go to the batch that was open when they were dropped, also when the person
  // looks at another one meanwhile. The first photo of a new batch creates it.
  const target = useRef<{ id: string | null }>({ id });
  const targets = useRef(new WeakMap<File, { id: string | null }>());
  useEffect(() => {
    if (target.current.id !== id) target.current = { id };
  }, [id]);

  const create = useCallback(
    async (upload_ids: string[]): Promise<Batch> => {
      const batch = await call(api.POST("/api/meli-batch", { body: { title: "Meli Batch", upload_ids } }));
      showBatch(client, batch);
      return batch;
    },
    [client],
  );

  const uploads = useUploads(async (upload, file) => {
    const goal = targets.current.get(file) ?? target.current;
    if (goal.id) {
      const params = { path: { batch_id: goal.id } };
      const body = { upload_ids: [upload.id] };
      showBatch(client, await call(api.POST("/api/meli-batch/{batch_id}/photos", { params, body })));
    } else {
      goal.id = (await create([upload.id])).id;
      if (goal === target.current) navigate(`/meli-batch/${goal.id}`, { replace: true });
    }
  });

  return {
    id,
    batch: id ? batch : undefined,
    loading: opened.isLoading,
    problem: opened.error,
    actions,
    uploads,
    addPhotos(files: File[]) {
      for (const file of files) targets.current.set(file, target.current);
      uploads.add(files);
    },
    async start(order: StartOrder) {
      const params = { path: { batch_id: id as string } };
      showBatch(client, await call(api.POST("/api/meli-batch/{batch_id}/start", { params, body: order })));
    },
    /** A cancelled batch stays closed; its photos can go on in a new one. */
    async continueWith(photos: Upload[]) {
      navigate(`/meli-batch/${(await create(photos.map((p) => p.id))).id}`);
    },
  };
}
