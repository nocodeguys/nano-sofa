import { expect, test } from "vitest";
import type { Model, Upload } from "@/api/types";
import { EMPTY, fitToModel, toJob } from "./form";

const model = {
  id: "krea",
  aspects: ["1:1", "4:3"],
  resolutions: ["1K", "2K"],
  qualities: ["low", "high"],
  default_quality: "high",
  moodboard_max: 1,
} as Model;
const ref = (id: string) => ({ id }) as Upload;

test("a choice the model does not know becomes one it knows", () => {
  const form = { ...EMPTY, aspect: "21:9", res: "4K", quality: "max", refs: [ref("a"), ref("b")] };
  const fitted = fitToModel(form, model);
  expect(fitted).toMatchObject({
    model: "krea",
    aspect: "1:1",
    res: "1K",
    quality: "high",
    refs: [{ id: "a" }],
  });
  expect(fitToModel({ ...form, aspect: "4:3", res: "2K", quality: "low" }, model)).toMatchObject({
    aspect: "4:3",
    res: "2K",
    quality: "low",
  });
  expect(fitToModel(form, undefined)).toBe(form); // the list of models is still on its way
});

test("the order carries every choice as text and the moodboard as uploads", () => {
  const job = toJob({ ...EMPTY, prompt: "  Łóżko o świcie ", refs: [ref("a")] });
  expect(job.fields).toMatchObject({ prompt: "Łóżko o świcie", style: "magazine_cover", aspect: "3:4" });
  expect(job.fields).not.toHaveProperty("refs");
  expect(job.files).toEqual([{ field: "references", upload: "a" }]);
});
