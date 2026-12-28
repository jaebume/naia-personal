import * as T from "three";
import { gown, wardrobe } from "./gnm-cloth";
import { ground, makeLegs } from "./gnm-footwear";
import { mantleFor, pendant, sash } from "./gnm-regalia";
import { makeSleeves } from "./gnm-sleeves";

// The original busts have no skeleton below the collar. Fit the new body
// to their chin origin. X is left/right on screen, Y up and +Z forward.
// The crown is the top of the skull under the hair. Only the camera needs
// the crest (ponytail, ears or headdress). Never include it in head length.
const profiles: Record<string, [chin: number, crown: number, crest: number]> = {
	Moonwhite: [1.13, 1.74, 2.42],
	PlumBlossom: [1.13, 1.74, 2.42],
	Starfall: [1.13, 1.74, 2.42],
	Moonbrush3D: [0.85, 1.48, 1.56],
	LunarCards3D: [0.94, 1.98, 2.48],
	RoseArc3D: [0.87, 1.86, 2.48],
	ScarletReaper3D: [0.7, 1.86, 2.48],
	SnowDrum3D: [1.1, 1.65, 2.48],
};

const { smoothstep, lerp } = T.MathUtils;
// Lean from the waist, turn the shoulders and counterbalance with the chin.
// The face still owns its gaze, speech and expression channels.
const stances: Record<
	string,
	[lean: number, turn: number, gaze: number, tilt: number]
> = {
	Moonbrush3D: [0.08, -0.11, 0.2, -0.095],
	Moonwhite: [-0.042, 0.075, 0.12, 0.025],
	PlumBlossom: [0.092, 0.13, -0.09, -0.12],
	Starfall: [-0.088, -0.16, 0.04, 0.07],
	LunarCards3D: [0.114, 0.22, 0.27, -0.117],
	RoseArc3D: [-0.13, 0.09, -0.13, 0.119],
	ScarletReaper3D: [0.093, -0.07, 0.18, -0.059],
	SnowDrum3D: [0.14, 0.055, -0.12, 0.134],
};
const shape = [
	[-0.8, 0.21, 0.17],
	[0, 0.218, 0.19],
	[0.28, 0.24, 0.224],
	[0.43, 0.39, 0.32],
	[0.57, 0.79, 0.4],
	[0.72, 1.05, 0.45],
	[0.93, 1.1, 0.52],
	[1.23, 1.02, 0.612],
	[1.46, 0.966, 0.65],
	[1.69, 0.923, 0.606],
	[2.03, 0.786, 0.51],
	[2.38, 0.732, 0.472],
	[2.74, 0.755, 0.468],
];

function section(depth: number, axis: number) {
	const hi = shape.findIndex((a) => a[0] >= depth);
	if (hi < 0) return shape[shape.length - 1][axis];
	if (!hi) return shape[0][axis];
	const a = shape[hi - 1];
	const b = shape[hi];
	return lerp(a[axis], b[axis], (depth - a[0]) / (b[0] - a[0]));
}

// Reuse the original neckline and its embroidery on two new fitted shells.
// The compact portrait always keeps the unmodified original mesh and UVs.
function tunic(src: T.Mesh, chin: number, back: boolean, model: string) {
	const geometry = src.geometry.clone();
	const pos = geometry.getAttribute("position");
	const rows = new Map<number, [number, number]>();
	let low = Number.POSITIVE_INFINITY;
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i);
		const y = pos.getY(i);
		const edge = rows.get(y);
		low = Math.min(low, y);
		if (!edge) rows.set(y, [x, x]);
		else {
			edge[0] = Math.min(edge[0], x);
			edge[1] = Math.max(edge[1], x);
		}
	}
	for (let i = 0; i < pos.count; i++) {
		const y = pos.getY(i);
		const edge = rows.get(y);
		if (!edge) continue;
		const d = -y - chin;
		const shoulder =
			model === "ScarletReaper3D"
				? 0.68
				: model === "SnowDrum3D"
					? 0.63
					: model === "LunarCards3D"
						? 0.89
						: 0.81;
		const depth =
			d < 0
				? d
				: d < shoulder
					? (0.69 * d) / shoulder
					: 0.69 + (2.02 * (d - shoulder)) / (-low - chin - shoulder);
		const f =
			(2 * (pos.getX(i) - edge[0])) / Math.max(0.001, edge[1] - edge[0]) - 1;
		// Gather excess sleeve fabric into the side seams without stretching the lapels.
		const a = f * (1 + 0.49 * (1 - f * f) * smoothstep(depth, 0.56, 1.33));
		const x = a * section(depth, 1);
		const radius = section(depth, 2) * Math.sqrt(Math.max(0, 1 - a * a));
		const z =
			(back ? -radius : radius) + 0.075 * (1 - smoothstep(depth, 0.22, 0.82));
		pos.setXYZ(i, x, depth < 0 ? -depth * 0.38 : -depth, z);
		if (!back) {
			const uv = geometry.getAttribute("uv");
			const cx =
				(
					{
						LunarCards3D: 627,
						ScarletReaper3D: 632,
						RoseArc3D: 629,
						SnowDrum3D: 626,
					} as Record<string, number>
				)[model] ?? 651;
			const upper =
				model === "ScarletReaper3D" ? 351 : model === "RoseArc3D" ? 328 : 284;
			const width =
				lerp(231, upper, smoothstep(depth, 0.29, 1.09)) +
				36 * smoothstep(depth, 1, 2.36);
			uv.setX(i, (cx + width * x) / 1254);
			if (model === "ScarletReaper3D" && d > 0)
				uv.setY(i, Math.min(0.995, (699 + d * 207) / 1254));
		}
	}
	geometry.computeBoundingSphere();
	const mesh = new T.Mesh(geometry, src.material);
	mesh.name = back ? "Bodice lining" : "Bodice";
	return mesh;
}

// Fit the old hair sections around the new shoulders. The original cut
// ends are gathered into curved locks that taper behind the sleeves.
function tresses(src: T.Mesh, chin: number, model: string) {
	const g = src.geometry.clone();
	const a = g.getAttribute("position");
	const twin = a.count === 2 * 84 * 139;
	for (let i = 0; i < a.count; i++) {
		const x = a.getX(i);
		const y = a.getY(i);
		const z = a.getZ(i);
		const d = -y - chin;
		if (twin) {
			const j = i % 84;
			const side = i < 84 * 139 ? -1 : 1;
			const scarlet = model === "ScarletReaper3D";
			const mix = scarlet ? 0 : smoothstep(d, -0.26, 0.42);
			const v = Math.max(0, d) / (3.21 - chin);
			const tip = smoothstep(v, 0.52, 1.005);
			const u = j / 83;
			const curl = 0.12 * Math.sin(8 * v) + 0.11 * Math.sin(10 * v + u * 0.5);
			const outer =
				(model === "ScarletReaper3D" ? 1.94 : 1.85) +
				0.15 * Math.sin(5 * v) +
				curl;
			const t = 0.12 + 0.13 * Math.cos(v * 6);
			const rx = lerp(
				t + (outer - t) * u,
				1.52 - 0.41 * v + 0.16 * side + 0.18 * Math.sin(v * 6 + side * 0.45),
				tip,
			);
			const lowY =
				y -
				v *
					(model === "SnowDrum3D" ? 0.58 : 1.04) *
					(0.7 + 0.3 * Math.cos(u * Math.PI));
			a.setXYZ(
				i,
				lerp(x, side * (rx + 0.44 * v), mix),
				lerp(y, lowY - 1.29 * v, mix),
				z - 0.55 * mix - 0.13 * tip,
			);
			if (scarlet && d > -0.63) {
				const gather = smoothstep(d, -0.63, -0.19);
				const uv = g.getAttribute("uv");
				const u0 = lerp(0.23, 1.45, u);
				const strand =
					u0 * (0.74 + 0.31 * Math.sin(d * 3 + u * 1.4)) +
					0.19 * Math.sin(d * 3 + u * 1.6);
				a.setXYZ(
					i,
					lerp(x, side * strand, gather),
					y - 0.09 * gather,
					z - 0.86 * gather,
				);
				const f = smoothstep(d, -0.52, -0.24);
				uv.setX(
					i,
					lerp(
						uv.getX(i),
						(632 + side * (163 + 162 * u + 17 * Math.sin(d * 4))) / 1254,
						f,
					),
				);
				uv.setY(
					i,
					lerp(uv.getY(i), 0.364 + 0.148 * smoothstep(d, -0.4, 0.48), f),
				);
			}
		} else {
			const drop = smoothstep(d, -0.12, 2.57);
			const tail = smoothstep(d, 1.39, 2.61);
			a.setXYZ(
				i,
				lerp(
					x + 0.14 * drop + 0.31 * Math.sin(d * 4) * drop,
					-2.45 + 0.24 * Math.cos(d * 3),
					tail,
				),
				y - drop * (2.16 - 0.3 * Math.cos(3 * x)),
				z - 0.41 * drop,
			);
		}
	}
	g.computeBoundingSphere();
	const hair = new T.Mesh(g, src.material);
	hair.name = "FigureTrain";
	return hair;
}

export function frameFor(id: string, aspect: number) {
	const [chin, crown, crest] = profiles[id];
	const scale = -ground / (7 * (chin + crown));
	const top = (chin + crest) * scale + 0.24;
	const width =
		id === "SnowDrum3D" || id === "Moonwhite"
			? 9.02
			: id === "PlumBlossom"
				? 8.73
				: 8.21;
	const bottom = ground - 0.21;
	const span = Math.max(top - bottom, width / Math.max(0.01, aspect));
	return { span, center: span / 2 + bottom, scale, chin };
}

export function makeFigure(scene: T.Group, model: string) {
	const dye = wardrobe(model);
	const { scale, chin } = frameFor(model, 1);
	const root = new T.Group();
	const bodice = new T.Group();
	const mantle = new T.Group();
	root.name = "Figure";
	bodice.name = "Upper body";
	mantle.name = "Gown";
	const head = scene.getObjectByName("Head");
	const original = scene.getObjectByName("BodyRoot");
	if (!head || !original) throw new Error("Missing avatar rig");
	const sky = scene.getObjectByName("Sky");
	const train = head.getObjectByName("Train");
	// The reaper's cheek strands originally stop in a straight line above
	// the collar. Give them curled ends, keeping the original for close-ups.
	const fringe =
		model === "ScarletReaper3D" ? head.getObjectByName("Silk") : null;
	const locks =
		fringe instanceof T.Mesh
			? new T.Mesh(fringe.geometry.clone(), fringe.material)
			: null;
	if (locks) {
		const pos = locks.geometry.getAttribute("position");
		for (let i = 0; i < pos.count; i++) {
			const x = pos.getX(i);
			const y = pos.getY(i);
			const z = pos.getZ(i);
			const u = Math.abs(x);
			const strand = smoothstep(-y, -0.08, 0.498) * smoothstep(u, 0.35, 0.68);
			const length = 0.8 + 0.15 * Math.sin(11 * u) + 0.15 * Math.sin(4 * u);
			pos.setXYZ(
				i,
				x +
					Math.sign(x) *
						strand *
						(1.01 - u + 0.18 * Math.sin(6 * u) + 0.16 * Math.cos(y * 9)),
				y - strand * length,
				z - 0.33 * strand,
			);
		}
		locks.geometry.computeBoundingSphere();
		locks.name = "FigureSilk";
		head.add(locks);
	}
	const longHair = train instanceof T.Mesh ? tresses(train, chin, model) : null;
	if (longHair) head.add(longHair);
	const clothes = gown(dye);
	const arms = makeSleeves(model);
	arms.root.scale.set(0.95, 1.09, 1);
	const belt = sash(dye);
	const knot = pendant(dye);
	const [lean, turn, gaze, tilt] = stances[model];
	const feet = makeLegs(model);
	for (const part of original.children) {
		if (!(part instanceof T.Mesh)) continue;
		if (model === "Moonbrush3D") {
			if (part.name === "Brush") continue;
			const copy = part.clone();
			const g = part.geometry.clone();
			const position = g.getAttribute("position");
			for (let i = 0; i < position.count; i++) {
				const x = position.getX(i);
				const h = -position.getY(i) - chin;
				const shrink = smoothstep(h, 0.41, 1.56);
				position.setXYZ(
					i,
					x * (1 - 0.48 * shrink) * lerp(0.65, 1, smoothstep(h, 0.08, 0.6)),
					h <= 0 ? -h * 0.32 : -h * 1.55,
					position.getZ(i) * (1 - 0.33 * shrink),
				);
			}
			g.computeBoundingSphere();
			copy.geometry = g;
			bodice.add(copy);
		} else if (part.name === "Robe" || part.name === "Return")
			bodice.add(tunic(part, chin, part.name === "Return", model));
	}
	const flow = mantleFor(dye);
	bodice.add(arms.root, flow);
	mantle.add(clothes, belt, knot);
	root.add(feet, bodice, mantle);
	scene.add(root);
	function show(full: boolean) {
		root.visible = full;
		if (original) original.visible = !full;
		if (train && longHair) {
			train.visible = !full;
			longHair.visible = full;
			train.name = full ? "PortraitTrain" : "Train";
			longHair.name = full ? "Train" : "FigureTrain";
		}
		if (locks && fringe) {
			locks.visible = full;
			fringe.visible = !full;
		}
		if (sky) sky.visible = !full;
		head?.scale.setScalar(full ? scale : 1);
		head?.position.set(0, full ? chin * scale : 0, full ? -0.055 : 0);
	}
	function pose(t: number, jaw: number, reduced: boolean) {
		const phase = reduced ? 0 : t;
		const breath = Math.sin(phase * 1.59);
		const sway = Math.sin(phase * 0.96);
		const roll = lean + 0.009 * sway;
		const neck = -2.45 * Math.sin(roll);
		const lift = 2.45 * (Math.cos(roll) - 1) + 0.015 * breath;
		bodice.position.set(neck, lift, 0);
		bodice.rotation.set(0, turn, roll, "ZXY");
		head?.position.set(neck - 0.018 * sway, chin * scale + lift, -0.055);
		arms.pose(phase, jaw, reduced);
		clothes.rotation.y = 0.024 * sway;
		flow.rotation.y = 0.024 * Math.sin(phase * 1.24);
		knot.rotation.z = 0.037 * Math.sin(phase * 1.96) + 0.019 * sway;
	}
	return { root, show, pose, gaze, tilt };
}
