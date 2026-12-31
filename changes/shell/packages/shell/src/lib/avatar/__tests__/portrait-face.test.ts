import { describe, expect, it } from "vitest";
import type { NvaManifest } from "../../nva";
import { bustNames } from "../gnm-model";
import { blinkAt, jawTarget, portraitRig } from "../portrait-face";
describe("portrait face", () => {
	it.each([
		["달의 점술가 · Lunar Cards", 1024, 1536, "LunarCards3D"],
		["장미낫 · Rose Arc", 1055, 1491, "RoseArc3D"],
		["홍련 · Scarlet Reaper", 900, 1050, "ScarletReaper3D"],
		["설고 · Snow Drum", 859, 1104, "SnowDrum3D"],
	] as const)(
		"uses independent eyelid contours for %s",
		(name, width, height, model) => {
			const manifest: NvaManifest = {
				nva_version: "0.2",
				canvas: { width, height },
				meta: { name },
				animations: {
					idle: { loop: true, clip: "clips/portrait.webm" },
					talking: { loop: true, clip: "clips/portrait.webm" },
				},
			};
			const rig = portraitRig(manifest);
			const canonical = { ...manifest, speech_motion: { version: "1" } };
			expect(portraitRig(canonical)).toBeUndefined();
			expect(portraitRig({ ...manifest, animations: {
				...manifest.animations,
				talking: { loop: true, clip: "clips/talking-ko.webm" },
			} })).toBeUndefined();
			expect(rig?.paint?.eyes).toHaveLength(2);
			expect(rig?.paint?.eyes[0]).not.toEqual(rig?.paint?.eyes[1]);
			for (const [label, id] of bustNames) {
				if (id !== model) continue;
				const fallback = portraitRig({ ...manifest, meta: { name: label } });
				expect(fallback?.left).toEqual(rig?.left);
				expect(fallback?.right).toEqual(rig?.right);
				expect(fallback?.lips).toEqual(rig?.lips);
			}
		},
	);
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
		expect(
			portraitRig({ ...m, meta: { name: "월필 3D · Moonbrush" } }),
		).toBeDefined();
		expect(portraitRig({ ...m, meta: { name: "다른 모델" } })).toBeUndefined();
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
