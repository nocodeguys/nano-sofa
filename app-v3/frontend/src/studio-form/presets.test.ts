import { describe, expect, it } from "vitest";
import { CATALOGUE, choicesFor, MODEL, photo } from "./fixtures";
import { START, settle } from "./form";
import { isPreset, mergePresets, readPreset, toPreset } from "./presets";

const read = (params: Record<string, unknown>) => readPreset({ name: "x", params }, CATALOGUE);

describe("presets", () => {
  it("come back as they were saved, without photos, product and seed", () => {
    const form = {
      ...START,
      base: photo("a"),
      product: "Aria",
      seed: "7",
      bg: "loft",
      accents: ["book"],
      bedLegs: true,
    };
    const preset = JSON.parse(JSON.stringify(toPreset("Loft", form)));
    expect(Object.keys(preset.params)).not.toEqual(expect.arrayContaining(["base"]));
    const { patch, gone } = readPreset(preset, CATALOGUE);
    expect(gone).toEqual([]);
    expect({ ...START, ...patch }).toEqual({ ...form, base: null, product: "", seed: "" });
  });

  it("tell what the catalogue no longer has and keep the present choice", () => {
    const { patch, gone } = read({ color: "old-1", mat: "plusz", bg: "piwnica", size: "180" });
    expect(patch).toEqual({ size: "180" });
    expect(gone).toEqual(["kolor „old-1”", "materiał „plusz”", "tło „piwnica”"]);
  });

  it("of older versions are read as today's background and camera", () => {
    expect(read({ env: "loft" }).patch.bg).toBe("loft");
    expect(read({ env: "nie ma" }).patch.bg).toBe("ivory");
    expect(
      read({ catalog: true, catalogProfile: "cyclorama_architectural", lens: "35mm_wide" }).patch,
    ).toEqual({
      bg: "ivory",
      lens: "85mm_product",
      dof: "deep",
      height: "eye",
    });
  });

  it("with damaged values change nothing", () => {
    const { patch } = read({
      bg: "loft",
      accents: "book",
      outputQuality: "x",
      tidy: "nieznany",
      kind: "table",
      legs: 4,
    });
    expect(patch).toEqual({ bg: "loft" });
    expect(read({ bg: "loft", accents: ["book", "smok"] }).patch.accents).toEqual(["book"]);
    expect([null, 1, { name: "a" }, { name: 1, params: {} }].some(isPreset)).toBe(false);
  });

  it("of the same name are replaced", () => {
    const old = [
      { name: "a", params: { size: "90" } },
      { name: "b", params: {} },
    ];
    expect(mergePresets(old, [{ name: "a", params: {} }]).map((p) => p.name)).toEqual(["b", "a"]);
  });
});

describe("a form always fits what is there now", () => {
  it("unknown ids become the first valid ones", () => {
    const { form, colour, fabric } = choicesFor({ color: "gone", mat: "gone", bg: "gone", size: "L" });
    expect(colour?.id).toBe(form.color);
    expect(fabric?.id).toBe(form.mat);
    expect(form.size).toBe("90"); // a bed has no "L"
    expect(form.bg).toBe(CATALOGUE.backgrounds[0]?.id);
  });

  it("a weaker model takes back 4K and quality; for proportions the server finds the nearest", () => {
    const weak = {
      ...MODEL,
      resolutions: ["auto"],
      aspects: ["1:1", "4:3"],
      qualities: ["low"],
      default_quality: "low",
    };
    const { form } = choicesFor({ res: "4K", aspect: "4:5", quality: "max" }, weak);
    expect([form.res, form.aspect, form.quality]).toEqual(["auto", "4:5", "low"]);
    expect(choicesFor({ aspect: "7:1" }).form.aspect).toBe("4:3");
  });

  it("an unknown model becomes the default one", () => {
    const other = { ...MODEL, id: "other" };
    expect(settle({ ...START, model: "gone" }, CATALOGUE, [other, MODEL], MODEL.id).form.model).toBe(
      MODEL.id,
    );
  });
});
