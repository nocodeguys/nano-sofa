/* What is chosen on the tabs Warianty and Seria. It lives above the tabs, so changing tabs keeps it. */
import { useState } from "react";
import { useUploads } from "@/lib/useUploads";
import { isHex, type StudioCatalogue } from "../catalogue";
import type { Choices } from "../form";
import type { Picture } from "../pictures";
import type { Finish } from "../request";
import { MAX_COLOURS, type Source } from "../useOrders";

const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

export function useColourPicks(catalogue: StudioCatalogue, { form }: Choices) {
  const [chosen, setColours] = useState<string[]>([]);
  const [fabrics, setFabrics] = useState<string[]>([]);
  // the catalogue can change while the page is open
  const colours = chosen.filter((id) => isHex(id) || catalogue.colours.some((c) => c.id === id));
  const own = fabrics.filter((id) => catalogue.fabrics.some((f) => f.id === id));
  // the nth fabric goes with the nth colour, the last one with all that remain
  const finishes = colours.map((colour, i): Finish => ({ colour, fabric: own[i] ?? own.at(-1) ?? form.mat }));
  return {
    colours,
    fabrics: own,
    finishes,
    toggleColour: (id: string) =>
      setColours(colours.includes(id) || colours.length < MAX_COLOURS ? toggle(colours, id) : colours),
    toggleFabric: (id: string) => setFabrics(toggle(own, id)),
    clear: () => setColours([]),
  };
}

export type ColourPicks = ReturnType<typeof useColourPicks>;

export const MAX_SOURCES = 8;
export const MAX_PAIRS = 8;

export function useSeriesPicks() {
  const [sources, setSources] = useState<Source[]>([]);
  const [pairs, setPairs] = useState<Finish[]>([]);
  const [draft, setDraft] = useState<Finish>({ colour: "", fabric: "" });
  const add = (source: Source) =>
    setSources((old) =>
      old.length < MAX_SOURCES && !old.some((s) => s.id === source.id) ? [...old, source] : old,
    );
  const uploads = useUploads((photo) =>
    add({ id: photo.id, name: photo.name, url: photo.url, upload: photo.id }),
  );
  const same = (a: Finish, b: Finish) => a.colour === b.colour && a.fabric === b.fabric;
  return {
    sources,
    uploads,
    addPhotos: (files: File[]) =>
      uploads.add(files.slice(0, Math.max(0, MAX_SOURCES - sources.length - uploads.list.length))),
    addPicture: (p: Picture) => add({ id: p.source, name: p.name, url: p.image_url, output: p.source }),
    removeSource: (id: string) => setSources((old) => old.filter((s) => s.id !== id)),
    pairs,
    draft,
    setDraft: (change: Partial<Finish>) => setDraft((old) => ({ ...old, ...change })),
    addPair: () => {
      const known = pairs.some((p) => same(p, draft));
      if (draft.colour && draft.fabric && pairs.length < MAX_PAIRS && !known) setPairs([...pairs, draft]);
    },
    removePair: (pair: Finish) => setPairs(pairs.filter((p) => !same(p, pair))),
  };
}

export type SeriesPicks = ReturnType<typeof useSeriesPicks>;
