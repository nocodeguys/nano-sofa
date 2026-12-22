import { expect, test } from "vitest";
import { choose, EMPTY, fitToModel, priceLabel, type VideoModel } from "./form";

const hd = { resolutions: ["1080p", "4k"], aspect_ratio: "16:9", duration_seconds: 8 };
const lite: VideoModel = {
  id: "lite",
  label: "Lite",
  audio: true,
  price_per_second_usd: 0.05,
  price_by_resolution: { "720p": 0.05, "1080p": 0.08 },
  resolutions: ["720p", "1080p"],
  aspect_ratios: ["16:9", "9:16"],
  durations_seconds: [4, 6, 8],
};

test("high resolution exists only as 16:9 and 8 seconds", () => {
  const tall = { ...EMPTY, aspect: "9:16", duration: 4 };
  const sharp = choose(tall, { resolution: "1080p" }, hd);
  expect(sharp).toMatchObject({ resolution: "1080p", aspect: "16:9", duration: 8 });
  expect(choose(sharp, { aspect: "9:16" }, hd)).toMatchObject({ aspect: "9:16", resolution: "720p" });
  expect(choose(sharp, { duration: 6 }, hd)).toMatchObject({ duration: 6, resolution: "720p" });
  expect(choose(sharp, { prompt: "x" }, hd).resolution).toBe("1080p");
});

test("another model keeps what it can and names its price", () => {
  const fitted = fitToModel({ ...EMPTY, resolution: "4k", duration: 6 }, lite);
  expect(fitted).toMatchObject({ model: "lite", resolution: "720p", duration: 6 });
  expect(priceLabel(fitted, lite)).toBe("$0.30");
  expect(priceLabel(fitted, { ...lite, engine: "omni" })).toBe("~");
});
