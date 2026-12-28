import * as THREE from "three";
import { type Gesture, attachProps, gesture } from "./gnm-props";

type Dye = {
	yoke: number;
	silk: number;
	light: number;
	lining: number;
	trim: number;
	stone: number;
	petals: number;
};

const dyes: Record<string, Dye> = {
	Moonwhite: {
		yoke: 0x463253,
		silk: 0x8171af,
		light: 0xcac3ef,
		lining: 0x369889,
		trim: 0xffdc97,
		stone: 0x90f0d1,
		petals: 4,
	},
	PlumBlossom: {
		yoke: 0x702f55,
		silk: 0xce7595,
		light: 0xffd8d9,
		lining: 0xb84568,
		trim: 0xffd596,
		stone: 0xffbfd6,
		petals: 5,
	},
	Starfall: {
		yoke: 0x252451,
		silk: 0x53609d,
		light: 0x8f98e1,
		lining: 0x40438a,
		trim: 0xffdf91,
		stone: 0xa0efff,
		petals: 4,
	},
	Moonbrush3D: {
		yoke: 0x552844,
		silk: 0x946397,
		light: 0xc3bdec,
		lining: 0x63568b,
		trim: 0xffd48a,
		stone: 0xa1e9c2,
		petals: 5,
	},
	LunarCards3D: {
		yoke: 0x321951,
		silk: 0x61418d,
		light: 0xaf78ca,
		lining: 0x703f87,
		trim: 0xffce6b,
		stone: 0xdb99ff,
		petals: 8,
	},
	ScarletReaper3D: {
		yoke: 0x27202e,
		silk: 0x4e2333,
		light: 0xac263f,
		lining: 0xa61530,
		trim: 0xe3d8da,
		stone: 0xff2f43,
		petals: 4,
	},
	RoseArc3D: {
		yoke: 0x221722,
		silk: 0x572031,
		light: 0xce2440,
		lining: 0xa51932,
		trim: 0xebbbac,
		stone: 0xfa2443,
		petals: 7,
	},
	SnowDrum3D: {
		yoke: 0x324596,
		silk: 0xf9f7ff,
		light: 0xbdd8ff,
		lining: 0x4a76d0,
		trim: 0xffdb91,
		stone: 0xe3f9ff,
		petals: 6,
	},
};

const V = THREE.Vector3;
type Point = THREE.Vector3;
const tau = Math.PI * 2;
const { sin, cos, PI } = Math;
const { smoothstep } = THREE.MathUtils;
const color = (hex: number) => new THREE.Color(hex);
type Surface = (t: number, angle: number) => [Point, THREE.Color];

// Weld each ring across its seam and collect the whole material in one buffer.
class Loft {
	private xyz: number[] = [];
	private rgb: number[] = [];
	private indices: number[] = [];

	rings(rows: number, sides: number, point: Surface, reverse = false) {
		const base = this.xyz.length / 3;
		for (let i = 0; i <= rows; i++) {
			for (let j = 0; j < sides; j++) {
				const [p, c] = point(i / rows, (tau * j) / sides);
				this.xyz.push(p.x, p.y, p.z);
				this.rgb.push(c.r, c.g, c.b);
				if (i === 0) continue;
				const a = base + (i - 1) * sides + j;
				const b = base + (i - 1) * sides + ((j + 1) % sides);
				const c1 = a + sides;
				const d = b + sides;
				if (reverse) this.indices.push(a, b, c1, b, d, c1);
				else this.indices.push(a, c1, b, b, c1, d);
			}
		}
	}

	build(origin: Point, material: THREE.Material, name: string) {
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(this.xyz, 3));
		geo.setAttribute("color", new THREE.Float32BufferAttribute(this.rgb, 3));
		geo.setIndex(this.indices);
		geo.translate(-origin.x, -origin.y, -origin.z);
		geo.computeVertexNormals();
		const mesh = new THREE.Mesh(geo, material);
		mesh.name = name;
		return mesh;
	}
}

// Each section specifies the two seams and the half-width vector between
// them. The long seam hangs below the bent elbow even when the wrist lifts.
type Section = [number, number, number, number, number, number, number, number];
const shoulder: Section[] = [
	[0.51, -0.455, 0.02, 0.51, -0.455, 0.02, 0, 0],
	[0.762, -0.567, 0.327, 0.762, -0.567, -0.313, 0.324, 0],
	[0.95, -0.789, 0.436, 0.95, -0.789, -0.425, 0.38, 0],
	[1.035, -1.116, 0.415, 1.046, -1.116, -0.41, 0.345, 0],
];
const raised: Section[] = [
	[1.109, -1.45, 0.405, 1.175, -1.64, -0.49, 0.378, -0.012],
	[1.197, -1.725, 0.427, 1.31, -2.235, -0.53, 0.379, -0.108],
	[1.336, -1.78, 0.501, 1.428, -2.885, -0.43, 0.368, -0.221],
	[1.481, -1.64, 0.555, 1.631, -3.314, -0.265, 0.354, -0.354],
	[1.613, -1.466, 0.641, 1.916, -3.627, 0.023, 0.316, -0.458],
	[1.728, -1.358, 0.695, 2.243, -3.782, 0.32, 0.255, -0.536],
	[1.814, -1.315, 0.758, 2.412, -3.752, 0.546, 0.213, -0.514],
];
const relaxed: Section[] = [
	[1.132, -1.536, 0.455, 1.204, -1.585, -0.489, 0.405, 0.03],
	[1.228, -1.94, 0.519, 1.393, -2.12, -0.506, 0.493, 0.086],
	[1.296, -2.325, 0.556, 1.581, -2.657, -0.474, 0.507, 0.132],
	[1.349, -2.716, 0.666, 1.786, -3.188, -0.402, 0.603, 0.222],
	[1.402, -3.108, 0.825, 2.026, -3.735, -0.376, 0.663, 0.353],
	[1.438, -3.421, 0.961, 2.178, -4.211, -0.302, 0.571, 0.485],
	[1.467, -3.647, 1.05, 2.182, -4.497, -0.16, 0.454, 0.55],
];

function handFrame(up: boolean, pose: Gesture) {
	let along = (
		up ? new V(0.84, 0.05, 0.54) : new V(-0.044, -0.966, 0.254)
	).normalize();
	let palm = up ? new V(-0.24, 0.91, 0.36) : new V(0.821, 0, -0.57);
	if (pose.kind === "grip") {
		// Across the four knuckles is the long axis of the handle. Project
		// the incoming forearm into its normal plane to avoid a broken wrist.
		const knuckles = pose.axis.clone().multiplyScalar(up ? -1 : 1);
		along = pose.center.clone().sub(pose.elbow).projectOnPlane(knuckles);
		along.z += 0.58;
		along.projectOnPlane(knuckles).normalize();
		palm = knuckles.clone().cross(along);
	} else if (pose.kind === "wave" || pose.kind === "reach") {
		along = pose.axis.clone().normalize();
		palm = pose.kind === "wave" ? new V(-0.25, 0, 1) : new V(-0.16, 0.75, 0.64);
	}
	const across = along.clone().cross(palm).normalize();
	palm.crossVectors(across, along);
	const basis = new THREE.Matrix4().makeBasis(along, palm, across);
	const hold =
		pose.kind === "grip" ? new V(0.301, 0.169, 0) : new V(0.205, 0.085, 0);
	const origin = pose.center.clone();
	if (pose.kind !== "rest") origin.sub(hold.applyMatrix4(basis));
	const direction = origin.clone().sub(pose.elbow).normalize();
	return { origin, basis, direction, pose };
}
type Frame = ReturnType<typeof handFrame>;

// Fit the short seam to the wrist and the long seam to the weighted
// bottom of the silk. The lower hand on a brush turns back towards the body.
function billow(up: boolean, frame: Frame, white: boolean): Section[] {
	const E = frame.pose.elbow.clone();
	const W = frame.origin
		.clone()
		.addScaledVector(frame.direction, white ? -0.172 : -0.241);
	E.x = Math.abs(E.x);
	W.x = Math.abs(W.x);
	const base = E.y;
	const fore = E.clone().lerp(W, 0.62);
	return [
		[
			0.757 + 0.338 * E.x,
			0.48 * base - 0.581,
			0.443,
			0.66 + 0.451 * E.x,
			base + 0.242,
			-0.423,
			0.38,
			0,
		],
		[
			E.x - 0.398,
			base + 0.336,
			E.z + 0.305,
			E.x - 0.166,
			base - 0.32,
			-0.383,
			0.429,
			-0.047,
		],
		[
			E.x - 0.23,
			base + 0.233,
			E.z + 0.389,
			E.x + 0.026,
			base - 0.84,
			-0.391,
			0.46,
			-0.111,
		],
		[
			0.63 * E.x + 0.37 * W.x - 0.173,
			0.63 * E.y + 0.37 * W.y + 0.231,
			0.54 * E.z + 0.46 * W.z + 0.21,
			E.x + 0.33,
			base - 1.242,
			-0.223,
			0.509,
			up ? -0.255 : 0.107,
		],
		[
			fore.x - 0.123,
			fore.y + 0.257,
			fore.z + 0.149,
			E.x + 0.631,
			base - 1.51,
			0.061,
			0.45,
			up ? -0.397 : 0.285,
		],
		[
			0.23 * E.x + 0.77 * W.x - 0.104,
			0.23 * E.y + 0.77 * W.y + 0.211,
			W.z + 0.013,
			E.x + 0.924,
			base - 1.608,
			0.382,
			0.382,
			up ? -0.39 : 0.334,
		],
		[
			W.x - 0.092,
			W.y + 0.194,
			W.z + 0.027,
			E.x + 1.008,
			base - 1.53,
			0.627,
			up ? 0.281 : 0.421,
			up ? -0.408 : 0.322,
		],
	];
}

// Fitted garments and the drummer's bare arms need a continuous transported
// cross-section at the elbow. This avoids flipping a ring during a high wave.
function fitted(up: boolean, frame: Frame, model: string) {
	const side = up ? 1 : -1;
	const start = new V(side * 0.947, -0.836, 0.034);
	const elbow = frame.pose.elbow;
	const cuff = frame.origin.clone().addScaledVector(frame.direction, -0.124);
	const wave = frame.pose.kind === "wave";
	const upper = start.clone().lerp(elbow, 0.44);
	const hinge = elbow
		.clone()
		.multiplyScalar(0.84)
		.addScaledVector(start, 0.085)
		.addScaledVector(cuff, 0.075);
	const line = new THREE.CatmullRomCurve3(
		[
			new V(0.59 * side, -0.452, 0.014),
			new V(0.794 * side, -0.653, 0.032),
			start,
			upper,
			start.clone().lerp(elbow, 0.763),
			hinge,
			elbow.clone().lerp(cuff, 0.209),
			elbow.clone().lerp(cuff, 0.432),
			elbow.clone().lerp(cuff, 0.658),
			elbow.clone().lerp(cuff, 0.845),
			cuff,
		],
		false,
		"catmullrom",
	);
	const rose = model === "RoseArc3D";
	const armor = model === "ScarletReaper3D";
	const frames = line.computeFrenetFrames(40, false);
	const top = new V(0, 0, 1).projectOnPlane(frames.tangents[0]).normalize();
	const ax = top.dot(frames.normals[0]);
	const ay = top.dot(frames.binormals[0]);
	const major = frames.normals.map((n, i) =>
		n.clone().multiplyScalar(ax).addScaledVector(frames.binormals[i], ay),
	);
	const minor = major.map((n, i) =>
		n.clone().cross(frames.tangents[i]).multiplyScalar(side),
	);
	const widths = armor
		? [0, 0.31, 0.366, 0.284, 0.225, 0.239, 0.26, 0.244, 0.207, 0.172, 0.143]
		: rose
			? [
					0, 0.311, 0.339, 0.277, 0.227, 0.208, 0.222, 0.206, 0.259, 0.354,
					0.329,
				]
			: [0, 0.321, 0.317, 0.232, 0.199, 0.181, 0.19, 0.172, 0.15, 0.137, 0.123];
	return (t: number, a: number, h = 0) => {
		const i = Math.min(39, Math.floor(t * 40));
		const j = Math.min(9, Math.floor(t * 10));
		const f = t * 40 - i;
		const w = THREE.MathUtils.lerp(widths[j], widths[j + 1], t * 10 - j);
		const flare = rose ? smoothstep(t, 0.715, 0.928) : 0;
		const p = line.getPointAt(t);
		const radius = w + h + flare * 0.078 * cos(8 * a + 5 * t);
		p.y += flare * 0.109 * sin(6 * a + 2 * t);
		if (wave) p.y += 0.027 * sin(PI * t);
		return p
			.addScaledVector(major[i].clone().lerp(major[i + 1], f), cos(a) * radius)
			.addScaledVector(minor[i].clone().lerp(minor[i + 1], f), sin(a) * radius);
	};
}

function sleevePath(up: boolean, model: string, frame: Frame) {
	const side = up ? 1 : -1;
	if (
		model === "RoseArc3D" ||
		model === "ScarletReaper3D" ||
		model === "SnowDrum3D"
	)
		return fitted(up, frame, model);
	const rows = shoulder.concat(
		frame.pose.kind === "grip"
			? billow(up, frame, model === "Moonwhite")
			: up
				? raised
				: relaxed,
	);
	const flutes =
		model === "RoseArc3D" ? 8 : model === "ScarletReaper3D" ? 4 : 6;
	const flare =
		model === "SnowDrum3D" ? 0.75 : model === "LunarCards3D" ? 1.17 : 1;
	const curve = (f: (row: Section) => Point) =>
		new THREE.CatmullRomCurve3(rows.map(f), false, "catmullrom");
	const short = curve((s) => new V(side * s[0], s[1], s[2]));
	const long = curve((s) => new V(side * s[3], s[4], s[5]));
	const breadth = curve((s) => new V(side * s[6], 0, s[7]));
	return (t: number, a: number, relief = 0) => {
		const p = short.getPoint(t);
		const q = long.getPoint(t);
		const major = p.clone().sub(q).multiplyScalar(0.5);
		const minor = breadth.getPoint(t);
		const lunar = model === "LunarCards3D";
		const wave = smoothstep(t, lunar ? 0.34 : 0.17, 0.72);
		const crease = flutes * a + 2.9 * t + 0.51 * sin(7 * t + a);
		const fold =
			sin(crease) + 0.47 * sin(3 * a - 5 * t) + 0.27 * sin(2 * crease);
		const swell = 1 + wave * (0.113 * fold + 0.052 * sin(9 * a - t));
		const length = major.length();
		const width = minor.length();
		const center = p.lerp(q, 0.5);
		// Let the shoulder fall away from the collar, then gather the material
		// diagonally at the elbow. Only the long seam changes length by costume.
		const outside =
			sin(a) * Math.min(1, t * 8) * (1 - smoothstep(t, 0.18, 0.45));
		const hanging = (1 - cos(a)) * 0.5;
		center.y -= 0.143 * outside + (flare - 1) * hanging * wave;
		if (lunar) {
			const exposed = 1 - smoothstep(t, 0.29, 0.415);
			major.multiplyScalar(1 - 0.223 * exposed);
			minor.multiplyScalar(1 - 0.218 * exposed);
			center.x += 0.225 * side * wave * hanging;
			center.y -= 0.538 * wave * hanging;
		}
		center.y += wave * (0.091 * fold - 0.057 * cos(2 * a)) * (up ? 0.47 : 1);
		center.x += side * (up ? 0.056 : 0.024) * wave * fold;
		center.z += wave * (0.038 * fold + 0.031 * sin(10 * a + 6.8 * t));
		return center
			.addScaledVector(
				major,
				cos(a) * (1 + (relief + 0.061 * fold * wave) / (length || 1)),
			)
			.addScaledVector(minor, sin(a) * (swell + relief / (width || 1)));
	};
}

// A soft shoulder cape covers the join to the bodice. Its bias-cut hem
// runs down the outside of the upper arm instead of making a straight band.
function cape(
	up: boolean,
	path: ReturnType<typeof sleevePath>,
	dye: Dye,
	model: string,
	silk: Loft,
	metal: Loft,
) {
	const rose = model === "RoseArc3D";
	const star = model === "LunarCards3D" || model === "Starfall";
	const snow = model === "SnowDrum3D";
	const side = up ? 1 : -1;
	const hem = (a: number) =>
		(rose ? 0.284 : snow ? 0.227 : 0.253) +
		0.077 * sin(a) +
		(rose ? 0.031 : 0.013) * cos(dye.petals * a + 0.3);
	const panel = (v: number, a: number, h: number) => {
		const t = 0.057 + (hem(a) - 0.057) * v;
		const drape =
			0.068 * v + v * v * (0.034 + (rose ? 0.062 : 0.032) * sin(6 * a));
		const p = path(t, a, drape + h);
		p.y += 0.017 * sin(a * 6 + 1.8 * v) * v;
		return p;
	};
	silk.rings(
		11,
		48,
		(v, a) => {
			const c = color(dye.yoke).lerp(color(dye.silk), 0.19 * (1 - v));
			const ruffle = 0.27 + 0.19 * cos(6 * a + v);
			c.lerp(color(rose ? dye.light : dye.lining), ruffle * v ** 2);
			return [panel(v, a, 0), c.multiplyScalar(0.98 + 0.17 * sin(5 * a))];
		},
		!up,
	);
	metal.rings(
		3,
		48,
		(v, a) => {
			const p = panel(0.945 + 0.061 * v, a, 0.012);
			return [p, color(dye.trim)];
		},
		!up,
	);
	if (star || snow) {
		metal.rings(
			2,
			48,
			(v, a) => {
				const p = panel(0.786 + 0.036 * v + 0.047 * sin(8 * a), a, 0.013);
				return [p, color(dye.trim)];
			},
			!up,
		);
	}

	// Petals and leaves share the pin's axis and sit above the folded edge.
	const origin = new V(side * 0.905, -0.811, 0.51);
	const petal = (
		a: number,
		length: number,
		width: number,
		z: number,
		tint: number,
	) => {
		metal.rings(
			5,
			8,
			(t, b) => {
				const d = length * t;
				const span = width * sin(Math.PI * t) ** (star || snow ? 1.38 : 0.55);
				const w = span * cos(b);
				const p = new V(
					side * (sin(a) * d + cos(a) * w),
					-cos(a) * d + sin(a) * w,
					z + span * sin(b) * 0.52 - 0.044 * t ** 2,
				);
				const c = color(tint).lerp(color(dye.trim), smoothstep(t, 0.56, 1));
				return [p.add(origin), c];
			},
			!up,
		);
	};
	petal(0.44, 0.321, 0.051, -0.012, dye.lining);
	petal(1.06, 0.318, 0.043, -0.028, dye.trim);
	petal(-0.21, 0.227, 0.048, -0.024, dye.trim);
	const count = star ? 8 : snow ? 6 : 5;
	const tint = model === "Moonbrush3D" ? 0xffedbf : dye.stone;
	for (let j = 0; j < count; j++) {
		const a = (tau * j) / count + (star ? 0 : 0.43);
		const length = star && j % 2 === 0 ? 0.215 : 0.164;
		petal(a, length, star || snow ? 0.041 : 0.072, 0.027, tint);
		if (rose) petal(a + 0.58, 0.112, 0.053, 0.067, dye.light);
	}
	metal.rings(5, 10, (t, a) => {
		const r = 0.061 * sin(Math.PI * t);
		const p = new V(r * cos(a), r * sin(a), 0.12 - 0.102 * t);
		return [p.add(origin), color(t < 0.31 ? 0xfff3d7 : dye.trim)];
	});
}

function tendril(
	up: boolean,
	path: ReturnType<typeof sleevePath>,
	dye: Dye,
	metal: Loft,
) {
	const gold = color(dye.trim);
	const stem = (v: number) => {
		const phase = 5.8 * v - 0.68;
		return up ? -1.196 - 0.398 * sin(phase) : 0.338 + 0.437 * sin(phase);
	};
	const at = (v: number, a: number, h: number) => path(0.41 + v * 0.481, a, h);
	metal.rings(23, 4, (v, a) => {
		const w = (up ? 0.014 : 0.025) * (0.52 + v);
		return [at(v, stem(v) + w * cos(a), 0.021 + 0.007 * sin(a)), gold];
	});
	for (let j = 0; j < 9; j++) {
		const v = 0.124 + 0.098 * j;
		const sign = j % 2 ? 1 : -1;
		const radius = up ? 0.127 : 0.179;
		metal.rings(5, 6, (t, b) => {
			const bulge = sin(Math.PI * t);
			const a = stem(v) + sign * radius * (t + 0.37 * bulge * cos(b));
			const p = at(v - t * 0.077, a, 0.021 + bulge * (0.009 + 0.014 * sin(b)));
			return [p, gold.clone().lerp(color(dye.stone), j % 3 === 0 ? bulge : 0)];
		});
	}
}

function tailored(
	up: boolean,
	path: ReturnType<typeof sleevePath>,
	dye: Dye,
	model: string,
	silk: Loft,
	metal: Loft,
) {
	const armor = model === "ScarletReaper3D";
	const rose = model === "RoseArc3D";
	const shell = armor ? metal : silk;
	shell.rings(
		40,
		32,
		(t, a) => {
			if (!rose && !armor)
				return [
					path(t, a),
					color(0xffdfcc).lerp(color(0xf4aca1), 0.086 + 0.062 * sin(2 * a)),
				];
			if (armor) {
				const plate = color(0x362c3d).lerp(
					color(0xb8b3c2),
					0.41 + 0.34 * cos(a * 5 + t * 3),
				);
				return [path(t, a), t < 0.435 || t > 0.539 ? plate : color(0x271c29)];
			}
			const c = color(0x241a29).lerp(
				color(0xd02145),
				smoothstep(t, 0.703, 0.917),
			);
			if (t > 0.956) c.lerp(color(0x301426), 0.745);
			return [path(t, a), c.multiplyScalar(0.84 + 0.164 * sin(8 * a + 4 * t))];
		},
		!up,
	);
	const band = (t: number, w: number, c: number, drop = 0) => {
		metal.rings(
			3,
			32,
			(v, a) => {
				const depth = t + w * (v - 0.5) + drop * cos(4 * a);
				return [path(depth, a, 0.014 + 0.012 * sin(PI * v)), color(c)];
			},
			!up,
		);
	};
	if (armor) {
		for (let i = 0; i < 5; i++) {
			const t = [0.088, 0.183, 0.272, 0.526, 0.691][i];
			const reach = i < 3 ? 0.131 : 0.178;
			metal.rings(
				7,
				32,
				(v, a) => {
					const edge = t + v * (reach + 0.036 * cos(a * 4));
					const h = (i < 3 ? 0.13 : 0.066) * v + 0.017;
					const dyeColor = i < 3 ? 0x94172d : 0x766a7e;
					const c = color(dyeColor).lerp(
						color(0x261926),
						0.351 + 0.216 * cos(4 * a),
					);
					return [path(edge, a, h), v === 1 ? color(0xf6e9e0) : c];
				},
				!up,
			);
		}
		for (const t of [0.452, 0.527, 0.917, 0.967])
			band(t, 0.023, dye.trim, 0.01);
	} else if (rose) {
		cape(up, path, dye, model, silk, metal);
		for (const sign of [-1, 1]) {
			metal.rings(39, 4, (v, a) => {
				const theta = sign * v * tau * 1.34 + 0.053 * cos(a);
				return [
					path(0.303 + 0.45 * v, theta, 0.012 + 0.007 * sin(a)),
					color(0xbf897e),
				];
			});
		}
		band(0.758, 0.041, dye.lining, 0.021);
		band(0.805, 0.018, dye.trim, 0.02);
		band(0.955, 0.026, 0x241224, 0.016);
	} else {
		band(0.296, 0.051, dye.silk);
		band(0.322, 0.02, dye.trim);
		band(0.347, 0.021, dye.yoke);
		band(0.921, 0.049, dye.yoke);
		band(0.961, 0.025, dye.trim);
	}
	silk.rings(
		4,
		32,
		(v, a) => {
			const p = path(1, a);
			p.lerp(path(0.966, a, -0.108), v);
			return [p, color(rose ? 0x281522 : armor ? 0x382939 : 0xffdfcc)];
		},
		!up,
	);
}

function drape(
	up: boolean,
	dye: Dye,
	model: string,
	silk: Loft,
	metal: Loft,
	frame: Frame,
) {
	const path = sleevePath(up, model, frame);
	if (
		model === "ScarletReaper3D" ||
		model === "SnowDrum3D" ||
		model === "RoseArc3D"
	) {
		tailored(up, path, dye, model, silk, metal);
		return null;
	}
	const lunar = model === "LunarCards3D";
	const gold = color(dye.trim);
	const dark = color(dye.yoke);
	const sides = 52;
	const rim = path;
	silk.rings(
		40,
		sides,
		(t, a) => {
			if (lunar && t < 0.303) return [path(t, a), color(0xffddc9)];
			const c = dark.clone().lerp(color(dye.silk), smoothstep(t, 0.075, 0.47));
			c.lerp(color(dye.light), smoothstep(t, 0.38, 0.93) * 0.77);
			c.lerp(dark, smoothstep(t, 0.835, 0.975) * 0.94);
			const crease = 6 * a + 2.9 * t + 0.51 * sin(7 * t + a);
			const shade =
				0.9 +
				0.175 * sin(crease) +
				0.065 * sin(2 * crease) -
				0.077 * cos(9 * a - t) +
				0.09 * sin(23 * t + 3 * a);
			return [rim(t, a, 0), c.multiplyScalar(shade)];
		},
		!up,
	);
	// A second surface faces the inside. The piping bridges the two cut edges.
	silk.rings(
		16,
		sides,
		(v, a) => {
			const t = 0.6 + v * 0.4;
			const c = dark.clone().lerp(color(dye.lining), v ** 1.35);
			const sheen =
				0.86 + 0.16 * sin(6 * a + 3 * t) + 0.14 * cos(17 * t + 2 * a);
			return [path(t, a, -0.044), c.multiplyScalar((0.36 + 0.69 * v) * sheen)];
		},
		up,
	);
	metal.rings(
		4,
		sides,
		(v, a) => {
			const p = path(1, a, 0.007 - v * 0.057);
			p.y -= (up ? 0.006 : 0.014) * sin(v * Math.PI);
			if (up) p.z += 0.018 * sin(v * Math.PI);
			return [p, gold];
		},
		!up,
	);
	const braid = (mid: number, width: number, c: THREE.Color, wave = 0) => {
		metal.rings(
			3,
			sides,
			(v, a) => {
				const t = mid + width * (v - 0.5) + wave * cos(10 * a);
				const h = 0.009 + 0.007 * sin(Math.PI * v);
				return [rim(t, a, h), c];
			},
			!up,
		);
	};
	braid(0.89, 0.009, gold, 0.024);
	braid(0.903, 0.009, gold, 0.024);
	braid(0.934, 0.013, gold);
	braid(0.962, 0.031, color(dye.lining));
	braid(0.985, 0.017, gold);

	// Relief embroidery follows the folds, including the reverse-facing seam.
	const jewel = (
		t: number,
		a: number,
		radius: number,
		rays: number,
		gem: number,
	) => {
		const count = rays * 4;
		const length = up ? 2.45 : 3.9;
		const span = up && t > 0.6 ? 0.81 : 0.45;
		metal.rings(
			3,
			count,
			(v, b) => {
				const cut = rays === 5 || rays === 7 ? 0.26 : 0.53;
				const r = radius * v * (1 - cut * (1 - cos(rays * b)) * 0.5);
				const p = rim(
					t + (r * cos(b)) / length,
					a + (r * sin(b)) / span,
					0.018 + 0.025 * (1 - v),
				);
				return [p, gold.clone().lerp(color(gem), 1 - smoothstep(v, 0.54, 1))];
			},
			!up,
		);
	};
	if (lunar) {
		braid(0.235, 0.021, gold, 0.01);
		braid(0.314, 0.052, color(dye.yoke));
		braid(0.287, 0.014, gold);
		braid(0.343, 0.018, gold, 0.019);
		for (let i = 0; i < 8; i++) jewel(0.357, (tau * i) / 8, 0.07, 4, dye.trim);
	} else cape(up, path, dye, model, silk, metal);
	tendril(up, path, dye, metal);
	for (let j = 0; j < 13; j++) {
		jewel(0.847, (tau * (j + 0.5)) / 13, 0.056, 4, dye.trim);
	}
	for (const angle of up ? [-1.12, 1.29] : [0.21, 2.66]) {
		jewel(0.667, angle, 0.116, dye.petals, dye.stone);
		jewel(0.775, angle + 0.42, 0.086, dye.petals, dye.trim);
		jewel(0.604, angle + 0.67, 0.058, 4, dye.trim);
		jewel(0.508, angle - 0.43, 0.096, dye.petals, dye.stone);
		jewel(0.426, angle + 0.13, 0.053, 4, dye.trim);
	}
	return path(1, Math.PI);
}

function tassel(end: Point, dye: Dye, metal: Loft) {
	// Braided knot, enamel bead, ferrule and fluted silk skirt.
	const profile = [
		[0.03, 0.012, dye.trim],
		[-0.06, 0.018, dye.trim],
		[-0.09, 0.05, dye.trim],
		[-0.11, 0.064, dye.stone],
		[-0.15, 0.057, dye.stone],
		[-0.18, 0.027, dye.trim],
		[-0.21, 0.045, dye.trim],
		[-0.23, 0.042, dye.trim],
		[-0.26, 0.047, dye.lining],
		[-0.38, 0.064, dye.lining],
		[-0.48, 0.093, dye.light],
		[-0.49, 0.077, dye.trim],
		[-0.48, 0, dye.trim],
	];
	metal.rings(profile.length - 1, 16, (t, a) => {
		const [y, r, dyeColor] = profile[Math.round(t * (profile.length - 1))];
		const w = r * (t > 0.64 ? 1 + 0.085 * cos(8 * a) : 1);
		const p = new V(w * sin(a), y, w * cos(a)).add(end);
		return [p, color(dyeColor)];
	});
}

const skin = color(0xffdfca);
const blush = color(0xffb6aa);
const nail = color(0xffdfdf);

function fingers(up: boolean, hand: Loft, pose: Gesture, armored: boolean) {
	// In hand space +X points along the middle finger, +Y out of the palm.
	// Sweep around the phalanges so a flexed tip keeps its round cross section.
	const thumbSide = up ? -1 : 1;
	const grip = pose.kind === "grip";
	const waving = pose.kind === "wave";
	const reach = pose.kind === "reach";
	for (let i = 0; i < 5; i++) {
		const thumb = i === 4;
		const radius = waving
			? [0.063, 0.064, 0.061, 0.055, 0.073][i]
			: [0.055, 0.056, 0.052, 0.046, 0.069][i];
		const start = [0.303, 0.318, 0.309, 0.282][i];
		const length = [0.419, 0.453, 0.411, 0.348][i];
		const spread = thumbSide * (1.5 - i);
		const curl = up ? 0.074 - i * 0.016 : 0.108 + i * 0.012;
		const line = thumb
			? [
					new V(0.08, 0.006, thumbSide * 0.083),
					new V(0.163, 0.028, thumbSide * 0.164),
					new V(0.241, 0.064, thumbSide * (up ? 0.254 : 0.21)),
					new V(0.324, up ? 0.112 : 0.087, thumbSide * (up ? 0.298 : 0.23)),
					new V(0.407, up ? 0.149 : 0.102, thumbSide * (up ? 0.31 : 0.244)),
				]
			: [0, 0.28, 0.55, 0.8, 1].map((t) => {
					const bend = smoothstep(t, 0.38, 1);
					const x = start + length * t - curl * bend * (up ? 0.19 : 0.37);
					const y =
						0.008 * spread ** 2 + curl * t ** 2 - 0.019 * sin(t * Math.PI);
					const z = spread * (0.095 + (up ? 0.065 : 0.02) * t);
					return new V(x, y, z);
				});
		if (grip) {
			const z = spread * 0.097;
			const end = 0.191 + 0.025 * Math.abs(spread);
			line.splice(
				0,
				line.length,
				...(thumb
					? [
							new V(0.067, 0, thumbSide * 0.072),
							new V(0.136, 0.073, thumbSide * 0.158),
							new V(0.176, 0.17, thumbSide * 0.193),
							new V(0.182, 0.261, thumbSide * 0.163),
							new V(0.208, 0.309, thumbSide * 0.058),
						]
					: [
							new V(start - 0.039, 0.006, z),
							new V(0.364, 0.049, z),
							new V(0.427, 0.124, z),
							new V(0.416, 0.219, z),
							new V(0.355, 0.284, z),
							new V(0.278, 0.298, z),
							new V(end, 0.24, z),
						]),
			);
		} else if (waving || reach) {
			for (let j = 0; j < line.length; j++) {
				const r = j / (line.length - 1);
				const p = line[j];
				if (waving) {
					p.z += thumb ? thumbSide * 0.109 * r : spread * 0.029 * r;
					p.y *= 0.42;
				} else if (!thumb) {
					p.y += 0.07 * i * r * r;
					p.x -= 0.044 * i * r * r;
					p.z += spread * 0.019 * r;
				}
			}
		}
		const path = new THREE.CatmullRomCurve3(line, false, "catmullrom");
		const sections = [
			0, 0.14, 0.29, 0.41, 0.48, 0.55, 0.66, 0.74, 0.81, 0.9, 0.952, 0.986, 1,
		];
		const widths = [
			0.91, 1.03, 0.92, 0.89, 0.93, 0.87, 0.8, 0.82, 0.76, 0.75, 0.61, 0.38, 0,
		];
		hand.rings(
			sections.length - 1,
			10,
			(v, a) => {
				const idx = Math.round(v * (sections.length - 1));
				const t = sections[idx];
				const r = widths[idx] * radius * (thumb && t < 0.4 ? 1.22 : 1);
				const axis = path.getTangent(t);
				const across = new V(0, 0, 1).projectOnPlane(axis).normalize();
				const normal = across.clone().cross(axis);
				const p = path
					.getPoint(t)
					.addScaledVector(normal, r * 0.92 * cos(a))
					.addScaledVector(across, r * sin(a));
				const c = skin.clone().lerp(blush, 0.5 * t ** 3);
				if (t > 0.74 && t < 0.986 && cos(a) < -0.68) c.copy(nail);
				if (armored) c.setHex(idx === 4 || idx === 7 ? 0x403545 : 0xbbafbf);
				return [p, c];
			},
			true,
		);
	}
}

function makeHand(
	up: boolean,
	arm: THREE.Group,
	metal: Loft,
	dye: Dye,
	material: THREE.Material,
	frame: Frame,
	armored: boolean,
) {
	const { origin, basis, pose, direction } = frame;
	const bent = pose.kind !== "open" && pose.kind !== "rest";
	const back = direction
		.clone()
		.negate()
		.applyMatrix4(basis.clone().transpose());
	const wrist = new THREE.Group();
	wrist.name = up ? "RaisedWrist" : "RestingWrist";
	wrist.position.copy(origin).sub(arm.position);
	arm.add(wrist);
	const anchor = new THREE.Object3D();
	anchor.name = up ? "Offering" : "Support";
	anchor.position.copy(pose.center).sub(origin);
	wrist.add(anchor);

	const hand = new Loft();
	const profile = [
		[-0.67, 0.146, 0.185],
		[-0.4, 0.131, 0.167],
		[-0.21, 0.114, 0.15],
		[-0.085, 0.103, 0.133],
		[0, 0.094, 0.132],
		[0.057, 0.09, 0.151],
		[0.132, 0.091, 0.183],
		[0.205, 0.085, 0.202],
		[0.287, 0.078, 0.207],
		[0.342, 0.069, 0.198],
		[0.382, 0.052, 0.167],
		[0.404, 0.046, 0.111],
		[0.423, 0, 0],
	];
	const forearm = (x: number, r: number, w: number, a: number) => {
		const bend = Math.max(-x, 0);
		if (bent && x < 0) {
			const length = bend * (1 - 0.27 * smoothstep(bend, 0.212, 0.67));
			const f = smoothstep(bend, 0, 0.235);
			const tangent = new V(-1, 0, 0).lerp(back, f).normalize();
			const taper =
				pose.kind === "wave" ? 1 - 0.34 * smoothstep(bend, 0.095, 0.287) : 1;
			const p = new V(0, r * taper * cos(a), w * taper * sin(a));
			p.applyQuaternion(
				new THREE.Quaternion().setFromUnitVectors(new V(-1, 0, 0), tangent),
			);
			return p.addScaledVector(tangent, length);
		}
		const heel = bend * smoothstep(bend, 0, 0.38);
		const y = (up ? -0.76 : 0.149) * heel + cos(a) * r;
		const z = (up ? -0.085 : 0.064) * heel + sin(a) * w;
		return new V(x, y + 0.47 * z ** 2 * smoothstep(x, 0.1, 0.34), z);
	};
	hand.rings(
		profile.length - 1,
		20,
		(v, a) => {
			const [x, radius, width] = profile[Math.round(v * (profile.length - 1))];
			const c = skin
				.clone()
				.lerp(blush, 0.17 * smoothstep(x, 0, 0.3) * Math.max(0, cos(a)));
			if (armored) c.setHex(x < 0 ? 0x504857 : 0xa89daf);
			return [
				forearm(x, radius, width, a),
				c.multiplyScalar(0.55 + 0.45 * smoothstep(x, -0.48, -0.04)),
			];
		},
		true,
	);
	for (const band of [-0.128, -0.092]) {
		metal.rings(
			4,
			20,
			(t, a) => {
				const h = 0.011 * sin(t * Math.PI);
				const x = band + (t - 0.5) * (band === -0.092 ? 0.036 : 0.022);
				const p = forearm(x, 0.111 + h, 0.143 + h, a)
					.applyMatrix4(basis)
					.add(origin);
				return [p, color(band === -0.092 ? dye.stone : dye.trim)];
			},
			true,
		);
	}
	fingers(up, hand, pose, armored);
	const mesh = hand.build(new V(), material, "Hand");
	mesh.quaternion.setFromRotationMatrix(basis);
	const geo = mesh.geometry;
	const positions = geo.getAttribute("position");
	const curl = new THREE.Float32BufferAttribute(positions.array.slice(), 3);
	for (let i = 0; i < positions.count; i++) {
		const x = positions.getX(i) - 0.38;
		if (x <= 0) continue;
		const y = positions.getY(i);
		const a = x * (up ? 0.78 : 0.47);
		curl.setXY(i, 0.38 + x * cos(a) - y * sin(a), x * sin(a) + y * cos(a));
	}
	geo.morphAttributes.position = [curl];
	mesh.updateMorphTargets();
	wrist.add(mesh);
	return { wrist, mesh, anchor };
}

export function makeSleeves(model: string): {
	root: THREE.Group;
	pose: (seconds: number, speaking: number, reduced: boolean) => void;
} {
	const root = new THREE.Group();
	root.name = "Sleeves";
	const dye = dyes[model] ?? dyes.Moonwhite;
	const fabric = new THREE.MeshStandardMaterial({
		vertexColors: true,
		roughness: 0.57,
		metalness: 0.025,
		side: THREE.DoubleSide,
	});
	const thread = new THREE.MeshStandardMaterial({
		vertexColors: true,
		roughness: 0.34,
		metalness: 0.27,
		side: THREE.DoubleSide,
	});
	const complexion = new THREE.MeshStandardMaterial({
		vertexColors: true,
		roughness: 0.71,
		emissive: 0x351411,
		emissiveIntensity: 0.23,
	});

	function makeArm(up: boolean) {
		const arm = new THREE.Group();
		arm.name = up ? "RaisedArm" : "RestingArm";
		arm.position.set(up ? 1.02 : -1.02, -0.85, 0);
		const silk = new Loft();
		const metal = new Loft();
		const frame = handFrame(up, gesture(model, up));
		const end = drape(up, dye, model, silk, metal, frame);
		if (end) tassel(end, dye, metal);
		const { wrist, mesh, anchor } = makeHand(
			up,
			arm,
			metal,
			dye,
			complexion,
			frame,
			model === "ScarletReaper3D",
		);
		arm.add(
			silk.build(arm.position, fabric, "Silk"),
			metal.build(arm.position, thread, "Embroidery"),
		);
		root.add(arm);
		return { arm, wrist, mesh, anchor, grip: frame.pose.kind === "grip" };
	}

	const raisedArm = makeArm(true);
	const restingArm = makeArm(false);
	const props = attachProps(model, raisedArm.anchor, restingArm.anchor);
	const brush = raisedArm.grip && restingArm.grip;
	function pose(seconds: number, speaking: number, reduced: boolean) {
		const t = reduced ? 0 : seconds;
		const talk = reduced ? 0 : THREE.MathUtils.clamp(speaking, 0, 1);
		const sway = sin(1.27 * t);
		const lift = 0.022 * sway + talk * (0.045 + 0.017 * sin(3.7 * t));
		props(t, talk);
		if (brush) {
			// A single rigid transformation of both grips prevents either hand
			// sliding along or through the shaft during the drawing gesture.
			root.rotation.set(-0.42 * lift, 0.016 * sin(0.827 * t), 0.54 * lift);
			return;
		}
		raisedArm.arm.rotation.set(
			-lift * 0.66,
			0.018 * sin(0.84 * t),
			lift * 0.73,
		);
		raisedArm.wrist.rotation.set(0.037 * sin(1.34 * t), 0, lift * 0.81);
		const scythe = model === "ScarletReaper3D" || model === "RoseArc3D";
		restingArm.arm.rotation.set(
			0.012 * sway,
			0,
			scythe ? 0.005 * sin(0.97 * t) : 0.014 * sin(0.97 * t) - 0.016 * talk,
		);
		restingArm.wrist.rotation.set(0, 0.04 * sway, scythe ? 0 : 0.019 * sway);
		if (model === "SnowDrum3D")
			raisedArm.wrist.rotation.z = (0.097 + 0.218 * talk) * sin(4.9 * t);
		if (model === "PlumBlossom")
			raisedArm.wrist.rotation.z = 0.071 * sin(1.39 * t) + 0.112 * talk;
		const high = raisedArm.mesh.morphTargetInfluences;
		const low = restingArm.mesh.morphTargetInfluences;
		if (high && !raisedArm.grip) high[0] = 0.24 * sway ** 2 + 0.62 * talk;
		if (low && !restingArm.grip) low[0] = 0.46 * sin(0.91 * t) ** 2;
	}
	return { root, pose };
}
