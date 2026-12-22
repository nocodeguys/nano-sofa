/* Pages that edit one photo many times (Retusz, Meli): one photo = one batch, every
   edit = a new item in it. The address says what is open: /page?photo=<upload> before
   the first edit, /page/<batch> after it, so a reload loses nothing. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { api, call } from "@/api/client";
import { useBatch, useBatchActions, useOrder } from "@/api/hooks";
import type { Batch, JobItem, Upload } from "@/api/types";

/** The batch id in an address like /retusz/<batch>. */
export function useBatchId(): string | null {
  return useParams()["*"]?.split("/")[0] || null;
}

/** What a person clicked to look at; nothing = follow the newest edit. */
interface Look {
  batch: string | null;
  item?: string;
  view?: string;
}

export function usePhotoBatch(page: string, kind: string) {
  const id = useBatchId();
  const photoId = useSearchParams()[0].get("photo");
  const navigate = useNavigate();
  const client = useQueryClient();
  const opened = useBatch(id);
  const batch: Batch | undefined = id ? opened.data : undefined;
  const chosen = useQuery({
    queryKey: ["upload", photoId],
    queryFn: () =>
      call(api.GET("/api/uploads/{upload_id}", { params: { path: { upload_id: photoId as string } } })),
    enabled: !id && !!photoId,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const order = useOrder();
  const actions = useBatchActions(id ?? "");
  const [sending, setSending] = useState(false);
  const [look, setLook] = useState<Look>({ batch: null });
  const { item: wanted, view = null } = look.batch === id ? look : {};
  const shown = batch?.items.find((i) => i.id === wanted) ?? batch?.items.at(-1);
  const show = (item?: string, inView?: string) => setLook({ batch: id, item, view: inView });
  const photo = id ? (batch?.items.find((i) => i.upload)?.upload ?? null) : (chosen.data ?? null);

  const choose = useCallback(
    (next: Upload | null) => {
      setLook({ batch: null });
      if (next) client.setQueryData(["upload", next.id], next);
      navigate(next ? `${page}?photo=${next.id}` : page);
    },
    [client, navigate, page],
  );

  /** Order one more edit of the open photo. */
  async function add(entry: JobItem, title: string) {
    setSending(true);
    show();
    try {
      if (batch && batch.status !== "cancelled") return void (await actions.addItem(entry));
      const made = await order.mutateAsync({ kind, title, items: [entry], use_draft: false });
      navigate(`${page}/${made.id}`, { replace: true });
    } finally {
      setSending(false);
    }
  }

  return {
    batch,
    photo,
    choose,
    add,
    actions,
    sending,
    shown,
    view,
    show,
    loading: opened.isLoading || chosen.isLoading,
    problem: id ? opened.error : chosen.error,
  };
}
