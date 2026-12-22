/* A chosen folder → photos of a batch. The first photo opens the batch; each one joins as
   soon as the server has it, so whatever was sent stays when the tab closes. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError, api, call } from "@/api/client";
import { showBatch, useAppConfig } from "@/api/hooks";
import type { Item } from "@/api/types";
import { dateTime, plural } from "@/lib/format";
import { useUploads } from "@/lib/useUploads";
import { missingFiles, type SceneSettings } from "./model";

interface Target {
  batch?: string;
  title: string;
  token: string;
}

/** Safe to repeat: the server adds a photo once. */
async function insist<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      const temporary = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!temporary || attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

function folderName(files: File[]): string {
  const folder = files[0]?.webkitRelativePath.split("/")[0];
  return folder || `Partia ${dateTime(new Date().toISOString())}`;
}

export function useFolder(openBatch: string | undefined, draft: SceneSettings, onOpened: () => void) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const config = useAppConfig();
  const [note, setNote] = useState("");
  const [total, setTotal] = useState(0);
  const targets = useRef(new WeakMap<File, Target>());
  const fresh = useRef<Target>(undefined);
  const now = useRef({ openBatch, draft });
  now.current = { openBatch, draft };

  const open = async (target: Target, photo: { upload_id: string; name: string }) => {
    const settings = now.current.draft;
    const body = { title: target.title, settings: { ...settings }, client_token: target.token, photo };
    const batch = await insist(() => call(api.POST("/api/meli-scene", { body })));
    target.batch = batch.id;
    showBatch(client, batch);
    if (now.current.draft !== settings) {
      const late = { settings: { ...now.current.draft } };
      const params = { path: { batch_id: batch.id } };
      showBatch(
        client,
        await insist(() => call(api.PATCH("/api/batches/{batch_id}", { params, body: late }))),
      );
    }
    if (now.current.openBatch === undefined) {
      navigate(`/meli-scene/${batch.id}`);
      onOpened();
    }
  };

  const uploads = useUploads(async (upload, file) => {
    const target = targets.current.get(file);
    if (!target) return;
    const photo = { upload_id: upload.id, name: file.name };
    if (!target.batch) return open(target, photo);
    const params = { path: { batch_id: target.batch } };
    const add = () => call(api.POST("/api/meli-scene/{batch_id}/photos", { params, body: photo }));
    showBatch(client, await insist(add));
  });

  const { list, add, retry, stop } = uploads;
  const mine = (file: File) => targets.current.get(file)?.batch === openBatch;
  const max = config.data?.max_batch_photos ?? 200;
  const choose = (files: File[], items: Item[] = []) => {
    const onTheWay = list.filter((s) => mine(s.file)).map((s) => ({ name: s.file.name, bytes: s.file.size }));
    const present = items.map((i) => ({ name: i.name, bytes: i.upload?.bytes ?? 0 }));
    const missing = missingFiles(files, [...present, ...onTheWay]);
    const room = Math.max(0, max - items.length - onTheWay.length);
    const chosen = missing.slice(0, room);
    const notes = [
      files.length > missing.length &&
        `${plural(files.length - missing.length, "zdjęcie jest", "zdjęcia są", "zdjęć jest")} już w partii — wysyłam tylko brakujące`,
      missing.length > room &&
        `limit to ${max} zdjęć w partii — pominięto ${plural(missing.length - room, "zdjęcie", "zdjęcia", "zdjęć")}`,
    ];
    setNote(notes.filter(Boolean).join("; "));
    if (list.some((s) => s.error)) retry();
    if (!chosen.length) return;
    if (!openBatch && (!fresh.current || fresh.current.batch))
      fresh.current = { title: folderName(chosen), token: crypto.randomUUID() };
    const target = openBatch ? { batch: openBatch, title: "", token: "" } : (fresh.current as Target);
    for (const file of chosen) targets.current.set(file, target);
    setTotal((old) => (list.length ? old : 0) + chosen.length);
    add(chosen);
  };
  const interrupt = useCallback(() => {
    stop();
    setNote("Przerwano wysyłanie. Wysłane zdjęcia zostały; wybierz ten sam folder, żeby dosłać resztę.");
  }, [stop]);

  return { list, total, note, max, choose, retry, interrupt };
}
export type Folder = ReturnType<typeof useFolder>;
export type ChoosePhotos = (files: File[]) => void;
