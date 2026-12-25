import { describe, expect, it } from "vitest";
import { blinkAt, jawTarget, portraitRig } from "../portrait-face";
import type { NvaManifest } from "../../nva";
describe("portrait face", () => {
	it("leaves non-matching artwork and unrelated clips untouched", () => {
		const m: NvaManifest = {
			nva_version: "0.2",
			canvas: { width: 1086, height: 1448 },
			meta: { name: "월필 · Moonbrush" },
			animations: {
				idle: { loop: true, clip: "clips/portrait.webm" },
				talking: { loop: true, clip: "clips/portrait.webm" },
			},
		};
		expect(portraitRig(m)).toBeDefined();
		expect(portraitRig({ ...m, meta: undefined })).toBeUndefined();
		expect(
			portraitRig({ ...m, canvas: { width: 640, height: 640 } }),
		).toBeUndefined();
		expect(
			portraitRig({ ...m, animations: { idle: m.animations.idle } }),
		).toBeUndefined();
	});
	it("closes and reopens the lids", () => {
		expect([-1, 0, 36, 72, 90, 156, 208].map(blinkAt)).toEqual([
			0, 0, 0.5, 1, 1, 0.5, 0,
		]);
	});
	it("respects quiet frames, with fallback only while speaking", () => {
		expect(jawTarget(false, 1, 0)).toBe(0);
		expect(jawTarget(false, null, 0)).toBe(0);
		expect(jawTarget(true, 0, 0)).toBe(0);
		expect(jawTarget(true, 1, 0)).toBe(1);
		expect(jawTarget(true, 0.2, 0)).toBeLessThan(jawTarget(true, 0.6, 0));
		expect(jawTarget(true, null, 0)).not.toBe(jawTarget(true, null, 125));
	});
});
