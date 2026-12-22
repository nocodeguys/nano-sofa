/* The form of the new app must send what the old wizard sent (without the key fields). */
import { describe, expect, it } from "vitest";
// @ts-expect-error the old app has no types
import { buildRequest } from "../../../../app-v2/frontend/src/wizard/request.js";
import { choicesFor, MODEL, photo } from "./fixtures";
import type { Choices, Form } from "./form";
import { legsShown, likeBase, ownColourText } from "./form";
import {
  firstColour,
  frameRenders,
  nextColour,
  photoRender,
  pictureBudget,
  type Render,
  recolour,
} from "./request";

interface OldRequest {
  entries: [string, string | File | symbol][];
  budget: { attached: { role: string }[]; dropped: { role: string }[]; cap: number };
}
const KEYS = ["api_key", "openrouter_key", "colors_csv", "materials_csv"];

/** The same state in the shape of the old wizard. */
function old(
  choices: Choices,
  mode: "generate" | "set" | "shoot",
  lab = false,
  lastRender = false,
): OldRequest {
  const { form, background, colour, fabric, size, model } = choices;
  const file = (p: { name: string } | null) => (p ? new File(["x"], p.name) : null);
  const state = {
    ...form,
    uploaded: !!form.base,
    baseFile: file(form.base),
    baseFileName: form.base?.name ?? "",
    bgFile: file(form.bgPhoto),
    refs: form.refs.map((r) => r && { file: file(r), name: r.name }),
  };
  return buildRequest(state, {
    mode,
    isLab: lab,
    quality: form.quality,
    baseCamLocked: likeBase(form),
    effectiveLegs: legsShown(form) ? form.legs : "keep",
    customColorText: ownColourText(form),
    bgObj: { ...background, plate: background.plate || null },
    bgLocked: background.locked,
    prevRender: lastRender ? "pending" : null,
    catalogRefs: { [form.mat]: fabric?.refs ?? {} },
    colorObj: colour,
    matObj: fabric,
    sizeObj: size,
    modelObj: model,
  }) as OldRequest;
}

function compare(render: Render, before: OldRequest, choices: Choices) {
  const fields = before.entries.filter(([name, v]) => typeof v === "string" && !KEYS.includes(name));
  expect(render.fields).toEqual(Object.fromEntries(fields));
  const photos = [choices.form.base, choices.form.bgPhoto, ...choices.form.refs];
  const sent = render.files.map((f) => [
    f.field,
    f.output ? "last" : photos.find((p) => p?.id === f.upload)?.name,
  ]);
  const files = before.entries.filter(([, v]) => typeof v !== "string");
  expect(sent).toEqual(files.map(([name, v]) => [name, v instanceof File ? v.name : "last"]));
}

const STATES: Record<string, Partial<Form>> = {
  "a bed on a catalogue backdrop": { base: photo("bed"), product: " Aria 160 " },
  "a sofa in a room with legs": {
    base: photo("sofa"),
    kind: "sofa",
    size: "L",
    legs: "wood",
    bg: "loft",
    lens: "50mm_natural",
    dof: "standard",
  },
  "an own colour and an own room": {
    base: photo("bed"),
    color: "custom",
    colorCustom: "ciepła szałwia",
    colorCustomHex: "#AABB99",
    bg: "custom",
    bgPhoto: photo("salon"),
    bgNote: "poddasze",
  },
  "an own room without its photo": { base: photo("bed"), bg: "custom", bgNote: "" },
  "references as the pattern": {
    base: photo("bed"),
    bg: "warm",
    refs: [photo("r1"), null, photo("r2")],
    refsLock: true,
  },
  "references that a catalogue backdrop drops": { base: photo("bed"), refs: [photo("r1")], refsLock: true },
  "the camera of the base photo": { base: photo("bed"), bg: "warm", preserveBaseCamera: true },
  "a macro of the fabric": {
    base: photo("bed"),
    shot: "detail_fabric",
    detailRegion: "nap",
    lens: "100mm_macro",
    dof: "macro_shallow",
  },
  "a close-up on a catalogue backdrop": {
    base: photo("bed"),
    shot: "close_up",
    detailRegion: "bed_side",
    mat: "knit",
  },
  "a styled bed with legs": {
    base: photo("bed"),
    bedLegs: true,
    legs: "metal",
    bedding: "custom",
    beddingCustom: "wafel",
    throw: "quilt",
    tidy: "hotel",
    density: "rich",
    accents: ["book", "tray"],
    bedNote: "trójkąt",
    outputFormat: "webp",
    outputQuality: 70,
    seed: "7",
    res: "4K",
    aspect: "9:16",
  },
  "nothing uploaded yet": {},
};

describe("the order equals the one of the old wizard", () => {
  for (const [name, state] of Object.entries(STATES)) {
    const choices = choicesFor(state);
    it(`one photo: ${name}`, () => {
      const before = old(choices, "generate");
      compare(photoRender(choices), before, choices);
      const budget = pictureBudget(choices);
      expect(budget.sent.map((r) => r.role)).toEqual(before.budget.attached.map((r) => r.role));
      expect(budget.dropped.map((r) => r.role)).toEqual(before.budget.dropped.map((r) => r.role));
    });
    it(`the last render as the room: ${name}`, () => {
      const before = old(choices, "generate", false, true);
      compare(photoRender(choices, "last.png"), before, choices);
      expect(pictureBudget(choices, "last.png").sent.length).toBe(before.budget.attached.length);
    });
    it(`first colour and recolour: ${name}`, () => {
      const same = { colour: choices.form.color, fabric: choices.form.mat };
      compare(firstColour(choices, same), old(choices, "set"), choices);
      const { color, mat, ...shared } = recolour(choices, same).fields;
      expect([color, mat]).toEqual([same.colour, same.fabric]);
      compare({ action: "", fields: shared, files: [] }, old(choices, "shoot"), choices);
    });
  }

  it("the Lab adds the quality of its model", () => {
    const choices = choicesFor(
      { base: photo("bed") },
      { ...MODEL, qualities: ["low", "high"], default_quality: "high" },
    );
    expect(choices.form.quality).toBe("high");
    compare(photoRender(choices), old(choices, "generate", true), choices);
  });

  it("a small model drops the last pictures", () => {
    const choices = choicesFor(
      { base: photo("bed"), bg: "warm", refs: [photo("r1")] },
      { ...MODEL, max_refs: 2 },
    );
    const before = old(choices, "generate");
    expect(pictureBudget(choices).dropped.map((r) => r.role)).toEqual(
      before.budget.dropped.map((r) => r.role),
    );
  });
});

describe("many pictures", () => {
  it("an own hex goes as a custom colour with its exact shade", () => {
    const { fields } = recolour(choicesFor({}), { colour: "#AABBCC", fabric: "knit" });
    expect(fields).toMatchObject({
      color: "custom",
      mat: "knit",
      color_custom: "exact upholstery colour hex #AABBCC",
    });
  });

  it("later colours are recolours of the first, except on a transparent background", () => {
    const finish = { colour: "cream", fabric: "boucle" };
    expect(nextColour(choicesFor({ base: photo("bed") }), finish)).toMatchObject({
      action: "studio.variant",
      from_first: "source_image",
      files: [],
    });
    const cutOut = nextColour(choicesFor({ base: photo("bed"), bg: "transparent" }), finish);
    expect(cutOut).toMatchObject({ action: "studio.generate", from_first: "scene_image" });
    expect(cutOut.fields).toMatchObject({
      scene_from_render: "1",
      background: "transparent",
      color: "cream",
    });
    expect(cutOut.files).toHaveLength(1);
  });

  it("the set of frames is seven different shots, whatever frame is chosen now", () => {
    const frames = frameRenders(choicesFor({ base: photo("bed"), bg: "warm", preserveBaseCamera: true }));
    expect(frames.map((f) => f.id)).toEqual(["hero", "front", "side", "back", "top", "close", "fabric"]);
    expect(frames.every((f) => !("preserve_base" in f.render.fields))).toBe(true);
    expect(frames[2]?.render.fields).toMatchObject({ yaw: "side_left", lens: "50mm_natural" });
    expect(frames[5]?.render.fields).toMatchObject({ shot: "close_up", detail_region: "bed_corner_head" });
  });
});
