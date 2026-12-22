/* Sending many photos: three at a time, each tried again when the connection breaks. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { uploadPhoto } from "@/api/hooks";
import type { Upload } from "@/api/types";

const AT_ONCE = 3;
const TRIES = 4;

export interface Sending {
  id: string;
  file: File;
  share: number;
  /** done files leave the list; failed ones stay with the reason */
  error: string;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendWithRetry(
  file: File,
  onShare: (share: number) => void,
  signal: AbortSignal,
): Promise<Upload> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await uploadPhoto(file, onShare, signal);
    } catch (error) {
      const temporary = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!temporary || attempt === TRIES || signal.aborted) throw error;
      await wait(1000 * 2 ** attempt);
    }
  }
}

/** `onDone` gets every photo as soon as the server has it. It is awaited, so photos are added one by one. */
export function useUploads(onDone: (upload: Upload, file: File) => Promise<unknown> | unknown) {
  const [list, setList] = useState<Sending[]>([]);
  const queue = useRef<Sending[]>([]);
  const running = useRef(0);
  const adding = useRef<Promise<unknown>>(Promise.resolve());
  const controller = useRef(new AbortController());
  const done = useRef(onDone);
  done.current = onDone;

  const patch = useCallback((id: string, change: Partial<Sending>) => {
    setList((old) => old.map((s) => (s.id === id ? { ...s, ...change } : s)));
  }, []);

  const pump = useCallback(() => {
    while (running.current < AT_ONCE && queue.current.length > 0) {
      const next = queue.current.shift() as Sending;
      const { signal } = controller.current;
      running.current++;
      sendWithRetry(next.file, (share) => patch(next.id, { share }), signal)
        .then((upload) => {
          adding.current = adding.current.catch(() => undefined).then(() => done.current(upload, next.file));
          return adding.current;
        })
        .then(() => setList((old) => old.filter((s) => s.id !== next.id)))
        .catch((error: Error) => !signal.aborted && patch(next.id, { error: error.message }))
        .finally(() => {
          running.current--;
          pump();
        });
    }
  }, [patch]);

  const add = useCallback(
    (files: File[]) => {
      const fresh = files.map((file) => ({ id: crypto.randomUUID(), file, share: 0, error: "" }));
      queue.current.push(...fresh);
      setList((old) => [...old, ...fresh]);
      pump();
    },
    [pump],
  );

  const retry = useCallback(() => {
    setList((old) => {
      const failed = old.filter((s) => s.error).map((s) => ({ ...s, error: "", share: 0 }));
      queue.current.push(...failed.filter((s) => !queue.current.some((q) => q.id === s.id)));
      return old.map((s) => failed.find((f) => f.id === s.id) ?? s);
    });
    setTimeout(pump);
  }, [pump]);

  const stop = useCallback(() => {
    controller.current.abort();
    controller.current = new AbortController();
    queue.current = [];
    setList([]);
  }, []);

  const busy = list.some((s) => !s.error);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  useEffect(() => () => controller.current.abort(), []);

  return { list, busy, add, retry, stop };
}
