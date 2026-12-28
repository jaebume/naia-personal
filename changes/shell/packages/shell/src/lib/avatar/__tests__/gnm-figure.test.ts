import { Box3, Group, Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { frameFor, makeFigure } from "../gnm-figure";
import { bustHashes } from "../gnm-model";

// Test actual Three.js transforms without a GL context or personal models.
// Only the fabric texture needs a canvas, so omit the skirt in these tests.
vi.mock("../gnm-cloth", async (original) => {
	const core = await original<typeof import("../gnm-cloth")>();
	return { ...core, gown: () => new Group() };
});

describe("full figure", () => {
	it.each(Object.keys(bustHashes))(
		"fits the visible outfit, hand and boots of %s",
		(model) => {
			const scene = new Group();
			const body = new Group();
			body.name = "BodyRoot";
			const head = new Group();
			head.name = "Head";
			scene.add(head, body);
			const fig = makeFigure(scene, model);
			fig.show(true);
			expect(body.visible).toBe(false);
			expect(fig.root.visible).toBe(true);
			const boots = fig.root.getObjectByName("Legs");
			const hand = fig.root.getObjectByName("Offering");
			if (!boots || !hand) throw Error("incomplete rig");
			const point = () => hand.getWorldPosition(new Vector3());
			fig.pose(0, 0, false);
			const rest = point();
			fig.pose(0, 1, false);
			expect(point().distanceTo(rest)).toBeGreaterThan(0.001);
			fig.pose(9, 1, true);
			expect(point().distanceTo(rest)).toBeLessThan(1e-6);
			for (const aspect of [0.42, 0.62, 0.75, 1.33]) {
				const { span, center, chin, scale } = frameFor(model, aspect);
				const feet = new Box3().setFromObject(boots, true);
				expect(feet.min.y).toBeGreaterThan(center - span / 2);
				expect(feet.min.y).toBeLessThan(-9);
				expect(center + span / 2).toBeGreaterThan((chin + 1.56) * scale);
				for (const yaw of [-0.265, 0, 0.265]) {
					scene.rotation.y = yaw;
					scene.updateMatrixWorld(true);
					const bounds = new Box3().setFromObject(fig.root, true);
					expect(bounds.max.x).toBeLessThan((aspect * span) / 2);
					expect(bounds.min.x).toBeGreaterThan((-aspect * span) / 2);
				}
			}
			fig.show(false);
			expect(body.visible).toBe(true);
			expect(fig.root.visible).toBe(false);
			expect(head.position.length()).toBe(0);
			expect(head.scale.toArray()).toEqual([1, 1, 1]);
			fig.root.traverse((node) => {
				if (node instanceof Mesh) {
					node.geometry.dispose();
					node.material.dispose();
				}
			});
		},
	);
	it("rejects a missing head before replacing the bust", () => {
		const scene = new Group();
		expect(() => makeFigure(scene, "Moonwhite")).toThrow("Missing avatar rig");
		expect(scene.children).toHaveLength(0);
	});
});
