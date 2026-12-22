/* Placing orders. Every order is a batch on the server, so it goes on with the page closed. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, call } from "@/api/client";
import { showBatch } from "@/api/hooks";
import type { Batch, JobItem, JobOrder } from "@/api/types";
import { fileSlug, plural } from "@/lib/format";
import { useUploading } from "@/lib/uploading";
import { useToast } from "@/ui/Toast";
import type { StudioCatalogue } from "./catalogue";
import type { Choices } from "./form";
import { type Note, noteOf } from "./names";
import type { Picture } from "./pictures";
import {
  type Finish,
  firstColour,
  frameRenders,
  nextColour,
  photoRender,
  type Render,
  recolour,
} from "./request";
import type { Mode, PageKind, Session } from "./useSession";

export interface Source {
  id: string;
  name: string;
  url: string;
  upload?: string;
  /** the file of an earlier render */
  output?: string;
}

export const MAX_SERIES = 48;
export const MAX_COLOURS = 8;

const uploadSource = (s: Source) =>
  s.upload ? { field: "source_image", upload: s.upload } : { field: "source_image", output: s.output };

interface Context {
  page: PageKind;
  catalogue: StudioCatalogue;
  choices: Choices;
  session: Session;
  /** the file to use as the room, "" = none */
  lastRender: string;
  pictures: Picture[];
}

export function useOrders({ page, catalogue, choices, session, lastRender, pictures }: Context) {
  const client = useQueryClient();
  const toast = useToast();
  const [failed, setFailed] = useState<{ mode: Mode; error: Error } | null>(null);
  const { form } = choices;

  const [resting, setResting] = useState(false);
  const { mutate, isPending } = useMutation({
    mutationFn: ({ send }: { mode: Mode; send: (client_token: string) => Promise<Batch> }) =>
      send(crypto.randomUUID()),
    onMutate: () => setFailed(null),
    onSuccess: (batch) => {
      // the answer comes so fast that the second click of a double click would order again
      setResting(true);
      setTimeout(() => setResting(false), 1200);
      showBatch(client, batch);
      session.show(batch.id);
      // on a phone the pictures are above the form
      if (window.matchMedia("(max-width: 1100px)").matches)
        document.querySelector(".stage-pane")?.scrollIntoView({ behavior: "smooth" });
    },
    onError: (error, { mode }) => {
      setFailed({ mode, error });
      toast(error.message, "error");
    },
  });

  const uploading = useUploading();
  const sending = isPending || resting || uploading;

  const note = (tag: string, finish?: Finish, more: Partial<Note> = {}) => ({
    ...noteOf(choices, tag, catalogue, finish),
    ...more,
  });
  const title = (...what: string[]) => [form.product.trim(), ...what].filter(Boolean).join(" · ");
  const item = (render: Render, params: object): JobItem => ({
    ...render,
    name: form.base?.name ?? "",
    upload_id: form.base?.id,
    params: { ...params },
    key: "render",
  });
  const jobs = (order: Omit<JobOrder, "use_draft">) => (client_token: string) =>
    call(api.POST("/api/jobs", { body: { use_draft: false, ...order, client_token } }));

  function hasPhoto(): boolean {
    if (form.base) return true;
    toast("Wgraj zdjęcie bazowe (sekcja 02).", "error");
    document.getElementById("section-02")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return false;
  }

  function photo() {
    if (sending || !hasPhoto()) return;
    const about = note(`v${pictures.length + 1}`);
    const items = [item(photoRender(choices, lastRender), about)];
    const order = { kind: page, title: title(about.colourName, about.materialName), items };
    mutate({ mode: "preview", send: jobs(order) });
  }

  function frames() {
    if (sending || !hasPhoto()) return;
    const items = frameRenders(choices).map(({ name, render }) =>
      item(render, note(fileSlug(name), undefined, { frame: name })),
    );
    mutate({ mode: "preview", send: jobs({ kind: `${page}-frames`, title: title("zestaw kadrów"), items }) });
  }

  function colours(finishes: Finish[]) {
    const [first, ...rest] = finishes;
    if (sending || !hasPhoto() || !first || !rest.length) return;
    const body = {
      kind: `${page}-colours`,
      title: title(plural(finishes.length, "kolor", "kolory", "kolorów")),
      settings: {},
      first: item(firstColour(choices, first, lastRender), note("anchor", first)) as JobItem & {
        key: string;
      },
      others: rest.map((finish, i) => {
        const { from_first, ...render } = nextColour(choices, finish);
        return { ...item(render, note(`v${i + 2}`, finish)), key: "render", from_first };
      }),
    };
    mutate({
      mode: "colours",
      send: (client_token) => call(api.POST("/api/colour-sets", { body: { ...body, client_token } })),
    });
  }

  function series(sources: Source[], pairs: Finish[]) {
    if (sending || !sources.length || !pairs.length || sources.length * pairs.length > MAX_SERIES) return;
    const items = sources.flatMap((source, index) =>
      pairs.map(
        (pair): JobItem => ({
          ...recolour(choices, pair, [uploadSource(source)]),
          name: source.name,
          upload_id: source.upload,
          // the background is that of the source photo, whatever the form says
          params: { ...note("", pair, { background: "", source: index, sourceUrl: source.url }) },
          key: "render",
        }),
      ),
    );
    const size = [
      plural(sources.length, "zdjęcie", "zdjęcia", "zdjęć"),
      plural(pairs.length, "wykończenie", "wykończenia", "wykończeń"),
    ];
    mutate({ mode: "series", send: jobs({ kind: `${page}-series`, title: title(size.join(" × ")), items }) });
  }

  return {
    photo,
    frames,
    colours,
    series,
    sending,
    errorOn: (mode: Mode) => (failed?.mode === mode ? failed.error : null),
  };
}

export type Orders = ReturnType<typeof useOrders>;
