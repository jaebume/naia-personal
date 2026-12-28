import * as THREE from "three";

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
const { sin, cos } = Math;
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

function sleevePath(up: boolean, model: string) {
	const side = up ? 1 : -1;
	const rows = shoulder.concat(up ? raised : relaxed);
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
		const wave = smoothstep(t, 0.17, 0.72);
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

function drape(up: boolean, dye: Dye, model: string, silk: Loft, metal: Loft) {
	const path = sleevePath(up, model);
	const armor = model === "ScarletReaper3D";
	const gold = color(dye.trim);
	const dark = color(dye.yoke);
	const sides = 52;
	const rim = path;
	silk.rings(
		40,
		sides,
		(t, a) => {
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
	if (!armor) cape(up, path, dye, model, silk, metal);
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
	if (armor) {
		for (let j = 0; j < 3; j++) {
			metal.rings(
				5,
				sides,
				(v, a) => {
					const t =
						0.064 +
						j * 0.084 +
						v * (0.112 + 0.032 * cos(5 * a) + 0.063 * sin(a));
					const h = (0.022 + 0.117 * v) * (1.17 - j * 0.16);
					const c = color(dye.yoke).lerp(color(dye.lining), 0.26 + 0.43 * v);
					return [path(t, a, h), v === 1 ? gold : c];
				},
				!up,
			);
		}
		jewel(0.367, 0.26, 0.112, 4, dye.stone);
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

function fingers(up: boolean, hand: Loft) {
	// In hand space +X points along the middle finger, +Y out of the palm.
	// Sweep around the phalanges so a flexed tip keeps its round cross section.
	const thumbSide = up ? -1 : 1;
	for (let i = 0; i < 5; i++) {
		const thumb = i === 4;
		const radius = [0.055, 0.056, 0.052, 0.046, 0.069][i];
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
				const across = axis
					.clone()
					.cross(new V(0, 1, 0))
					.normalize();
				const normal = across.clone().cross(axis);
				const p = path
					.getPoint(t)
					.addScaledVector(normal, r * 0.92 * cos(a))
					.addScaledVector(across, r * sin(a));
				const c = skin.clone().lerp(blush, 0.5 * t ** 3);
				if (t > 0.74 && t < 0.986 && cos(a) < -0.68) c.copy(nail);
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
) {
	const along = (
		up ? new V(0.84, 0.05, 0.54) : new V(-0.044, -0.966, 0.254)
	).normalize();
	const palm = up ? new V(-0.24, 0.91, 0.36) : new V(0.821, 0, -0.57);
	const across = along.clone().cross(palm).normalize();
	palm.crossVectors(across, along);
	const basis = new THREE.Matrix4().makeBasis(along, palm, across);
	const center = new V(2.1, -1.45, 1);
	const origin = up
		? center.clone().sub(new V(0.205, 0.085, 0).applyMatrix4(basis))
		: new V(-1.63, -3.95, 0.775);
	const wrist = new THREE.Group();
	wrist.name = up ? "RaisedWrist" : "RestingWrist";
	wrist.position.copy(origin).sub(arm.position);
	arm.add(wrist);
	if (up) {
		const anchor = new THREE.Object3D();
		anchor.name = "Offering";
		anchor.position.copy(center).sub(origin);
		wrist.add(anchor);
	}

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
	fingers(up, hand);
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
	return { wrist, mesh };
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
		const end = drape(up, dye, model, silk, metal);
		if (model !== "ScarletReaper3D" && model !== "RoseArc3D")
			tassel(end, dye, metal);
		const { wrist, mesh } = makeHand(up, arm, metal, dye, complexion);
		arm.add(
			silk.build(arm.position, fabric, "Silk"),
			metal.build(arm.position, thread, "Embroidery"),
		);
		root.add(arm);
		return { arm, wrist, mesh };
	}

	const raisedArm = makeArm(true);
	const restingArm = makeArm(false);
	function pose(seconds: number, speaking: number, reduced: boolean) {
		const t = reduced ? 0 : seconds;
		const talk = reduced ? 0 : THREE.MathUtils.clamp(speaking, 0, 1);
		const sway = sin(1.27 * t);
		const lift = 0.022 * sway + talk * (0.045 + 0.017 * sin(3.7 * t));
		raisedArm.arm.rotation.set(
			-lift * 0.66,
			0.018 * sin(0.84 * t),
			lift * 0.73,
		);
		raisedArm.wrist.rotation.set(0.037 * sin(1.34 * t), 0, lift * 0.81);
		restingArm.arm.rotation.set(
			0.012 * sway,
			0,
			0.014 * sin(0.97 * t) - 0.016 * talk,
		);
		restingArm.wrist.rotation.set(0, 0.04 * sway, 0.019 * sway);
		const high = raisedArm.mesh.morphTargetInfluences;
		const low = restingArm.mesh.morphTargetInfluences;
		if (high) high[0] = 0.24 * sway ** 2 + 0.62 * talk;
		if (low) low[0] = 0.46 * sin(0.91 * t) ** 2;
	}
	return { root, pose };
}
