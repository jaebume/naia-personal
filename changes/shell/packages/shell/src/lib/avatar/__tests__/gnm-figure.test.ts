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
	// In bind space, exclude the crescent, hair knot, hat and ears. These
	// independent reference points come from the eight original head views.
	it.each([
		["Moonwhite", 1.13, 1.74],
		["PlumBlossom", 1.13, 1.74],
		["Starfall", 1.13, 1.74],
		["Moonbrush3D", 0.85, 1.48],
		["LunarCards3D", 0.94, 1.98],
		["RoseArc3D", 0.87, 1.86],
		["ScarletReaper3D", 0.7, 1.86],
		["SnowDrum3D", 1.1, 1.65],
	] as const)("uses an eight-head silhouette for %s", (id, chin, crown) => {
		const scene = new Group();
		const head = new Group();
		head.name = "Head";
		const body = new Group();
		body.name = "BodyRoot";
		scene.add(head, body);
		const fig = makeFigure(scene, id);
		fig.show(true);
		fig.pose(0, 0, true);
		scene.updateMatrixWorld(true);
		const part = (name: string) => {
			const node = scene.getObjectByName(name);
			if (!node) throw Error(name);
			return node;
		};
		const sole = new Box3().setFromObject(part("Legs"), true).min.y;
		const top = head.localToWorld(new Vector3(0, crown, 0)).y;
		const jaw = head.localToWorld(new Vector3(0, -chin, 0)).y;
		const unit = top - jaw;
		expect((top - sole) / unit).toBeCloseTo(8, 1);
		// Look for both knee contours in the actual leg mesh, even on
		// models where the long skirt hides them in the rendered view.
		const legs = part(`Footwear-${id}`);
		if (!(legs instanceof Mesh)) throw Error("Missing leg geometry");
		const pos = legs.geometry.getAttribute("position");
		const vertex = new Vector3();
		const sections = legs.geometry.userData.kneeRings;
		expect(sections).toHaveLength(2);
		const knees: Vector3[] = [];
		for (const { start, count } of sections) {
			const knee = new Box3();
			for (let i = start; i < start + count; i++) {
				vertex.fromBufferAttribute(pos, i).applyMatrix4(legs.matrixWorld);
				knee.expandByPoint(vertex);
			}
			// The crossed shin rotates the ring out of the image plane.
			// Use its opposite points in 3D, not the projected screen width.
			const across = (index: number) =>
				new Vector3()
					.fromBufferAttribute(pos, index)
					.applyMatrix4(legs.matrixWorld);
			const width =
				across(start + count / 4).distanceTo(across(start + (3 * count) / 4)) /
				unit;
			expect(width).toBeGreaterThan(0.32);
			expect(width).toBeLessThan(0.58);
			knees.push(knee.getCenter(new Vector3()));
		}
		const raised = id === "RoseArc3D" ? 0 : id === "ScarletReaper3D" ? 1 : -1;
		expect(knees[1].x).toBeGreaterThan(knees[0].x + 0.5);
		for (const [i, joint] of knees.entries()) {
			const level = (top - joint.y) / unit;
			if (i === raised) {
				expect(level).toBeGreaterThan(4.95);
				expect(level).toBeLessThan(5.23);
				expect(joint.z).toBeGreaterThan(1.8);
			} else {
				expect(level).toBeGreaterThan(5.48);
				expect(level).toBeLessThan(5.73);
			}
		}
		const height = (name: string) =>
			(top - part(name).getWorldPosition(new Vector3()).y) / unit;
		expect(height("RestingArm")).toBeGreaterThan(1.39);
		expect(height("RestingArm")).toBeLessThan(1.76);
		for (const side of ["Resting", "Raised"]) {
			const shoulder = part(`${side}Arm`).getWorldPosition(new Vector3());
			const wrist = part(`${side}Wrist`).getWorldPosition(new Vector3());
			expect(wrist.distanceTo(shoulder) / unit).toBeLessThan(2.5);
		}
		const prop = {
			Moonwhite: "Jade moon brush",
			Moonbrush3D: "Calligraphy brush",
			PlumBlossom: "Blossom fan",
			Starfall: "Celestial sphere",
			LunarCards3D: "Sun, moon and star cards",
			RoseArc3D: "Crescent scythe",
			ScarletReaper3D: "Crescent scythe",
			SnowDrum3D: "Festival drum",
		}[id];
		expect(part(prop)).toBeInstanceOf(Mesh);
		if (id === "SnowDrum3D") expect(height("RaisedWrist")).toBeLessThan(1.1);
		if (id === "LunarCards3D")
			expect(height("RestingWrist")).toBeGreaterThan(3.6);
	});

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
