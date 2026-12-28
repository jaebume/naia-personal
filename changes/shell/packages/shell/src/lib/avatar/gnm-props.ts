import * as THREE from "three";

const V = THREE.Vector3;
type Point = THREE.Vector3;
const { PI, sin, cos } = Math;
const TAU = 2 * PI;
const gold = 0xffcc68;
const pale = 0xffedb2;
const bronze = 0x97512e;
const pearl = 0xfff6ea;
const amethyst = 0x613981;
const jade = 0x5adbb9;
const wine = 0x53172f;
const silver = 0xe2e0f2;
const steel = 0x5f5368;
const black = 0x201629;
const ruby = 0xca1037;
const offset = (p: Point, x: number, y: number, z = 0) =>
	p.clone().add(new V(x, y, z));

export type Gesture = {
	kind: "grip" | "wave" | "reach" | "open" | "rest";
	center: Point;
	elbow: Point;
	axis: Point;
};

// The handle and both hands share the same line, even with the portrait
// transform and animated upper body above them in the scene graph.
export function gesture(model: string, right: boolean): Gesture {
	const side = right ? 1 : -1;
	const elbow = new V(side * 1.41, -2.12, 0.074);
	const grip = (center: Point, elbow: Point, axis: Point): Gesture => ({
		kind: "grip",
		center,
		elbow,
		axis: axis.normalize(),
	});
	if (model === "Moonwhite" || model === "Moonbrush3D") {
		const white = model === "Moonwhite";
		const base = new V(0, white ? -1.748 : -1.828, 1.516);
		const axis = new V(1, white ? 0.269 : 0.533, -0.049);
		const x = right ? (white ? 1.662 : 1.804) : white ? -1.249 : -1.35;
		return grip(
			base.addScaledVector(axis, x),
			right
				? new V(1.92, white ? -2.048 : -1.804, 0.303)
				: new V(-1.956, white ? -2.167 : -2.002, 0.394),
			axis,
		);
	}
	if (model === "SnowDrum3D") {
		if (right)
			return {
				kind: "wave",
				center: new V(2.481, 0.483, 0.799),
				elbow: new V(2.145, -0.829, 0.303),
				axis: new V(0.19, 1, 0.113),
			};
		return grip(
			new V(-1.984, -2.184, 1.251),
			new V(-1.744, -2.093, 0.116),
			new V(0.627, 0.746, -0.208),
		);
	}
	if (model === "RoseArc3D" || model === "ScarletReaper3D") {
		const rose = model === "RoseArc3D";
		if (!right)
			return grip(
				new V(rose ? -2.13 : -1.926, rose ? -0.681 : -0.49, 1.083),
				new V(-1.856, -1.638, 0.181),
				new V(rose ? 0.116 : 0.17, 1, -0.058),
			);
		return {
			kind: "reach",
			center: new V(2.58, rose ? -1.566 : -2.224, 1.12),
			elbow: new V(1.93, rose ? -1.938 : -1.727, 0.308),
			axis: rose ? new V(0.858, 0.32, 0.392) : new V(0.881, -0.444, 0.172),
		};
	}
	if (model === "PlumBlossom" && right)
		return grip(
			new V(1.933, -1.776, 1.28),
			new V(1.683, -2.127, 0.282),
			new V(0.14, 1, -0.073),
		);
	return {
		kind: right ? "open" : "rest",
		center: right
			? new V(2.1, -1.45, 1)
			: model === "PlumBlossom"
				? new V(-1.47, -3.71, 1.43)
				: new V(-1.63, -3.95, 0.775),
		elbow,
		axis: new V(),
	};
}

type Paint = number | ((t: number, u: number) => number);
type Radius = number | ((t: number) => number);

// All the tiny filigree, stones and lacquered parts moving together share
// one indexed mesh. Coordinates are local to the grip under the wrist.
class Inlay {
	private points: number[] = [];
	private colors: number[] = [];
	private faces: number[] = [];
	grid(
		rows: number,
		cols: number,
		paint: Paint,
		fn: (t: number, u: number) => Point,
		loop = false,
	) {
		const stride = cols + (loop ? 0 : 1);
		const base = this.points.length / 3;
		const c = new THREE.Color();
		for (let i = 0; i <= rows; i++) {
			const t = i / rows;
			for (let j = 0; j < stride; j++) {
				const u = j / cols;
				const p = fn(t, u);
				this.points.push(p.x, p.y, p.z);
				c.setHex(typeof paint === "number" ? paint : paint(t, u));
				this.colors.push(c.r, c.g, c.b);
				if (i === 0 || j === cols) continue;
				const a = base + (i - 1) * stride + j;
				const b = base + (i - 1) * stride + ((j + 1) % stride);
				this.faces.push(a, b, a + stride, b, b + stride, a + stride);
			}
		}
	}
	mesh(name: string, bright = false) {
		const geo = new THREE.BufferGeometry();
		geo.setAttribute(
			"position",
			new THREE.Float32BufferAttribute(this.points, 3),
		);
		geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
		geo.setIndex(this.faces);
		geo.computeVertexNormals();
		const mat = bright
			? new THREE.MeshBasicMaterial({
					vertexColors: true,
					side: THREE.DoubleSide,
				})
			: new THREE.MeshStandardMaterial({
					vertexColors: true,
					side: THREE.DoubleSide,
					roughness: 0.42,
					metalness: 0.126,
				});
		const mesh = new THREE.Mesh(geo, mat);
		mesh.name = name;
		return mesh;
	}
	bead(p: Point, r: number, c: Paint, h = r, d = r, sides = 10) {
		this.grid(
			6,
			sides,
			c,
			(v, u) =>
				offset(
					p,
					r * cos(TAU * u) * sin(PI * v),
					h * cos(PI * v),
					d * sin(TAU * u) * sin(PI * v),
				),
			true,
		);
	}
	sweep(
		line: (t: number) => Point,
		r: Radius,
		c: Paint,
		steps = 20,
		sides = 7,
	) {
		const tangent = new V();
		let right = new V();
		let up = new V();
		let center = new V();
		this.grid(
			steps,
			sides,
			c,
			(t, u) => {
				if (u === 0) {
					center = line(t);
					const delta = line(Math.min(1, t + 0.001))
						.sub(line(Math.max(0, t - 0.001)))
						.normalize();
					if (t === 0) {
						const seed =
							Math.abs(delta.z) < 0.91 ? new V(0, 0, 1) : new V(0, 1, 0);
						right = seed.cross(delta).normalize();
					} else
						right.applyQuaternion(
							new THREE.Quaternion().setFromUnitVectors(tangent, delta),
						);
					tangent.copy(delta);
					up = tangent.clone().cross(right);
				}
				const width = typeof r === "number" ? r : r(t);
				return center
					.clone()
					.addScaledVector(right, cos(TAU * u) * width)
					.addScaledVector(up, sin(TAU * u) * width);
			},
			true,
		);
	}
	rod(a: Point, b: Point, r: number, c: Paint, end = r, sides = 9) {
		this.sweep(
			(t) => a.clone().lerp(b, t),
			(t) => r + (end - r) * t,
			c,
			1,
			sides,
		);
	}
	arc(
		p: Point,
		r: number,
		start: number,
		span: number,
		width: number,
		c: number,
	) {
		this.sweep(
			(t) => offset(p, r * cos(start + t * span), r * sin(start + t * span)),
			width,
			c,
			30,
		);
	}
	star(p: Point, r: number, c: number, n = 4, angle = 0) {
		this.grid(
			2,
			n * 2,
			(v) => (v === 0 ? pearl : c),
			(v, u) => {
				const a = u * TAU + angle;
				const radius =
					(Math.round(2 * n * u) % 2 ? 0.279 : 1) * r * sin(PI * v);
				return offset(
					p,
					radius * sin(a),
					radius * cos(a),
					r * 0.195 * cos(PI * v),
				);
			},
			true,
		);
	}
	flower(p: Point, r: number, base: number, tip: number, n = 5, phase = 0) {
		for (let i = 0; i < n; i++) {
			const a = phase + (TAU * i) / n;
			this.grid(
				6,
				7,
				(t) => (t > 0.52 ? tip : base),
				(t, u) => {
					const l = t * r;
					const w = r * 0.446 * sin(PI * t) ** 0.72;
					const x = cos(TAU * u) * w;
					return offset(
						p,
						l * sin(a) + x * cos(a),
						l * cos(a) - x * sin(a),
						w * sin(TAU * u) * 0.51 + 0.17 * r * t * t,
					);
				},
				true,
			);
		}
		this.bead(offset(p, 0, 0, 0.16 * r), r * 0.243, pale);
	}
	fringe(p: Point, r: number, shade: number) {
		this.rod(p, offset(p, 0, -0.179, 0), 0.014, gold);
		this.bead(offset(p, 0, -0.184), 0.072, pale);
		this.bead(offset(p, 0, -0.265), 0.055, shade);
		this.grid(
			7,
			20,
			(t) => (t < 0.19 ? gold : t > 0.93 ? pale : shade),
			(t, u) => {
				const w = (0.057 + 0.092 * t * t) * (1 + 0.15 * cos(10 * TAU * u));
				return offset(
					p,
					w * cos(TAU * u) - 0.118 * t * t,
					-0.295 - r * t,
					w * sin(TAU * u),
				);
			},
			true,
		);
	}
}

function crescent(batch: Inlay, c: Point, r: number, tint: number) {
	batch.grid(
		27,
		9,
		(t, u) => (u < 0.4 && t > 0.17 ? pale : tint),
		(t, u) => {
			const a = (0.32 + 1.36 * t) * PI;
			const w = r * 0.32 * sin(PI * t);
			const d = r - w * (1 + cos(TAU * u));
			return offset(c, d * cos(a), d * sin(a), w * sin(TAU * u) * 0.49);
		},
		true,
	);
}

function brush(body: Inlay, lights: Inlay, grip: Gesture, white: boolean) {
	const axis = grip.axis;
	const cross = new V(-axis.y, axis.x, 0).normalize();
	const at = (d: number, h = 0, z = 0) =>
		axis
			.clone()
			.multiplyScalar(d)
			.addScaledVector(cross, h)
			.add(new V(0, 0, z));
	const low = ((white ? -2.827 : -2.61) - grip.center.x) / axis.x;
	const high = ((white ? 2.436 : 2.686) - grip.center.x) / axis.x;
	const ink = white ? 0x174a50 : 0x301733;
	const stone = white ? jade : 0xb890db;
	body.rod(at(low), at(high), 0.084, ink, 0.097, 14);
	const collar = (d: number, w: number, r: number, tint: number) => {
		body.rod(at(d - w * 0.5), at(d + w * 0.5), r, tint, r, 16);
		body.rod(
			at(d - w * 0.5 - 0.016),
			at(d - w * 0.5),
			r - 0.022,
			bronze,
			r,
			16,
		);
		body.rod(at(d + w * 0.5), at(d + w * 0.5 + 0.016), r, pale, r - 0.022, 16);
	};
	collar(low + 0.31, 0.536, 0.111, bronze);
	collar(high - 0.268, 0.486, 0.151, bronze);
	for (const [d, r] of [
		[low + 0.036, 0.143],
		[low + 0.465, 0.14],
		[low + 0.57, 0.11],
		[high - 0.536, 0.162],
		[high - 0.438, 0.163],
		[high - 0.13, 0.188],
		[high - 0.041, 0.19],
	])
		collar(d, 0.046, r, gold);
	for (let i = 0; i < 11; i++) {
		const d = low + 0.696 + i * 0.44;
		if (d > high - 0.61 || Math.abs(d) < 0.276) continue;
		body.star(at(d, 0, 0.099), 0.061, i % 2 === 0 ? gold : stone, 4, 0.567);
	}
	for (const k of [-1, 1]) {
		body.sweep(
			(t) =>
				at(
					low + 0.614 + t * (high - low - 1.187),
					0.071 * k * sin(t * PI * 11),
					0.083,
				),
			0.009,
			gold,
			73,
			4,
		);
		body.sweep(
			(t) => at(high - 0.437 + t * 0.304, k * 0.108 * sin(t * PI), 0.146),
			0.019,
			gold,
			15,
			5,
		);
	}
	body.bead(at(high - 0.29, 0, 0.147), 0.074, stone);
	// Curved tufts, concentric at the ferrule and tapering to one point.
	const tip = (t: number) =>
		at(high + 1.097 * t, 0.098 * sin(PI * t) - 0.189 * t ** 4);
	const width = (t: number) => 0.156 * (1 - t) + 0.181 * sin(PI * t) ** 0.913;
	body.sweep(
		tip,
		width,
		(t, u) =>
			t < 0.33
				? u < 0.51
					? pearl
					: 0xf7cfca
				: t < 0.72
					? white
						? 0xa4e4d9
						: 0xd9b2ed
					: t < 0.895
						? white
							? 0x41878d
							: 0x9559ad
						: ink,
		21,
		22,
	);
	for (let i = -3; i <= 3; i++) {
		body.sweep(
			(t) => {
				const f = i * 0.301 + 0.06 * sin(t * PI);
				return tip(t)
					.addScaledVector(cross, f * width(t))
					.add(new V(0, 0, Math.sqrt(1 - f * f) * width(t)));
			},
			(t) => 0.014 * (1 - t * t),
			i % 3 === 0 ? pale : pearl,
			13,
			4,
		);
	}
	const knot = at(low);
	body.bead(knot, 0.144, gold);
	const pendant = offset(knot, -0.088, -0.435, 0.016);
	body.rod(knot, pendant, 0.021, gold);
	body.arc(pendant, 0.19, 0, TAU, 0.064, jade);
	body.star(offset(pendant, 0, 0, 0.06), 0.14, pale);
	body.fringe(offset(pendant, 0, -0.185), 0.454, white ? 0x398a81 : amethyst);
	if (white) {
		const moon = at(high - 0.231, 0.219, 0.24);
		crescent(body, moon, 0.376, gold);
		body.star(offset(moon, 0.084, 0), 0.132, pale);
	}
	const path = new THREE.CatmullRomCurve3([
		tip(1),
		offset(tip(1), -0.116, 0.392, -0.074),
		offset(tip(1), -0.704, 0.571, -0.246),
		offset(tip(1), -1.448, 0.392, -0.527),
		offset(tip(1), -1.663, 0.697, -0.682),
	]);
	for (let j = 0; j < 2; j++)
		lights.sweep(
			(t) => offset(path.getPoint(t), 0, 0.058 * j * sin(t * 9)),
			(t) => (0.038 - 0.022 * j) * sin(PI * t) ** 0.75,
			j === 0 ? stone : gold,
			32,
			5,
		);
	for (let i = 0; i < 12; i++) {
		const p = path.getPoint((i + 1) / 13);
		lights.star(
			offset(p, 0.051 * sin(4 * i), 0.139 * sin(2 * i), 0.129),
			i % 3 === 0 ? 0.084 : 0.042,
			i % 2 ? gold : stone,
		);
	}
}

function fan(body: Inlay, lights: Inlay, grip: Gesture) {
	const axis = grip.axis;
	const tangent = new V(axis.y, -axis.x, 0).normalize();
	const pivot = axis.clone().multiplyScalar(0.201);
	const folds = 12;
	const point = (u: number, r: number, z = 0) => {
		const angle = (u - 0.5) * 2.367;
		const pleat = 0.066 * cos(u * TAU * folds) * r;
		return pivot
			.clone()
			.addScaledVector(axis, r * cos(angle))
			.addScaledVector(tangent, r * sin(angle))
			.add(new V(0, 0, pleat + z + 0.068 * r * (u - 0.5)));
	};
	body.rod(axis.clone().multiplyScalar(-0.319), pivot, 0.07, wine);
	body.fringe(axis.clone().multiplyScalar(-0.314), 0.414, 0xcd4875);
	body.grid(
		12,
		folds * 2,
		(t) =>
			t < 0.16
				? wine
				: t < 0.3
					? 0xbe426b
					: t < 0.56
						? 0xf294aa
						: t < 0.858
							? 0xffded9
							: 0x96214f,
		(t, u) => point(u, 0.368 + t * 1.066),
	);
	for (let i = 0; i <= folds; i++) {
		const u = i / folds;
		const outer = i === 0 || i === folds;
		body.rod(
			pivot,
			point(u, 1.445, 0.016),
			outer ? 0.038 : 0.017,
			outer ? wine : gold,
			outer ? 0.038 : 0.009,
		);
		body.bead(point(u, 1.445, 0.022), 0.034, gold);
	}
	for (const r of [0.36, 0.461, 1.275, 1.429])
		body.sweep(
			(t) => point(t, r, 0.016),
			r === 1.429 ? 0.025 : 0.014,
			gold,
			folds * 2,
			5,
		);
	body.bead(offset(pivot, 0, 0, 0.073), 0.088, gold);
	body.bead(offset(pivot, 0, 0, 0.138), 0.053, 0xed6795);
	const vine = (t: number) =>
		point(0.06 + 0.83 * t, 0.711 + 0.287 * t + 0.104 * sin(7 * t), 0.129);
	body.sweep(vine, (t) => 0.032 - 0.023 * t, wine, 32, 6);
	for (let j = 0; j < 7; j++) {
		const t = 0.062 + j * 0.141;
		const p = vine(t);
		const b = offset(p, 0.056, 0.135 * (j % 2 ? 1 : -1), 0.049);
		body.rod(p, b, 0.017, wine, 0.008);
		body.flower(
			b,
			j % 3 ? 0.116 : 0.156,
			0x921334,
			j % 2 ? 0xf45580 : 0xd52d57,
			5,
			j,
		);
		lights.star(point((j + 0.6) / 7, 1.352, 0.076), 0.051, pale);
	}
}

function tarot(body: Inlay, lights: Inlay) {
	for (let k = -1; k <= 1; k++) {
		const a = -0.28 * k;
		const center = new V(k * 0.65, 1.107 - 0.169 * k * k, 0.048 + 0.09 * k * k);
		const p = (x: number, y: number, z = 0) =>
			offset(
				center,
				x * cos(a) - y * sin(a),
				x * sin(a) + y * cos(a),
				z + 0.113 * k * x,
			);
		const face = 0.048;
		const w = 0.278;
		const h = 0.427;
		const edge = [
			[-w, -h],
			[w, -h],
			[w, h],
			[-w, h],
			[-w, -h],
		];
		for (const sign of [-1, 1])
			body.grid(
				3,
				2,
				(v) => (v < 0.5 ? 0x7a3e89 : 0x2e1d53),
				(v, u) => p((u * 2 - 1) * w, (v * 2 - 1) * h, sign * face),
			);
		for (let j = 0; j < 4; j++) {
			const [x, y] = edge[j];
			const [ex, ey] = edge[j + 1];
			body.grid(1, 1, bronze, (v, u) =>
				p(x + (ex - x) * u, y + (ey - y) * u, (2 * v - 1) * face),
			);
			for (const scale of [1, 0.887])
				body.rod(
					p(x * scale, y * scale, face),
					p(ex * scale, ey * scale, face),
					scale === 1 ? 0.021 : 0.008,
					gold,
				);
			body.star(p(x * 0.682, y * 0.781, 0.061), 0.049, pale, 4, a);
		}
		const c = p(0, 0, 0.066);
		if (k === 0) {
			crescent(body, c, 0.206, gold);
			lights.star(p(0.086, 0.02, 0.075), 0.085, pale);
		} else if (k === 1) {
			body.star(c, 0.22, gold, 12, a);
			body.bead(p(0, 0, 0.097), 0.109, 0xff993f, 0.109, 0.038);
			lights.star(p(0, 0, 0.146), 0.058, pale, 8);
		} else {
			body.arc(c, 0.142, 0, TAU, 0.009, pale);
			body.star(c, 0.237, gold, 8, 0.206);
			body.bead(p(0, 0, 0.103), 0.043, 0xffefb9);
		}
		for (const sign of [-1, 1])
			body.star(p(0, 0.299 * sign, 0.074), 0.046, pale, 4, a);
	}
	for (let i = 0; i < 17; i++) {
		const a = (TAU * i) / 17;
		const p = new V(1.055 * cos(a), 1.026 + 0.632 * sin(a), -0.14);
		lights.star(p, i % 3 ? 0.039 : 0.091, i % 2 ? gold : 0xc38df9, 4, 0.124);
	}
}

function astrolabe(body: Inlay, lights: Inlay) {
	const hub = new V(0, 1.045, 0.018);
	const orbit = (t: number, r: number, tilt: number, roll: number) => {
		const x = r * cos(TAU * t);
		const y = r * cos(tilt) * sin(TAU * t);
		return offset(
			hub,
			x * cos(roll) - y * sin(roll),
			y * cos(roll) + x * sin(roll),
			r * sin(TAU * t) * sin(tilt),
		);
	};
	for (const [r, tilt, roll] of [
		[0.623, 0.24, 0],
		[0.672, 1.163, 0.63],
		[0.697, 1.326, -1.146],
		[0.463, 0.56, -0.7],
	]) {
		const ring = (t: number) => orbit(t, r, tilt, roll);
		body.sweep(ring, 0.021, gold, 48, 6);
		body.bead(ring(roll + 0.82), 0.054, pale);
	}
	for (let j = 0; j < 24; j++) {
		body.rod(
			orbit(j / 24, 0.63, 0.24, 0),
			orbit(j / 24, j % 3 === 0 ? 0.722 : 0.676, 0.24, 0),
			0.009,
			gold,
		);
	}
	body.bead(
		hub,
		0.201,
		(t) => (t < 0.33 ? 0x84e1ff : t < 0.57 ? 0x3662b3 : 0x272575),
		0.216,
		0.195,
		16,
	);
	body.star(offset(hub, 0, 0, 0.246), 0.383, 0x8de8fe);
	lights.star(offset(hub, 0, 0, 0.327), 0.19, pearl, 4, PI / 4);
	for (const s of [-1, 1]) {
		body.star(offset(hub, 0.784 * s, 0), 0.144, 0x6899e6, 4, 0.16);
		lights.star(offset(hub, 0, 0.768 * s, 0.049), 0.135, gold);
	}
	const tail = (t: number) =>
		offset(
			hub,
			0.769 + 0.385 * sin(PI * t) - 1.289 * t * t,
			0.122 + t * 1.211,
			0.031 - 0.261 * t,
		);
	for (const s of [0, 1, 2])
		lights.sweep(
			(t) => offset(tail(t), s * 0.071 * (1 - t), 0),
			(t) => 0.016 * (1 + t),
			s === 1 ? gold : 0x76ade6,
			26,
			5,
		);
	lights.star(tail(1), 0.192, gold, 5);
	for (let j = 0; j < 9; j++)
		lights.star(
			offset(tail(j / 9), 0.067 + 0.203 * sin(3.6 * j), 0),
			j % 2 ? 0.057 : 0.09,
			j % 3 ? gold : 0x588dff,
		);
}

function drum(body: Inlay, stick: Inlay) {
	const axis = gesture("SnowDrum3D", false).axis;
	const point = (d: number) => axis.clone().multiplyScalar(d);
	stick.rod(point(-0.925), point(0.441), 0.032, 0xf7bd7f, 0.041);
	stick.rod(point(0.384), point(0.462), 0.054, gold);
	stick.bead(point(-0.932), 0.093, 0xed3954);
	stick.rod(point(-0.86), point(-0.764), 0.042, 0x283e8e);
	const c = new V(-0.496, -1.42, -0.21);
	const pole = new V(0.197, 0.87, 0.438).normalize();
	const u = new V(-pole.y, pole.x, 0).normalize();
	const v = pole.clone().cross(u);
	const pt = (h: number, r: number, a: number) =>
		c
			.clone()
			.addScaledVector(pole, h)
			.addScaledVector(u, r * cos(a))
			.addScaledVector(v, r * sin(a));
	const r = 0.702;
	body.grid(
		10,
		32,
		(t) => (t < 0.26 || t > 0.74 ? 0xb12438 : 0x253988),
		(t, a) => pt((t - 0.5) * 0.87, r - 0.065 + 0.063 * sin(PI * t), a * TAU),
		true,
	);
	for (const s of [-1, 1]) {
		body.grid(1, 32, 0xffe2b7, (t, a) => pt(s * 0.444, r * t, TAU * a), true);
		for (const h of [0.447, 0.395, 0.275])
			body.sweep(
				(t) => pt(h * s, r, TAU * t),
				h === 0.395 ? 0.052 : 0.023,
				h === 0.395 ? 0x962335 : gold,
				32,
				7,
			);
		body.sweep((t) => pt(0.449 * s, r - 0.107, TAU * t), 0.014, bronze, 32, 5);
		for (let j = 0; j < 12; j++) {
			const a = ((j + 0.25) * TAU) / 12;
			body.bead(pt(s * 0.356, r + 0.014, a), 0.042, gold);
			body.rod(
				pt(s * 0.342, r + 0.038, a),
				pt(-s * 0.342, r + 0.038, a + PI / 12),
				0.019,
				pearl,
			);
		}
	}
	for (const s of [-1, 1]) {
		const knot = pt(0.327, r, s === 1 ? 0 : PI);
		const line = new THREE.QuadraticBezierCurve3(
			new V(0, -0.095, -0.101),
			offset(knot, s * 0.074, 0.51, -0.088),
			knot,
		);
		body.sweep((t) => line.getPoint(t), 0.022, 0x82423f, 13, 6);
		body.fringe(offset(knot, 0, -0.561), 0.365, s < 0 ? 0xac2347 : 0x3852ac);
	}
	body.flower(offset(c, 0, -0.215, 0.685), 0.182, 0x881938, 0xef4452, 5);
}

function scythe(body: Inlay, lights: Inlay, g: Gesture, rose: boolean) {
	const at = (y: number) =>
		g.axis.clone().multiplyScalar((y - g.center.y) / g.axis.y);
	const h = rose ? 0.592 : -5.34;
	const base = at(h);
	const pole = (a: number, b: number, r: number, tint: number, end = r) =>
		body.rod(at(a), at(b), r, tint, end, 12);
	const tipColor = rose ? 0xdc1a42 : silver;
	pole(1.167, rose ? -6.612 : -6.12, 0.071, black, 0.093);
	pole(1.078, 1.41, 0.108, tipColor, 0);
	pole(0.978, 1.087, 0.126, steel, 0.101);
	pole(rose ? -6.47 : -5.911, rose ? -6.93 : -6.36, 0.133, tipColor, 0);
	for (const y of [
		0.907, 0.632, 0.508, -0.122, -1.016, -1.112, -2.93, -3.07, -4.675, -4.818,
		-5.831, -5.911,
	]) {
		pole(y - 0.061, y + 0.061, 0.098, steel);
		pole(y - 0.018, y + 0.018, 0.116, rose ? gold : silver);
	}
	for (const s of [-1, 1])
		body.sweep(
			(t) =>
				offset(
					at(-1.2 - 3.496 * t),
					0.079 * sin(9 * PI * t + s * 1.47),
					0,
					0.061 * cos(9 * PI * t + s * 1.47),
				),
			0.018,
			ruby,
			62,
			4,
		);
	const world = (x: number, y: number, z: number) =>
		new V(x, y, z).sub(g.center);
	const outer = new THREE.CatmullRomCurve3(
		rose
			? [
					base,
					world(-2.813, 0.79, 1.025),
					world(-3.503, 0.071, 1.11),
					world(-3.731, -1.29, 1.182),
					world(-3.208, -2.796, 1.34),
				]
			: [
					base,
					world(-2.673, -6.55, 1.427),
					world(-1.996, -7.571, 1.526),
					world(-0.767, -8.284, 1.53),
					world(1.247, -8.412, 1.61),
				],
	);
	const inner = new THREE.CatmullRomCurve3(
		rose
			? [
					offset(base, 0.09, -0.096),
					world(-2.511, 0.095, 1.069),
					world(-2.973, -0.496, 1.158),
					world(-3.343, -1.606, 1.247),
					world(-3.208, -2.796, 1.34),
				]
			: [
					offset(base, 0.021, 0.044),
					world(-2.012, -5.977, 1.423),
					world(-1.387, -7.119, 1.54),
					world(-0.371, -7.925, 1.509),
					world(1.247, -8.412, 1.61),
				],
	);
	// A double bevel and a raised fuller follow two different blade curves.
	const blade = (t: number, v: number, relief: number) => {
		const p = outer.getPoint(t).lerp(inner.getPoint(t), v);
		p.z += relief * sin(PI * t) ** 0.49;
		return p;
	};
	const cut = [0, 0.061, 0.202, 0.263, 0.387, 0.607, 0.784, 0.838, 1];
	const relief = [0, 0.059, 0.091, 0.081, 0.103, 0.095, 0.06, 0.094, 0];
	const pigments = rose
		? [ruby, 0xfe4162, wine, ruby, black, 0x21142d, steel, 0xe7354b, 0xff8b90]
		: [silver, steel, 0xfa3155, 0x8c1539, ruby, 0x410f2b, steel, silver, pearl];
	for (const s of [-1, 1])
		body.grid(
			36,
			8,
			(_, u) => pigments[Math.round(u * 8)],
			(t, u) => blade(t, cut[Math.round(u * 8)], s * relief[Math.round(u * 8)]),
		);
	body.sweep(
		(t) => blade(t, 0.794, 0.081),
		(t) => 0.018 * (1 - t),
		rose ? ruby : pearl,
		36,
		6,
	);
	const crown = offset(base, 0, 0, 0.118);
	for (const [x, y] of rose
		? [
				[0.68, 0.56],
				[0.416, -0.366],
				[-0.625, 0.427],
				[-0.636, -0.844],
			]
		: [
				[-0.905, 1.291],
				[-0.765, 0.404],
				[0.788, 0.655],
				[0.703, -0.446],
			]) {
		const spike = new THREE.QuadraticBezierCurve3(
			crown,
			offset(crown, x * 0.779, y * 0.229, 0.043),
			offset(crown, x, y, 0),
		);
		body.sweep(
			(t) => spike.getPoint(t),
			(t) => 0.203 * (1 - t) ** 0.85,
			(_, u) => (u > 0.71 ? tipColor : u > 0.49 ? ruby : steel),
			12,
			7,
		);
	}
	body.arc(crown, 0.263, 0, TAU, 0.057, rose ? gold : silver);
	body.bead(crown, 0.249, black, 0.28, 0.112);
	if (rose) {
		body.flower(offset(crown, 0, 0, 0.141), 0.297, 0x700827, 0xec1231, 7);
		body.flower(offset(crown, 0, 0, 0.201), 0.16, 0xd30828, 0xa61126, 5);
		for (const t of [0.175, 0.267, 0.356])
			body.flower(blade(t, 0.496, 0.206), 0.14, ruby, 0xf4304c, 6, t * 9);
		for (const k of [-1, 1]) {
			const curl = new THREE.CatmullRomCurve3([
				base,
				offset(base, 0.461 * k, -0.36, -0.185),
				offset(base, 0.53 * k, -1.33, -0.286),
				offset(base, 0.298 * k, -1.86, -0.33),
				offset(base, -0.431 * k, -2.437, -0.129),
				offset(base, -0.189 * k, -3.209, -0.48),
			]);
			body.sweep(
				(t) => curl.getPoint(t),
				(t) => (0.067 + 0.051 * sin(t * 9)) * sin(PI * t),
				(_, u) => (u > 0.77 ? 0xb02b4d : k === 1 ? black : wine),
				31,
				7,
			);
		}
	} else {
		body.star(offset(crown, 0, 0, 0.169), 0.371, silver, 4, 0.159);
		body.bead(offset(crown, 0, 0, 0.211), 0.108, ruby, 0.187, 0.092, 7);
		for (const t of [0.179, 0.282, 0.399])
			body.star(blade(t, 0.481, 0.144), 0.095, silver, 4, t * 1.4);
	}
	lights.star(offset(crown, 0.013, 0.076, 0.315), 0.061, pearl, 4, 0.243);
	for (let i = 0; i < 7; i++) {
		const p = blade((i + 1) / 8, -0.172, 0.143);
		lights.star(p, 0.041 + 0.037 * sin(i * 2), i % 2 ? ruby : tipColor, 4, i);
	}
}

export function attachProps(
	model: string,
	hand: THREE.Object3D,
	other: THREE.Object3D,
) {
	const body = new Inlay();
	const lights = new Inlay();
	const g = gesture(model, true);
	let parent = hand;
	let floating = false;
	let drumstick = false;
	let label: string;
	switch (model) {
		case "Moonwhite":
		case "Moonbrush3D":
			brush(body, lights, g, model === "Moonwhite");
			label = model === "Moonwhite" ? "Jade moon brush" : "Calligraphy brush";
			break;
		case "PlumBlossom":
			fan(body, lights, g);
			label = "Blossom fan";
			break;
		case "Starfall":
			astrolabe(body, lights);
			floating = true;
			label = "Celestial sphere";
			break;
		case "LunarCards3D":
			tarot(body, lights);
			floating = true;
			label = "Sun, moon and star cards";
			break;
		case "RoseArc3D":
		case "ScarletReaper3D":
			scythe(body, lights, gesture(model, false), model === "RoseArc3D");
			parent = other;
			label = "Crescent scythe";
			break;
		case "SnowDrum3D":
			drum(body, lights);
			parent = other;
			drumstick = true;
			label = "Festival drum";
			break;
		default:
			return () => {};
	}
	const prop = body.mesh(label);
	const glint = lights.mesh(drumstick ? "Drumstick" : "Inlay", !drumstick);
	parent.add(prop);
	if (drumstick) parent.add(glint);
	else prop.add(glint);
	return (t: number, talk: number) => {
		if (floating) {
			prop.position.y = 0.064 * sin(1.71 * t) + 0.092 * talk;
			prop.rotation.y = 0.211 * sin(0.837 * t);
			prop.rotation.z = 0.037 * sin(1.19 * t);
		}
		if (drumstick)
			glint.rotation.z = 0.082 * sin(2.1 * t) + talk * 0.185 * sin(8.6 * t);
	};
}
