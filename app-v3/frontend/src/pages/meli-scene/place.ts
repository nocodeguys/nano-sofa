/* Where the bed stands, for the live preview. The server decides (nano/kinds/scene_place.py). */
import { useEffect, useState } from "react";
import { thumb } from "@/lib/batch";
import type { Bed, Place, ScenePlan, SceneSettings } from "./model";

export const MARGIN = 0.02; // kept free around the bed

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The width at which every bed fits, as `width_limit` on the server. */
export function widthLimit(beds: Bed[], ratio: number, feet: number): number {
  return Math.min(1 - (2 * MARGIN) / ratio, ...beds.map((b) => ((feet - MARGIN) * b.aspect) / ratio));
}

export interface Placed extends Place {
  limit: number;
}

/** The common place with the slider moves that are not saved yet. */
export function placeNow(settings: SceneSettings, plan: ScenePlan | undefined, beds: Bed[]): Placed | null {
  const place = settings.place ?? plan?.place;
  if (!settings.background || !place || !beds.length) return null;
  const limit = widthLimit(beds, settings.background.width / settings.background.height, place.feet);
  return { ...place, width: Math.min(place.width, limit), limit };
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}

export function useImage(url: string | undefined): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ url: string; image: HTMLImageElement } | null>(null);
  useEffect(() => {
    let on = true;
    if (url)
      loadImage(url).then(
        (image) => on && setLoaded({ url, image }),
        () => undefined, // no preview then; the step itself reports a broken photo
      );
    return () => {
      on = false;
    };
  }, [url]);
  return loaded?.url === url ? (loaded?.image ?? null) : null;
}

/** The bed cut out of its packshot at preview size. */
async function cutBed(photoUrl: string, maskUrl: string): Promise<HTMLCanvasElement> {
  const [photo, mask] = await Promise.all([loadImage(thumb(photoUrl)), loadImage(thumb(maskUrl))]);
  const canvas = document.createElement("canvas");
  canvas.width = photo.naturalWidth;
  canvas.height = photo.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return canvas;
  const { width, height } = canvas;
  context.drawImage(mask, 0, 0, width, height);
  const white = context.getImageData(0, 0, width, height).data;
  context.drawImage(photo, 0, 0, width, height);
  const cut = context.getImageData(0, 0, width, height);
  for (let i = 0; i < white.length; i += 4) cut.data[i + 3] = white[i] ?? 0;
  context.putImageData(cut, 0, 0);
  return canvas;
}

export function useCut(photoUrl: string | undefined, maskUrl: string | undefined): HTMLCanvasElement | null {
  const [cut, setCut] = useState<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const key = photoUrl && maskUrl ? `${photoUrl} ${maskUrl}` : "";
  useEffect(() => {
    let on = true;
    if (photoUrl && maskUrl)
      cutBed(photoUrl, maskUrl).then(
        (canvas) => on && setCut({ key: `${photoUrl} ${maskUrl}`, canvas }),
        () => undefined,
      );
    return () => {
      on = false;
    };
  }, [photoUrl, maskUrl]);
  return key && cut?.key === key ? cut.canvas : null;
}

/** The room with the bed standing at `place`. */
export function drawPreview(
  canvas: HTMLCanvasElement,
  room: HTMLImageElement,
  cut: HTMLCanvasElement | null,
  bed: Bed | undefined,
  place: Place,
): void {
  const width = canvas.width;
  const height = canvas.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(room, 0, 0, width, height);
  if (!cut || !bed) return;
  const bedWidth = place.width * width;
  const side = MARGIN * height + bedWidth / 2;
  const centre = clamp(place.centre * width, side, width - side);
  const scale = bedWidth / ((bed.x1 - bed.x0) * cut.width);
  context.drawImage(
    cut,
    centre - ((bed.x0 + bed.x1) / 2) * cut.width * scale,
    place.feet * height - bed.y1 * cut.height * scale,
    cut.width * scale,
    cut.height * scale,
  );
}
