import * as THREE from "three";

type Style = {
	tights: number;
	upper: number;
	inset: number;
	trim: number;
	stone: number;
	cuff: number;
	heel: number;
	motif:
		| "jade"
		| "plum"
		| "star"
		| "brush"
		| "tarot"
		| "armor"
		| "rose"
		| "snow";
};

// Cuff and heel heights are measured from the ground, in the head's model space.
const styles: Record<string, Style> = {
	Moonwhite: {
		tights: 0xbcb1da,
		upper: 0x543a73,
		inset: 0x8272ae,
		trim: 0xffdf9b,
		stone: 0x62d8b9,
		cuff: 1.56,
		heel: 0.15,
		motif: "jade",
	},
	PlumBlossom: {
		tights: 0xf7d9df,
		upper: 0x883a60,
		inset: 0xd46789,
		trim: 0xffda9f,
		stone: 0xffb6ca,
		cuff: 1.28,
		heel: 0.14,
		motif: "plum",
	},
	Starfall: {
		tights: 0x595882,
		upper: 0x242750,
		inset: 0x4d569b,
		trim: 0xffdf95,
		stone: 0xa7e8ff,
		cuff: 2.16,
		heel: 0.19,
		motif: "star",
	},
	Moonbrush3D: {
		tights: 0xcac3e0,
		upper: 0x572746,
		inset: 0x934875,
		trim: 0xffd897,
		stone: 0xa1dcb6,
		cuff: 1.89,
		heel: 0.17,
		motif: "brush",
	},
	LunarCards3D: {
		tights: 0x785b99,
		upper: 0x311d52,
		inset: 0x714088,
		trim: 0xffcb6e,
		stone: 0xc677ff,
		cuff: 0.99,
		heel: 0.24,
		motif: "tarot",
	},
	ScarletReaper3D: {
		tights: 0x3e2c3d,
		upper: 0x292434,
		inset: 0x8c283e,
		trim: 0xeadde1,
		stone: 0xfd3043,
		cuff: 3.08,
		heel: 0.21,
		motif: "armor",
	},
	RoseArc3D: {
		tights: 0x513846,
		upper: 0x211923,
		inset: 0x652135,
		trim: 0xd7b5ba,
		stone: 0xf81e43,
		cuff: 1.43,
		heel: 0.26,
		motif: "rose",
	},
	SnowDrum3D: {
		tights: 0xfffbf7,
		upper: 0x253572,
		inset: 0x4f78d8,
		trim: 0xffd891,
		stone: 0xa4f4ff,
		cuff: 0.8,
		heel: 0.067,
		motif: "snow",
	},
};

const sections = 32;
const turn = Math.PI * 2;
const { sin, cos } = Math;
const { lerp, smoothstep } = THREE.MathUtils;
const ground = -9.3;

// Station data from ankle to hip. A bent leading knee offsets the lifted hip
// on the supporting side. Each station stores radii, then both center lines.
// height, width, depth, forward X, forward Z, supporting X, supporting Z
const leg = [
	[0.8, 0.198, 0.239, 0.47, 0.205, 0.45, -0.215],
	[0.89, 0.205, 0.23, 0.465, 0.207, 0.45, -0.217],
	[1.03, 0.189, 0.21, 0.456, 0.212, 0.446, -0.217],
	[1.24, 0.194, 0.222, 0.44, 0.218, 0.437, -0.216],
	[1.53, 0.226, 0.266, 0.428, 0.22, 0.429, -0.211],
	[1.84, 0.278, 0.308, 0.419, 0.226, 0.426, -0.194],
	[2.1, 0.311, 0.34, 0.406, 0.23, 0.423, -0.18],
	[2.32, 0.321, 0.342, 0.388, 0.241, 0.42, -0.158],
	[2.52, 0.307, 0.324, 0.371, 0.26, 0.418, -0.125],
	[2.79, 0.274, 0.29, 0.352, 0.285, 0.415, -0.07],
	[2.94, 0.28, 0.302, 0.345, 0.302, 0.412, -0.027],
	[3.11, 0.294, 0.323, 0.34, 0.31, 0.409, -0.005],
	[3.25, 0.296, 0.323, 0.341, 0.29, 0.407, -0.009],
	[3.43, 0.32, 0.35, 0.351, 0.255, 0.407, -0.018],
	[3.77, 0.356, 0.388, 0.374, 0.208, 0.412, -0.042],
	[4.23, 0.405, 0.43, 0.393, 0.138, 0.415, -0.062],
	[4.8, 0.432, 0.465, 0.41, 0.07, 0.421, -0.075],
	[5.32, 0.445, 0.482, 0.42, 0.016, 0.424, -0.08],
	[5.78, 0.43, 0.472, 0.42, -0.014, 0.42, -0.065],
	[6.1, 0.365, 0.411, 0.39, -0.04, 0.393, -0.043],
];

type Point = THREE.Vector3;
type Vertex = (position: Point, color: number, light: number) => void;

// All fabric, embroidery, metal, and jewels share one indexed draw call.
export function makeLegs(model: string): THREE.Group {
	const style = styles[model] ?? styles.Moonwhite;
	const positions: number[] = [];
	const colors: number[] = [];
	const indices: number[] = [];
	const rgb = new THREE.Color();
	const vertex: Vertex = (p, color, light) => {
		positions.push(p.x, p.y, p.z);
		rgb.setHex(color).multiplyScalar(light);
		colors.push(rgb.r, rgb.g, rgb.b);
	};

	// Closed rings share the first and last edge. Open strips form the
	// decorative overlays conforming to the shaft or to the shoe last.
	function grid(
		rows: number,
		columns: number,
		sample: (row: number, t: number) => void,
		closed = true,
	) {
		const base = positions.length / 3;
		for (let row = 0; row < rows; row++) {
			for (let col = 0; col < columns; col++) {
				sample(row, col / (closed ? columns : columns - 1));
				if (row === 0 || (!closed && col === columns - 1)) continue;
				const a = base + (row - 1) * columns + col;
				const b = col + 1 === columns ? a - col : a + 1;
				indices.push(a, b, a + columns, a + columns, b, b + columns);
			}
		}
	}

	const { motif, upper, inset, trim, stone, cuff, heel, tights } = style;
	const snow = motif === "snow";
	const armor = motif === "armor";
	const pump = snow || motif === "tarot";
	const pointed = armor || motif === "rose";
	const sole = snow ? 0x212343 : 0x211825;

	// Pair the outline's opposite edges so the underside follows the arch.
	function closeBottom(start: number, count: number) {
		for (let i = 0; i < count / 2; i++) {
			const left = start + i;
			const right = start + count - i;
			if (i > 0) indices.push(left, left + 1, right);
			if (i + 1 < count / 2)
				indices.push(left + 1, right - 1, i ? right : start);
		}
	}

	function buildSide(side: number) {
		const axis = side > 0 ? 3 : 5;
		const turnOut = side > 0 ? 0.085 : 0.31;
		function place(x: number, height: number, z: number, station = leg[0]) {
			const yaw = turnOut * (1 - smoothstep(height, 0.85, 3.7));
			return new THREE.Vector3(
				side * (station[axis] + x * cos(yaw) + z * sin(yaw)),
				ground + height,
				station[axis + 1] + z * cos(yaw) - x * sin(yaw),
			);
		}

		function shaft(a: number, h: number, extra = 0) {
			let i = 1;
			while (i < leg.length - 1 && h > leg[i][0]) i++;
			const lo = leg[i - 1];
			const hi = leg[i];
			const t = (h - lo[0]) / (hi[0] - lo[0]);
			const section = lo.map((n, j) => lerp(n, hi[j], t));
			return place(
				(section[1] + extra) * sin(a),
				h,
				(section[2] + extra) * cos(a),
				section,
			);
		}

		// A wide, cool reflected edge and a narrower silk highlight.
		function sheen(a: number) {
			const key = Math.max(0, cos(a + side * 0.5));
			return (
				0.38 + 0.45 * key + 0.28 * key ** 14 + 0.33 * Math.abs(sin(a)) ** 14
			);
		}
		function metal(a: number) {
			return 0.82 + 0.29 * cos(5 * a) + 0.22 * cos(3 * a + side * 0.7);
		}

		grid(leg.length, sections, (i, t) => {
			const h = leg[i][0];
			const a = t * turn;
			const cuffShadow = pump
				? 1
				: 0.66 + 0.34 * smoothstep(h, cuff, cuff + 0.18);
			const knee = 0.08 * cos(a) * Math.exp(-40 * (h - 3.1) ** 2);
			const shade = (1 - 0.58 * smoothstep(h, 3.1, 5.4)) * cuffShadow;
			vertex(shaft(a, h), tights, (0.34 + 0.66 * sheen(a) + knee) * shade);
		});

		// The forefoot and heel have separate contact patches. Vary the arch
		// as a function of distance along the foot to leave the instep clear.
		const scale = snow ? 0.89 : 1;
		const toe = pointed ? 1.09 : 1;
		function arch(z: number) {
			return (
				heel * (1 - smoothstep(z, 0.06, 0.56)) +
				(snow ? 0.043 : 0.084) * smoothstep(z / toe, 0.78, 1)
			);
		}
		const heelShape = [
			[0, 0.93],
			[0.027, 1],
			[0.044, 0.9],
			[0.055 + heel * 0.5, 0.88],
			[heel + 0.04, 1.08],
		];
		closeBottom(positions.length / 3, 20);
		grid(heelShape.length, 20, (i, t) => {
			const [height, flare] = heelShape[i];
			const k = (pointed ? 0.118 : 0.169) * flare;
			const a = turn * t;
			vertex(
				place(k * sin(a), height, scale * (k * cos(a) - 0.067)),
				i === 2 ? trim : sole,
				sheen(a),
			);
		});

		// Successive contours of the welt, toe box, instep and ankle.
		// Each row holds front, back, half-width, toe height and heel height.
		const last = [
			[toe * 0.99, -0.249, 0.272, 0, 0],
			[toe, -0.259, 0.285, 0.046, 0.046],
			[toe, -0.259, 0.284, 0.076, 0.076],
			[toe * 0.995, -0.256, 0.28, 0.102, 0.102],
			[toe * 0.98, -0.25, 0.269, 0.115, 0.115],
			[toe * 0.984, -0.257, 0.275, 0.234, 0.26 + heel],
			[toe * 0.91, -0.259, 0.264, 0.319, 0.322 + heel],
			[0.716, -0.256, 0.244, 0.385, 0.435 + heel * 0.77],
			[0.521, -0.253, 0.232, 0.447 + heel * 0.34, 0.52 + heel * 0.68],
			[0.36, -0.243, 0.218, 0.562 + heel * 0.32, 0.606 + heel * 0.52],
			[0.279, -0.238, 0.209, 0.688 + heel * 0.17, 0.71 + heel * 0.2],
			[0.239, -0.239, 0.198, 0.8, 0.8],
		];
		function shoe(a: number, row: number, lift = 0) {
			const [front, back, width, top, rear] = last[row];
			const s = (1 + cos(a)) * 0.5;
			const z = lerp(back, front, s);
			const tip = smoothstep(s, 0.8, 1) * (pointed ? 0.44 : 0.1);
			const waist = 1 - 0.19 * Math.exp(-36 * (s - 0.33) ** 2);
			const profile = lerp(waist + 0.12 * s - tip, 1, smoothstep(row, 6, 11));
			const h = row < 5 ? top + arch(z) : lerp(rear, top, s);
			return place(
				(width * profile + lift) * sin(a),
				h + lift,
				z * lerp(scale, 1, smoothstep(row, 7, 11)) + lift * cos(a),
			);
		}
		closeBottom(positions.length / 3, sections);
		grid(5, sections, (row, t) => {
			const a = t * turn;
			vertex(
				shoe(a, row),
				row >= 3 ? trim : sole,
				row === 3 ? metal(a) : sheen(a) * 0.62,
			);
		});
		const topRow = pump ? 8 : 11;
		grid(topRow - 3, sections, (i, t) => {
			const a = t * turn;
			const gloss = 0.15 * Math.cos(4 * a) ** 8;
			const color = i >= 2 && cos(a) > 0.35 ? inset : upper;
			const shine = i === 7 ? sheen(a) * 0.89 : sheen(a) + gloss;
			vertex(shoe(a, i + 4), color, shine * (i === 0 ? 0.35 : 1));
		});
		if (pump) {
			grid(4, sections, (i, t) => {
				const a = t * turn;
				vertex(
					shoe(a, 8 + i),
					tights,
					(0.34 + 0.66 * sheen(a)) * (i ? 1 : 0.48),
				);
			});
			grid(2, sections, (i, t) => {
				const a = t * turn;
				vertex(
					shoe(a, 8, 0.009).lerp(shoe(a, 7, 0.009), i * 0.24),
					trim,
					metal(a),
				);
			});
		}

		// Inlaid metal outlines trace the curved toe up to the instep.
		for (const sign of [-1, 1]) {
			grid(
				topRow - 3,
				2,
				(i, t) => {
					const a = sign * (0.028 + i * 0.096 + t * 0.065);
					vertex(shoe(a, 4 + i, 0.008), trim, metal(a));
				},
				false,
			);
		}

		// A shaped opening, folded rim and raised piping follow each boot.
		const heightAt = (a: number) =>
			cuff +
			(armor ? 0.33 : 0.156) * Math.max(0, cos(a)) ** 5 -
			(motif === "brush" ? 0.19 * Math.max(0, cos(a)) ** 24 : 0);
		const raised = armor ? 0.055 : 0.029;
		function band(
			center: (a: number) => number,
			width: number,
			depth: number,
			color: number,
		) {
			grid(3, sections, (i, t) => {
				const a = turn * t;
				const p = shaft(
					a,
					center(a) + ((i - 1) * width) / 2,
					depth + (i === 1 ? 0.007 : 0),
				);
				vertex(p, color, metal(a) * [0.52, 1.1, 0.9][i]);
			});
		}

		if (!pump) {
			const rows = Math.ceil((cuff - 0.8) * 8) + 2;
			grid(rows, sections, (i, t) => {
				const a = t * turn;
				const h = lerp(0.8, heightAt(a), i / (rows - 1));
				const edge = Math.min(1, i * 0.72);
				const fold = 0.006 * sin(21 * h + 2 * cos(a)) * edge;
				const color = cos(a) > 0.78 ? inset : upper;
				vertex(
					shaft(a, h, raised * edge + fold),
					color,
					sheen(a) * (0.89 + fold * 20),
				);
			});
			grid(2, sections, (i, t) => {
				const a = t * turn;
				vertex(
					shaft(a, heightAt(a), i ? -0.012 : raised + 0.023),
					trim,
					metal(a),
				);
			});
			band((a) => heightAt(a) - 0.027, 0.056, raised + 0.017, trim);
			band((a) => heightAt(a) - 0.117, 0.026, raised + 0.012, trim);
			for (const sign of [-1, 1]) {
				grid(
					rows,
					2,
					(i, t) => {
						const v = i / (rows - 1);
						const a =
							sign * (0.56 + t * 0.084 + 0.18 * v + 0.08 * sin(turn * v));
						const h = lerp(0.83, heightAt(a) - 0.035, v);
						vertex(
							shaft(a, h, raised + 0.01),
							trim,
							metal(a) * (0.69 + 0.31 * t),
						);
					},
					false,
				);
			}
		}

		if (armor) {
			// Overlapping articulated plates flare out towards the knee.
			for (let plate = 0; plate < 4; plate++) {
				const h = 1.02 + plate * 0.483;
				grid(
					5,
					17,
					(i, t) => {
						const a = (t - 0.5) * 2.95;
						const tip = 1 - Math.abs(t - 0.5) * 2;
						const y = h + [0, 0.04, 0.085, 0.44, 0.475][i] + 0.18 * tip;
						const height = 0.072 + tip ** 3 * (i * 0.022 + 0.028);
						const color =
							i === 0 || i === 4 ? trim : i === 1 ? inset : 0x61576c;
						vertex(
							shaft(a, y, height),
							color,
							metal(a) * (t > 0.5 ? 0.61 : 1.3),
						);
					},
					false,
				);
			}
		} else if (!snow) {
			const center = motif === "tarot" ? 1.37 : 0.98;
			band((a) => center - 0.094 * cos(a), 0.095, pump ? 0.019 : 0.051, upper);
			for (const sign of [-1, 1]) {
				band(
					(a) => center - 0.094 * cos(a) + sign * 0.057,
					0.032,
					pump ? 0.022 : 0.055,
					trim,
				);
			}
			if (motif === "tarot" || motif === "star") {
				band(
					(a) => center + 0.24 - 0.12 * cos(a),
					0.039,
					pump ? 0.016 : 0.046,
					trim,
				);
			}
		}

		// Each emblem is wrapped onto the shaft or the instep. Layering a
		// bright raised center above a dark inset gives the gem visible facets.
		function ornament(
			point: (u: number, v: number, depth: number) => Point,
			kind: Style["motif"],
			color: number,
		) {
			const flower = kind === "plum" || kind === "rose";
			const star = kind === "star" || kind === "snow";
			const n = flower ? 30 : star ? 16 : 4;
			const base = positions.length / 3;
			grid(4, n, (i, t) => {
				const a = t * turn;
				const spikes = cos(a * 8) > 0 ? (cos(a * 4) > 0 ? 1.14 : 0.74) : 0.37;
				const shape = flower ? 0.81 + 0.19 * cos(a * 5) : star ? spikes : 1;
				const r = shape * [1, 0.83, 0.63, 0.24][i];
				const p = point(r * sin(a), r * cos(a), i * 0.017);
				const highlight = 0.91 + 0.32 * cos(a + side * 0.8);
				const edge = flower ? (i === 0 ? upper : color) : trim;
				vertex(p, i < 2 ? edge : color, highlight * [0.59, 1.22, 0.64, 1.4][i]);
			});
			const tip = base + n * 4;
			vertex(point(0, 0, 0.067), flower ? trim : 0xfff9e3, 1);
			for (let i = 0; i < n; i++) {
				indices.push(tip, tip - n + i, tip - n + ((i + 1) % n));
			}
		}

		const height = pump ? 1.24 : armor ? 3.04 : cuff - 0.15;
		if (!snow) {
			const width = armor ? 0.59 : motif === "rose" ? 0.67 : 0.55;
			const length = armor ? 0.326 : motif === "tarot" ? 0.235 : 0.172;
			ornament(
				(u, v, depth) => {
					const pad = armor
						? 0.191 - 0.084 * Math.abs(u)
						: pump
							? 0.034
							: 0.064;
					return shaft(u * width, height + v * length, pad + depth);
				},
				motif,
				stone,
			);
		}
		if (motif === "brush" || motif === "jade") {
			// Small thread leaves frame the jade clasp.
			for (const sign of [-1, 1]) {
				for (const offset of [0, 0.19]) {
					grid(
						6,
						3,
						(i, t) => {
							const p = i / 5;
							const span = 0.028 + 0.29 * sin(p * Math.PI);
							const a = sign * (0.29 + offset + p * 0.87 + (t - 0.5) * span);
							const h = height - 0.15 - offset + p * 0.17;
							vertex(shaft(a, h, 0.052), trim, 0.52 + 0.63 * t);
						},
						false,
					);
				}
			}
		}
		if (snow) {
			for (const sign of [-1, 1]) {
				grid(
					5,
					7,
					(i, t) => {
						const angle = sign * (0.12 + i * 0.235);
						const row = 8 + (t - 0.5) * (0.5 + i * 0.34);
						const lift = 0.025 + 0.047 * sin(t * Math.PI);
						const start = shoe(angle, 7, lift);
						const end = shoe(angle, 9, lift);
						vertex(
							start.lerp(end, (row - 7) / 2),
							i === 4 ? trim : inset,
							0.62 + 0.5 * sin(t * Math.PI),
						);
					},
					false,
				);
			}
		}
		ornament(
			(u, v, depth) => {
				const a = u * (snow ? 0.43 : 0.31);
				const lift = (snow ? 0.089 : 0.018) + depth;
				return shoe(a, 7, lift).lerp(shoe(a, 9, lift), (1 + v * 0.74) / 2);
			},
			motif,
			stone,
		);
	}

	buildSide(-1);
	buildSide(1);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute(positions, 3),
	);
	geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
	geometry.setIndex(indices);
	const material = new THREE.MeshBasicMaterial({
		vertexColors: true,
		side: THREE.DoubleSide,
		toneMapped: false,
	});
	const group = new THREE.Group();
	group.name = "Legs";
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = `Footwear-${model}`;
	group.add(mesh);
	return group;
}
