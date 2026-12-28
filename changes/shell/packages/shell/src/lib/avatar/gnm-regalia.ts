import * as T from "three";
import { TAU, type Wardrobe, type XYZ, color } from "./gnm-cloth";

const { cos, sin, PI, pow } = Math;

// A single indexed draw for all the tiny filigree, beads and fastenings in
// each moving piece. Lighting is painted across each section, in linear RGB.
class Forge {
	private pos: number[] = [];
	private rgb: number[] = [];
	private indices: number[] = [];
	sheet(
		nx: number,
		ny: number,
		point: (u: number, v: number) => [XYZ, T.Color],
	) {
		const start = this.pos.length / 3;
		for (let y = 0; y <= ny; y++)
			for (let x = 0; x <= nx; x++) {
				const [p, c] = point(x / nx, y / ny);
				this.pos.push(...p);
				this.rgb.push(c.r, c.g, c.b);
				if (x && y) {
					const i = start + y * (nx + 1) + x;
					this.indices.push(i - nx - 2, i - 1, i, i - nx - 2, i, i - nx - 1);
				}
			}
	}
	bulb(
		p: XYZ,
		hue: string,
		rx: number,
		ry = rx,
		rz = rx,
		angle = 0,
		detail = 9,
	) {
		this.sheet(detail, Math.max(4, Math.ceil(detail * 0.65)), (u, v) => {
			const x = rx * cos(TAU * u) * sin(PI * v);
			const y = ry * cos(PI * v);
			const z = rz * sin(TAU * u) * sin(PI * v);
			const shine = Math.max(
				0,
				(0.84 * z) / rz + (0.46 * y) / ry - (0.26 * x) / rx,
			);
			return [
				[
					p[0] + cos(angle) * x - sin(angle) * y,
					p[1] + cos(angle) * y + sin(angle) * x,
					p[2] + z,
				],
				color(hue)
					.multiplyScalar(0.51 + 0.56 * shine + (0.15 * y) / ry)
					.lerp(color("fff8da"), 0.73 * shine ** 8),
			];
		});
	}
	lace(path: (v: number) => XYZ, hue: string, r: number, steps = 22, tip = 1) {
		// Ribbon or tubing along a curve projected onto the front of the dress.
		this.sheet(6, steps, (u, v) => {
			const [x, y, z] = path(v);
			const [ax, ay] = path(Math.min(v + 0.002, 1));
			const [bx, by] = path(Math.max(v - 0.002, 0));
			const a = Math.atan2(ay - by, ax - bx);
			const q = u * TAU;
			const size = r * (1 - v + v * tip);
			return [
				[
					x + size * cos(q) * sin(a),
					y - size * cos(q) * cos(a),
					z + size * sin(q),
				],
				color(hue).multiplyScalar(0.81 + 0.24 * sin(q) + 0.18 * cos(q)),
			];
		});
	}
	flower(
		x: number,
		y: number,
		z: number,
		r: number,
		hue: string,
		stone: string,
		petals = 6,
	) {
		for (let i = 0; i < petals; i++) {
			const a = (i * TAU) / petals;
			this.bulb(
				[x - sin(a) * r * 0.58, y + cos(a) * r * 0.58, z],
				hue,
				0.29 * r,
				0.48 * r,
				0.2 * r,
				a,
				7,
			);
		}
		this.bulb([x, y, z + r * 0.11], stone, 0.32 * r, 0.34 * r, 0.28 * r);
	}
	ring(
		x: number,
		y: number,
		z: number,
		r: number,
		gold: string,
		thick = 0.016,
	) {
		this.lace(
			(u) => [x + cos(u * TAU) * r, y + sin(u * TAU) * r, z],
			gold,
			thick,
			39,
		);
	}
	star(x: number, y: number, z: number, r: number, hue: string) {
		for (const a of [0, PI * 0.5])
			this.bulb(
				[x, y, z],
				hue,
				0.136 * r,
				a === 0 ? r : r * 0.67,
				0.115 * r,
				a,
				5,
			);
	}
	mesh(label: string) {
		const g = new T.BufferGeometry();
		g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
		g.setIndex(this.indices);
		g.setAttribute("color", new T.Float32BufferAttribute(this.rgb, 3));
		const mesh = new T.Mesh(
			g,
			new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }),
		);
		mesh.name = label;
		return mesh;
	}
}

// The obi closes over the two shells at the natural waist. Two cords hold
// the embroidered panels. A separate knot carries the hanging ornament.
export function sash(p: Wardrobe) {
	const f = new Forge();
	const g = p.gold;
	f.sheet(64, 21, (u, v) => {
		const a = u * TAU;
		const arch = 0.095 * cos(2 * a) + 0.1 * sin(a);
		const r = 0.86 + 0.056 * cos(v * TAU) + 0.062 * (v - 0.5);
		const base = v < 0.08 || v > 0.92 || (v >= 0.14 && v < 0.15) ? g : p.sash;
		return [
			[sin(a) * r, -2.25 - v * 0.65 + arch * 0.49, cos(a) * r * 0.825],
			color(base).multiplyScalar(
				0.79 +
					0.18 * cos(a) -
					0.19 * sin(a) +
					0.1 * sin(19 * v) +
					0.07 * cos(a * 11),
			),
		];
	});
	for (const dir of [-1, 1]) {
		f.lace(
			(u) => [
				0.87 * sin(u * TAU),
				-2.56 + 0.128 * dir * sin(u * TAU) + 0.04 * cos(2 * u * TAU),
				0.69 * cos(u * TAU),
			],
			g,
			0.024,
			56,
		);
		for (let j = 0; j < 2; j++)
			f.lace(
				(v) => [
					dir * (0.17 + 0.59 * v),
					-2.63 - 0.12 * j - 0.44 * sin(v * PI * 0.95),
					0.79 - 0.28 * (v * v) + 0.16 * v,
				],
				j === 1 ? p.pearl : g,
				0.016,
				24,
			);
		for (let i = 0; i < 7; i++) {
			const q = 0.13 * i + 0.09;
			f.bulb(
				[
					dir * (0.17 + 0.59 * q),
					-2.77 - 0.44 * sin(q * PI * 0.95),
					0.8 - 0.28 * q * q + 0.16 * q,
				],
				g,
				0.036,
				0.042,
				0.034,
				0,
				6,
			);
		}
		// Hairpin-shaped bow loops
		const angle = dir * -0.97;
		f.bulb([dir * 0.45, -2.54, 0.663], p.sash, 0.175, 0.446, 0.084, angle, 12);
		f.bulb([dir * 0.47, -2.61, 0.681], p.ink, 0.109, 0.37, 0.076, angle, 11);
		f.bulb(
			[dir * 0.43, -2.68, 0.695],
			p.sash,
			0.12,
			0.36,
			0.078,
			angle - 0.61 * dir,
			11,
		);
	}
	f.flower(0, -2.56, 0.83, 0.303, g, p.sash, p.red ? 8 : 6);
	f.bulb([0, -2.56, 0.92], p.snow ? "ff533e" : p.light, 0.086, 0.116, 0.063);
	return f.mesh("Gilded sash");
}

export function pendant(p: Wardrobe) {
	const f = new Forge();
	for (const s of [-1, 1]) {
		const panel = (u: number, v: number): XYZ => [
			s * (0.15 + 0.52 * v + 0.1 * sin(v * TAU)) +
				0.129 * (2 * u - 1) * (1 + 0.34 * v),
			-v * (s === 1 ? 1.42 : 2.03) - u * 0.11,
			0.025 + 0.38 * v - 0.072 * sin(5 * v) - 0.045 * (2 * u - 1) ** 2,
		];
		f.sheet(10, 23, (u, v) => [
			panel(u, v),
			color(u === 0 || u === 1 || v > 0.94 ? p.gold : p.sash).multiplyScalar(
				0.81 + 0.18 * cos(u * PI) + 0.17 * cos(8 * v),
			),
		]);
		for (const u of [0, 1]) f.lace((t) => panel(u, t), p.gold, 0.011, 20);
	}
	f.lace((t) => [0.024 * sin(3 * t), -1.29 * t, 0.1 + 0.4 * t], p.gold, 0.021);
	f.bulb([0, -0.46, 0.29], p.pearl, 0.075);
	f.bulb([0, -0.63, 0.31], p.gold, 0.048);
	f.ring(0, -0.94, 0.418, 0.173, p.gold, 0.034);
	f.ring(0, -0.94, 0.43, 0.132, p.pearl, 0.05);
	f.flower(0, -0.94, 0.454, 0.112, p.gold, p.sash, 5);
	for (let k = 0; k < 13; k++) {
		const angle = (k * TAU) / 13;
		f.lace(
			(t) => [
				t * (0.102 * cos(angle) - 0.12),
				-1.21 - t * (0.61 + 0.045 * sin(3 * angle)),
				0.521 + t * (0.14 + 0.05 * sin(angle)),
			],
			k % 2 ? p.gold : p.pearl,
			0.016,
			4,
			0.65,
		);
	}
	f.bulb([0, -1.2, 0.518], p.gold, 0.076, 0.122, 0.075);
	const charm = f.mesh("Norigae");
	charm.position.set(0, -2.67, 0.76);
	return charm;
}

export function talisman(p: Wardrobe) {
	const f = new Forge();
	const g = p.gold;
	if (p.model === "LunarCards3D") {
		for (const sign of [-1, 0, 1]) {
			const a = -0.29 * sign;
			const origin = sign * 0.423;
			function pt(x: number, y: number, z = 0): XYZ {
				return [
					origin + x * cos(a) - y * sin(a),
					0.17 * (1 - Math.abs(sign)) + y * cos(a) + x * sin(a),
					z - 0.06 * Math.abs(sign),
				];
			}
			f.sheet(12, 18, (u, v) => [
				pt(0.363 * (u - 0.5), 0.616 * (v - 0.5)),
				color(!u || u === 1 || !v || v === 1 ? g : p.silk).multiplyScalar(
					0.64 + 0.52 * v,
				),
			]);
			const [x, y, z] = pt(0, 0, 0.027);
			f.star(x, y, z, 0.128, g);
			f.ring(x, y, z, 0.126, g, 0.009);
			for (const k of [-1, 1]) f.bulb(pt(0, k * 0.22, 0.018), g, 0.023);
		}
	} else if (p.model === "SnowDrum3D") {
		// Painted hourglass drum, taut crossed cords and two mallets.
		const rim = 0.49;
		f.sheet(36, 19, (u, v) => {
			const r = 0.208 + 0.156 * cos(PI * v) ** 2;
			return [
				[(v - 0.5) * 2 * rim, r * cos(u * TAU), r * sin(u * TAU)],
				color(v === 1 || v === 0 ? g : "bc2844").multiplyScalar(
					0.84 + 0.23 * cos(u * TAU),
				),
			];
		});
		for (const sign of [-1, 1]) {
			f.bulb([sign * rim, 0, 0], p.pearl, 0.042, 0.382, 0.38, 0, 16);
			f.lace(
				(t) => [sign * 0.58 * (1 - t), 0.48 + t * 0.19, -0.11],
				g,
				0.026,
				4,
				0.84,
			);
			for (let i = 0; i < 5; i++)
				f.lace(
					(t) => [
						sign * rim * t,
						0.366 * cos(((i + sign * t * 0.5) * TAU) / 5),
						0.369 * sin(((i + sign * t * 0.5) * TAU) / 5),
					],
					"ffe7bb",
					0.013,
					5,
				);
		}
	} else if (p.model === "RoseArc3D" || p.model === "PlumBlossom") {
		for (let i = 0; i < 3; i++) {
			const x = sin((i * TAU) / 3) * 0.262;
			const y = cos((i * TAU) / 3) * 0.238;
			f.bulb(
				[x * 1.52, y * 1.25, -0.104],
				p.red ? "472c42" : "639180",
				0.13,
				0.26,
				0.05,
				(-i * TAU) / 3 - 0.72,
			);
			f.flower(x, y, 0, 0.244, p.red ? "990f38" : "e56787", g, 8);
			f.flower(x, y, 0.046, 0.158, p.red ? "e8355a" : "ffb3bf", "ffd06d", 5);
		}
	} else if (p.model === "Starfall" || p.model === "ScarletReaper3D") {
		f.ring(0, 0, 0, 0.44, g);
		f.ring(0, 0, 0, 0.36, g, 0.01);
		f.lace(
			(t) => [
				0.515 * cos(t * TAU),
				0.183 * sin(t * TAU) + 0.204 * cos(t * TAU),
				0.32 * sin(t * TAU),
			],
			g,
			0.012,
			38,
		);
		f.star(0, 0, 0, 0.36, p.pearl);
		f.star(0, 0, 0.01, 0.24, g);
		f.bulb([0, 0, 0.04], p.light, 0.083, 0.14, 0.08);
	} else {
		const line = (v: number): XYZ => [
			-0.196 + v * 0.382,
			-0.475 + v * 1.06,
			0.01,
		];
		f.lace(line, p.ink, 0.048, 8, 0.75);
		for (const t of [0.02, 0.08, 0.72, 0.83, 0.89, 0.95])
			f.bulb(line(t), g, 0.064, 0.041, 0.064, -0.347);
		f.bulb([0.176, 0.544, 0.025], g, 0.086, 0.126, 0.086, -0.347);
		f.lace(
			(v) => [0.19 + 0.197 * v + 0.03 * sin(PI * v), 0.583 + 0.473 * v, 0.01],
			p.pearl,
			0.098,
			14,
			0.06,
		);
		f.lace(
			(v) => [0.327 + 0.063 * v, 0.858 + 0.201 * v, 0.009],
			p.ink,
			0.043,
			6,
			0.1,
		);
		f.lace(
			(t) => [0.382 - 0.61 * t + 0.28 * sin(t * TAU), 1.07 - 0.773 * t, -0.06],
			p.light,
			0.014,
			31,
			1.76,
		);
	}
	for (let i = 0; i < 11; i++) {
		const a = (i * TAU) / 11;
		const r = 0.591 + 0.08 * sin(4 * a);
		f.star(
			cos(a) * r,
			sin(a) * 0.52,
			0,
			0.032 + 0.05 * (i % 3 === 0 ? 1 : 0),
			i % 2 ? g : p.pearl,
		);
	}
	return f.mesh("Offering charm");
}

// Additional sculpted pieces behind the shoulders. Every strip follows an
// arched spine with its own taper. Keep the whole train in one draw call.
export function mantleFor(p: Wardrobe) {
	const f = new Forge();
	const g = p.gold;
	const reaper = p.model === "ScarletReaper3D";
	const blossoms = p.model === "PlumBlossom";
	if (!p.red && !p.snow && p.model !== "Moonbrush3D") {
		f.lace(
			(t) => [
				0.337 * cos(PI * t),
				-0.14 - 0.241 * sin(PI * t),
				0.116 + 0.381 * sin(PI * t),
			],
			g,
			0.011,
			25,
		);
		f.bulb([0, -0.409, 0.504], g, 0.079, 0.104, 0.037);
		f.bulb(
			[0, -0.415, 0.527],
			p.model === "Moonwhite" ? "318375" : p.light,
			0.061,
			0.084,
			0.03,
		);
	}
	for (const s of [-1, 1]) {
		if (p.snow) {
			// Split a bristled plume into an ivory core and two tapered locks.
			for (let n = 0; n < 2; n++) {
				const reach = n ? 3.09 : 2.86;
				for (let k = 0; k < 3; k++) {
					f.sheet(15, 34, (u, v) => {
						const a = u * TAU;
						const w =
							Math.max(0.002, pow(sin(PI * pow(v, 1.58)), 0.65)) *
							(k ? 0.145 : 0.535);
						const bend = 0.72 * sin(PI * v);
						const x =
							0.28 +
							reach * sin(v * 1.23) +
							(n ? -0.12 : 0.18) * bend -
							0.36 * pow(v, 8) +
							0.38 * sin(11 * v) * v;
						const y = -3.6 - (n ? 3.42 : 2.26) * bend + (n ? -0.63 : 1.54) * v;
						const shift = (k === 0 ? 0 : k === 1 ? 0.302 : -0.3) * sin(v * PI);
						const fibre =
							0.89 +
							0.17 * sin(a) -
							0.09 * cos(3 * a) +
							0.045 * cos(a * 7 + 21 * v);
						const tone = color("c9c7e9")
							.lerp(color("fffafd"), 0.57 + 0.37 * sin(PI * v))
							.lerp(color("8fa1db"), 0.82 * pow(v, 9));
						return [
							[
								s * (x + (shift + 0.052 * sin(10 * v + k)) * v + cos(a) * w),
								y + cos(a) * w * (1 - v) - k * 0.134 * v,
								-1.05 - n * 0.83 + w * sin(a),
							],
							tone.multiplyScalar(fibre),
						];
					});
				}
			}
		} else {
			// A long over-robe flies away from the back of the waist. The curved
			// piping and motifs follow its edge even at an oblique camera angle.
			const red = p.red;
			const bias = blossoms ? 1.3 : p.stars ? 0.57 : 0.85;
			const panel = (u: number, v: number): XYZ => {
				const opening = sin(PI * v);
				const out =
					0.65 + 1.43 * v + opening * (bias + 0.5 * u) + 0.16 * sin(9 * v + u);
				const flare = (0.27 + v * 0.58) * u;
				return [
					s * (out + flare - 0.12 * v * v),
					-1.47 -
						(red ? 5.63 : 5.86) * v +
						0.42 * u * sin(2.7 * v) +
						s * 0.42 * opening +
						u * 0.36,
					-0.61 - 0.88 * v + 0.26 * cos(u * 7 + v * 5) + 0.16 * s * v,
				];
			};
			f.sheet(16, 34, (u, v) => [
				panel(u, v),
				color(u > 0.985 || v > 0.992 ? g : u > 0.89 ? p.ink : p.light)
					.lerp(color(p.ink), 0.37 + 0.3 * cos(PI * 2 * u + v * 4))
					.multiplyScalar(0.79 + 0.26 * sin(6 * u)),
			]);
			for (const u of [0.89, 0.99]) f.lace((t) => panel(u, t), g, 0.014, 35);
			for (let k = 0; k < 7; k++) {
				const [x, y, z] = panel(0.71, 0.38 + k * 0.083);
				if (p.stars) f.star(x, y, z + 0.04, 0.08 + k * 0.006, g);
				else
					f.flower(
						x,
						y,
						z + 0.036,
						0.066 + k * 0.009,
						k % 2 ? p.pearl : g,
						p.sash,
						5,
					);
			}
		}
		if (p.model === "LunarCards3D" || p.red || p.snow) {
			const dark = p.snow
				? "797ca6"
				: p.model === "LunarCards3D"
					? "241327"
					: "86748a";
			const light = p.snow
				? "eeeefa"
				: p.model === "LunarCards3D"
					? "624576"
					: "fbe6ec";
			f.sheet(52, 24, (u, v) => {
				const a = TAU * u;
				const w =
					(0.69 + 0.042 * cos(23 * a) + 0.07 * sin(6 * a + 4 * v)) *
					pow(sin(PI * v), 0.67);
				return [
					[
						s * (0.24 + 0.63 * v + cos(a) * w * 0.74 + 0.098 * sin(10 * v)),
						1.23 - 3.62 * v,
						-1.78 + w * 0.34 * sin(a),
					],
					color(dark).lerp(
						color(light),
						0.14 + 0.12 * sin(a) + 0.085 * sin(25 * a + 7 * v),
					),
				];
			});
		}
		if (reaper) {
			for (let n = 0; n < 7; n++) {
				const q = n / 6;
				f.sheet(14, 28, (u, v) => {
					const a = TAU * u;
					const w =
						(0.163 + 0.034 * q) * Math.max(0.01, pow(sin(PI * v), 0.67));
					const dx =
						0.24 +
						0.54 * q +
						0.37 * sin(PI * v) +
						0.66 * v +
						0.22 * sin(q * 3 + v * 5);
					const x = s * (dx + w * cos(a) + 0.32 * v * sin(6 * v + q * 5));
					const y = 1.29 - (3.36 + 2.09 * (1 - q)) * v;
					const z = -1.39 - 0.05 * n + w * sin(a) + 0.18 * sin(7 * v + q);
					const c =
						0.47 +
						0.19 * sin(a) +
						0.08 * cos(a * 4) +
						0.14 * cos(11 * v + q * 3) +
						0.04 * cos(7 * a);
					return [[x, y, z], color("887594").lerp(color("fff4ef"), c)];
				});
			}
			for (let j = 0; j < 10; j++) {
				const q = j / 9;
				f.sheet(8, 14, (u, v) => {
					const a = TAU * u;
					const w = 0.263 * pow(sin(PI * v), 0.62);
					const x = s * (0.21 + v * (1.21 + 0.43 * q) + w * cos(a));
					const y =
						-0.62 -
						0.64 * q -
						(1.04 * q - 0.52) * v +
						cos(a) * w * 0.85 +
						0.12 * sin(PI * v);
					return [
						[x, y, -0.123 + 0.17 * v + 0.09 * sin(a) * sin(PI * v)],
						color("451027")
							.lerp(color("bf344c"), 0.9 * v)
							.multiplyScalar(0.83 + 0.31 * sin(a)),
					];
				});
			}
		}
	}
	return f.mesh("Mantle");
}
