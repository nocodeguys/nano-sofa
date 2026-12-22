import { describe, expect, it } from "vitest";
import type { Item } from "@/api/types";
import { backgroundPatch, framePatch, framesFor, matchFrame, shotPatch } from "./camera";
import { type Background, normalizeHex, typedHex } from "./catalogue";
import { CATALOGUE, choicesFor, MODEL } from "./fixtures";
import { START } from "./form";
import { downloadName, nameInZip, noteOf, zipName } from "./names";
import { localEta, orderPrices, phase, priceTag } from "./pricing";

const background = (id: string) => CATALOGUE.backgrounds.find((b) => b.id === id) as Background;

describe("camera", () => {
  it("every frame is recognised after it was chosen", () => {
    for (const kind of ["bed", "sofa"] as const)
      for (const frame of framesFor(kind)) {
        const form = { ...START, kind, ...framePatch(frame, background("warm")) };
        expect(matchFrame(form)?.id).toBe(frame.id);
      }
    expect(matchFrame({ ...START, height: "low" })).toBeNull();
  });

  it("a catalogue backdrop brings its camera, leaving it brings the one for rooms", () => {
    expect(backgroundPatch(background("loft"), background("ivory"))).toEqual({
      bg: "ivory",
      lens: "85mm_product",
      dof: "deep",
      height: "eye",
    });
    expect(backgroundPatch(background("ivory"), background("loft"))).toMatchObject({
      lens: "50mm_natural",
      dof: "standard",
    });
    expect(backgroundPatch(background("loft"), background("japandi"))).toEqual({ bg: "japandi" });
  });

  it("a detail gets a macro lens and a region of its own, a longer lens stays", () => {
    const wide = { ...START, lens: "50mm_natural", detailRegion: "bed_side" };
    expect(shotPatch("detail_corner", wide)).toMatchObject({
      lens: "100mm_macro",
      detailRegion: "arm_back_corner",
    });
    expect(shotPatch("close_up", wide)).toMatchObject({ lens: "85mm_product", detailRegion: "bed_side" });
    expect(shotPatch("close_up", { ...START, lens: "100mm_macro" })).toMatchObject({
      lens: "100mm_macro",
      detailRegion: "bed_corner_head",
    });
    expect(shotPatch("wide", wide)).toEqual({ shot: "wide" });
  });
});

describe("colours typed by hand", () => {
  it("are completed or refused", () => {
    expect(["#abc", " aabbcc ", "#12", "red"].map(normalizeHex)).toEqual(["#AABBCC", "#AABBCC", "", ""]);
    expect(["", "ab", "#ab", "xyz", "#1234567"].map(typedHex)).toEqual(["", "#AB", "#AB", null, null]);
  });
});

describe("prices and time", () => {
  it("follow the model, the references and the number of pictures", () => {
    const prices = orderPrices(choicesFor({}));
    expect(prices.photo).toBeCloseTo(0.04);
    expect(prices.colours(3)).toBeCloseTo(0.04 + 2 * 0.046);
    expect(prices.series(4)).toBeCloseTo(4 * 0.046);
    expect(prices.frames(7)).toBeCloseTo(0.28);
    expect(priceTag(orderPrices(choicesFor({}, { ...MODEL, pricing: {} })).photo)).toBeUndefined();
  });

  it("the estimate falls back to a usual time", () => {
    expect(localEta("flash", { flash: { "1K": [8, 16] } }, "4K", 5)).toMatchObject({ p50_s: 14, p90_s: 26 });
    expect(localEta("new", undefined, "2K", 0)).toMatchObject({ p50_s: 20, p90_s: 40 });
    const eta = { p50_s: 10, p90_s: 20, source: "" };
    expect([1, 5, 9, 30].map((s) => phase(s, eta))).toEqual([
      "Przygotowuję prompt…",
      "Generuję obraz…",
      "Finalizuję render…",
      "Trwa dłużej niż zwykle — czekam na model…",
    ]);
  });
});

describe("file names", () => {
  const item = (params: object, name = "") => ({ params, name }) as unknown as Item;
  const lincoln = CATALOGUE.colours.find((c) => c.collection === "lincoln-d");

  it("say the product, the fabric code, the material and the background", () => {
    const note = noteOf(choicesFor({ product: "Łóżko Aria 160", color: lincoln?.id }), "v3", CATALOGUE);
    const code = lincoln?.fabric_code.toLowerCase().replaceAll(" ", "-");
    expect(downloadName(note, "/api/outputs/x.webp")).toBe(
      `nano-sofa-v3-lozko-aria-160-${code}-boucle-ivory.webp`,
    );
    expect(zipName([item(note)])).toBe(`nano-sofa-zestaw-lozko-aria-160-${code}-boucle`);
  });

  it("an own shade gives its hex, a series its source photo", () => {
    const own = noteOf(choicesFor({}), "", CATALOGUE, { colour: "#AABBCC", fabric: "knit" });
    expect(own).toMatchObject({ colourName: "#AABBCC", hex: "#AABBCC", material: "knit" });
    expect(downloadName(own, "a/b.jpg")).toBe("nano-sofa-aabbcc-knit-ivory.jpg");
    expect(nameInZip(item(own, "bok lewy.png"), "a/b.jpg", true)).toBe(
      "bok lewy-nano-sofa-aabbcc-knit-ivory.jpg",
    );
    expect(downloadName({}, "a/b.jpg")).toBe("nano-sofa-render.jpg");
  });
});
