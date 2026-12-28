// Local couture for the verified GNM models. A seam is one circumference
// of the cloth. The motifs follow the UVs as the panels turn and fold.
import * as T from "three";

const { sin, cos, PI } = Math;
const { smoothstep } = T.MathUtils;
export const TAU = PI * 2;
const palettes: Record<string, string[]> = {
	Moonwhite: ["493155", "a192c9", "796298", "2c7475", "f3d897", "d9ede5"],
	PlumBlossom: ["762c53", "efaba9", "be5883", "852e45", "ffd38c", "fff1e7"],
	Starfall: ["231b55", "7684da", "493d8e", "394a91", "f7d598", "a4e8ff"],
	Moonbrush3D: ["511f47", "baa4dc", "865991", "287574", "ffda94", "fff2e1"],
	LunarCards3D: ["281639", "9162ae", "572a70", "462047", "f2be63", "f3d6fd"],
	RoseArc3D: ["251721", "d14e69", "751934", "201823", "ffcd9a", "ffe4d9"],
	ScarletReaper3D: ["201a28", "973340", "641328", "382f41", "ddd9ea", "f84b61"],
	SnowDrum3D: ["222263", "658eee", "313fa9", "363387", "ffd873", "f7faff"],
};
export function wardrobe(model: string) {
	const [ink, light, silk, sash, gold, pearl] = palettes[model];
	return {
		ink,
		light,
		silk,
		sash,
		gold,
		pearl,
		model,
		red: model === "RoseArc3D" || model === "ScarletReaper3D",
		snow: model === "SnowDrum3D",
		stars: model === "Starfall" || model === "LunarCards3D",
	};
}
export type Wardrobe = ReturnType<typeof wardrobe>;
export const color = (hex: string) => new T.Color(`#${hex}`);
export type XYZ = [number, number, number];

// Three embroidered lengths in one texture. Repeated scalloped borders,
// crescents, scattered petals and winding stems remain visible at room scale.
function brocade(p: Wardrobe) {
	const rose = p.model === "RoseArc3D";
	const armor = p.model === "ScarletReaper3D";
	const tarot = p.model === "LunarCards3D";
	const canvas = document.createElement("canvas");
	canvas.width = 1024;
	canvas.height = 1024;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("fabric");
	const c = context;
	const thread = `#${p.gold}`;
	function flower(x: number, y: number, r: number, phase: number) {
		c.save();
		c.translate(x, y);
		c.rotate(phase);
		if (rose) {
			for (let n = 0; n < 3; n++) {
				for (let i = 0; i < 5; i++) {
					c.rotate(TAU / 5);
					c.beginPath();
					c.moveTo(-0.41 * r, 0.33 * r);
					c.bezierCurveTo(
						-0.72 * r,
						1.18 * r,
						0.85 * r,
						0.97 * r,
						0.46 * r,
						0.19 * r,
					);
					c.quadraticCurveTo(0, 0.89 * r, -0.41 * r, 0.33 * r);
					c.fill();
				}
				c.rotate(0.62);
				c.scale(0.59, 0.59);
			}
		} else if (p.stars) {
			for (let i = 0; i < 8; i++) {
				c.rotate(PI / 4);
				c.beginPath();
				c.moveTo(0, 0);
				c.lineTo(-r * 0.13, r * 0.26);
				c.lineTo(0, r * (i % 2 ? 1 : 0.66));
				c.lineTo(r * 0.13, r * 0.26);
				c.closePath();
				c.fill();
			}
		} else {
			for (let i = 0; i < 5; i++) {
				c.beginPath();
				c.moveTo(0, 0);
				c.bezierCurveTo(-0.84 * r, 0.45 * r, -0.31 * r, 1.16 * r, 0, r * 0.79);
				c.bezierCurveTo(0.31 * r, r * 1.16, r * 0.84, 0.45 * r, 0, 0);
				c.fill();
				c.rotate(TAU / 5);
			}
		}
		c.fillStyle = "#fff9d9";
		c.beginPath();
		c.arc(0, 0, r * 0.18, 0, TAU);
		c.fill();
		c.restore();
	}
	let seed = 172;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	function stripe(y: number, h: number, shade = thread) {
		c.fillStyle = shade;
		c.fillRect(0, y, 1024, h);
	}
	for (let k = 0; k < 3; k++) {
		c.save();
		c.translate(0, k * 341);
		const dye = c.createLinearGradient(0, 0, 0, 341);
		const shades = rose
			? [
					["411223", "9e102d", "ef3444", "9c0d24"],
					["211323", "1c101c", "412539", "1b111f"],
					["793b65", "c595af", "fff3eb", "f4c7cd"],
				]
			: armor
				? [
						["370d1a", "761226", "b7263b", "5b0619"],
						["18131f", "261e30", "433349", "1b141f"],
						["1e1421", "532239", "e64353", "970a2c"],
					]
				: p.snow
					? [
							["171e64", "27419c", "4778e3", "3157c7"],
							["151e60", "2b3285", "4f46b7", "1f2175"],
							["6775ae", "bfc8f4", "fffaf6", "bdbdee"],
						]
					: tarot
						? [
								["391541", "572278", "aa67c5", "784da7"],
								["321338", "38155b", "6e42a1", "4c2c84"],
								["331139", "652563", "b6539c", "712964"],
							]
						: [
								[p.ink, p.silk, p.light, p.silk],
								[p.ink, p.ink, p.silk, p.ink],
								[p.ink, p.sash, p.pearl, p.light],
							];
		shades[k].forEach((shade, i) =>
			dye.addColorStop([0, 0.28, 0.74, 1][i], `#${shade}`),
		);
		c.fillStyle = dye;
		c.fillRect(0, 0, 1024, 342);
		for (let n = 0; n < 18500; n++) {
			c.fillStyle = n % 2 ? "#ffe9ff18" : "#1b052815";
			c.fillRect(random() * 1024, random() * 340, 1 + random() * 2, 1);
		}
		c.lineWidth = 1.15;
		c.strokeStyle = thread;
		for (let i = 0; i < 60; i++) {
			c.globalAlpha = 0.16 + random() * 0.38;
			c.fillStyle = i % 3 ? thread : `#${p.pearl}`;
			flower(
				12 + random() * 1000,
				50 + random() * 235,
				1 + random() * 8,
				random() * PI,
			);
		}
		if (p.stars) {
			c.globalAlpha = 0.62;
			c.fillStyle = `#${p.pearl}`;
			for (let i = 0; i < 7; i++) {
				c.beginPath();
				for (let j = 0; j < 6; j++) {
					const x = 146 * i + j * 25;
					const y = 61 + random() * 119;
					c.lineTo(x, y);
					c.fillRect(x - 2, y - 2, 4, 4);
				}
				c.stroke();
				flower(146 * i + 70, 97 + random() * 66, 13, 0.05);
			}
		}
		for (let i = 0; i < 8; i++) {
			c.save();
			c.translate(64 + 128 * i, 254);
			c.globalAlpha = p.red ? 0.25 : p.snow ? 0.3 : 0.71;
			c.fillStyle = thread;
			if (p.red || p.snow) {
				c.fillStyle = rose ? "#fd7483" : `#${p.pearl}`;
				flower(0, -49, rose ? 41 : 16, i * 0.3);
			} else if (k === 1 && i % 2 === 0) {
				c.beginPath();
				c.arc(0, -50, 34, -1.1, 2.85);
				c.bezierCurveTo(-12, -23, 9, -44, 15, -80);
				c.fill();
				flower(2, -47, 15, 0);
			} else {
				c.beginPath();
				c.moveTo(-64, 18);
				c.bezierCurveTo(-27, 18, -58, -31, -20, -38);
				c.bezierCurveTo(28, -42, 38, -80, 6, -108);
				c.stroke();
				c.beginPath();
				c.moveTo(-34, -31);
				c.quadraticCurveTo(-55, -53, -23, -86);
				c.stroke();
				for (const [x, y, r] of [
					[-37, -42, 7],
					[-21, -78, 10],
					[12, -102, 13],
					[14, -54, 15],
					[29, -78, 6],
				]) {
					c.fillStyle = x === 12 || r === 15 ? `#${p.pearl}` : thread;
					flower(x, y, r, i * 0.75);
				}
				c.fillStyle = thread;
				for (const [x, y, t] of [
					[-38, -19, 0.35],
					[-40, -8, 2.46],
					[-41, -48, -0.71],
					[-29, -37, 1.3],
					[8, -67, -0.73],
					[20, -91, 0.53],
				]) {
					c.save();
					c.translate(x, y);
					c.rotate(t);
					c.beginPath();
					c.moveTo(0, 0);
					c.quadraticCurveTo(-8, -12, 0, -19);
					c.quadraticCurveTo(7, -12, 0, 0);
					c.fill();
					c.restore();
				}
			}
			c.beginPath();
			c.moveTo(-64, 15);
			c.quadraticCurveTo(0, 54, 64, 15);
			c.stroke();
			c.beginPath();
			c.moveTo(0, 12);
			c.lineTo(10, 23);
			c.lineTo(0, 34);
			c.lineTo(-10, 23);
			c.closePath();
			c.stroke();
			c.fillStyle = thread;
			flower(0, 23, 7, 0);
			c.restore();
		}
		c.globalAlpha = p.red ? 0.32 : 0.85;
		c.save();
		c.translate(0, 341);
		c.scale(1, p.red ? 0.24 : p.snow ? 0.48 : 0.62);
		c.translate(0, -341);
		stripe(292, 1.7);
		stripe(296, 4);
		stripe(301, 24, `#${p.ink}`);
		stripe(302, 1.2);
		stripe(322, 1.3);
		stripe(326, 6);
		stripe(333, 8, `#${p.light}`);
		c.lineWidth = 1.5;
		for (let x = 0; x < 1024; x += 32) {
			c.beginPath();
			c.moveTo(x, 312);
			c.lineTo(x + 16, 304);
			c.lineTo(x + 32, 312);
			c.lineTo(x + 16, 320);
			c.closePath();
			c.stroke();
			c.fillStyle = thread;
			c.beginPath();
			c.arc(x + 16, 312, 3, 0, TAU);
			c.fill();
		}
		c.restore();
		c.restore();
	}
	// Neutral swatch shared by solid piping and satin underskirts.
	c.fillStyle = "#ffffff";
	c.fillRect(0, 0, 24, 24);
	const tex = new T.CanvasTexture(canvas);
	tex.colorSpace = T.SRGBColorSpace;
	tex.wrapS = T.RepeatWrapping;
	tex.anisotropy = 4;
	return tex;
}

export function gown(p: Wardrobe) {
	const group = new T.Group();
	group.name = "SilkPanels";
	const pts: number[] = [];
	const rgb: number[] = [];
	const uv: number[] = [];
	const idx: number[] = [];
	const rose = p.model === "RoseArc3D";
	const armor = p.model === "ScarletReaper3D";
	const tarot = p.model === "LunarCards3D";
	const plum = p.model === "PlumBlossom";
	const star = p.model === "Starfall";
	const brush = p.model === "Moonbrush3D";
	const breeze = rose
		? 0.37
		: armor
			? -0.33
			: p.snow
				? 0.14
				: plum
					? -0.4
					: star
						? -0.64
						: tarot
							? -0.32
							: brush
								? 0.71
								: -0.49;

	// Each cut has its own length around the waist. Opening the front
	// gradually below the hip keeps the upper part of a wrap continuous.
	type Cut = {
		fabric: number;
		drop: (angle: number) => number;
		flare: number;
		split?: number;
		bias?: number;
		pleats?: number;
		flounce?: number;
		edge?: string;
		dye?: string;
	};
	function cut({
		fabric,
		drop,
		flare,
		split = 0,
		bias = 0,
		pleats = 11,
		flounce = 0,
		edge,
		dye,
	}: Cut) {
		const cols = flounce ? 120 : 96;
		const rows = p.red || p.snow || plum ? 12 : 18;
		const sew = split > 0;
		const rim = edge ? color(edge) : null;
		const tint = dye ? color(dye) : null;
		function surface(u: number, v: number) {
			const open = split * smoothstep(v, tarot ? 0.215 : 0.09, 0.94);
			const a = bias + open + (TAU - 2 * open) * u;
			const front = cos(a);
			const side = sin(a);
			const flutter = smoothstep(v, 0.5, 1);
			const phase = p.snow
				? pleats * a + 0.31 * v
				: pleats * (a + 0.06 * sin(3 * a + v) + 0.076 * v) +
					0.62 * sin(4 * a - 2 * v);
			const curl = p.snow
				? Math.tanh(1.93 * sin(phase))
				: sin(phase) + 0.27 * sin(phase * 2 - 0.54);
			const wave = sin(3 * a + 2.52 * v) + 0.53 * cos(5 * a - 0.95 * v);
			const frill = flounce * flutter * sin(22 * a + 2 * v);
			const d = drop(a) * v;
			const wind = d / 6.85;
			const hem =
				flutter * (0.17 * wave + (p.snow ? 0.036 : 0.108) * curl + frill);
			const fullness = smoothstep(d, 0, 2.4);
			const fullnessAtHip = 0.28 * (1 - Math.exp(-d * 1.17));
			const flareAtHem = flare * (0.62 * v + 0.38 * v * v);
			const pleat = (0.011 + 0.057 * v + 0.082 * flutter) * curl;
			const radius = fullnessAtHip + flareAtHem + pleat + 0.56 * frill;
			const swing = breeze * wind * wind + 0.13 * wave * flutter;
			const x = (0.74 + radius) * side + swing;
			const raisedKnee =
				armor || rose
					? (armor ? 1.02 : 0.81) *
						Math.max(0, cos(a - (armor ? 0.35 : -0.25))) ** 4
					: 0;
			const z =
				front * (0.504 + 0.56 * radius + raisedKnee * fullness + 0.32 * pleat) -
				0.18 * wind;
			const y = -2.53 - d + hem;
			const sheen =
				0.85 +
				0.08 * front -
				0.107 * side +
				0.245 * sin(phase - 0.87) +
				0.094 * curl +
				0.24 * Math.max(0, cos(phase + 2.68)) ** 8 +
				0.053 * cos(7 * a + 4 * v);
			const light = Math.max(
				0.22,
				sheen * (1 - 0.3 * (1 - v) ** 5) * (0.96 + 0.32 * frill),
			);
			return { x, y, z, light };
		}
		function sheet(
			nx: number,
			ny: number,
			sample: (u: number, v: number) => void,
		) {
			const start = pts.length / 3;
			for (let j = 0; j <= ny; j++) {
				for (let i = 0; i <= nx; i++) {
					sample(i / nx, j / ny);
					if (!(i && j)) continue;
					const m = start + j * (nx + 1) + i;
					idx.push(m - nx - 2, m - 1, m, m - nx - 2, m, m - nx - 1);
				}
			}
		}
		sheet(cols, rows, (u, v) => {
			const { x, y, z, light } = surface(u, v);
			pts.push(x, y, z);
			if (tint) {
				uv.push(0.011, 0.989);
				rgb.push(light * tint.r, light * tint.g, light * tint.b);
			} else {
				rgb.push(light, light, light * 1.024);
				uv.push(
					u * (sew ? 1.19 : 1) + 0.0625,
					1 - (fabric * 341 + 2 + v * 336) / 1024,
				);
			}
		});
		if (!rim) return;
		// Narrow piping on the free edges. Both ends of a slit follow the
		// true contour of the cloth, including the folds at its hem.
		const silk = rim;
		function trim(u: number, v: number, t: number) {
			const { x, y, z, light } = surface(u, v);
			pts.push(x + 0.013 * Math.sign(x), y - 0.004, z + 0.019);
			const shine = light * (0.88 + 0.49 * sin(t * PI));
			rgb.push(silk.r * shine, silk.g * shine, silk.b * shine);
			uv.push(0.011, 0.989);
		}
		sheet(cols, 2, (u, t) => trim(u, 1 - 0.009 * t, t));
		if (sew) {
			for (const sign of [0, 1]) {
				sheet(2, rows, (t, v) => trim(sign ? 1 - 0.004 * t : 0.004 * t, v, t));
			}
		}
	}
	const back = (a: number) => 0.5 - 0.5 * cos(a);
	const swish = (a: number) => sin(a) + 0.42 * sin(3 * a + 0.8);
	const gold = p.gold;
	if (rose) {
		// Five flared petticoat tiers rising above the bent knee. The
		// alternating bright lining turns out under the wine-red top layer.
		const sweep = (a: number) =>
			2.49 * back(a) + 0.64 * sin(a) + 0.35 * sin(2 * a + 0.53);
		cut({
			fabric: 1,
			drop: (a) => 3.29 + sweep(a),
			flare: 1.56,
			pleats: 13,
			flounce: 0.18,
			edge: "61132d",
		});
		cut({
			fabric: 2,
			drop: (a) => 2.99 + sweep(a),
			flare: 1.77,
			pleats: 13,
			flounce: 0.18,
			edge: "fff0ed",
		});
		cut({
			fabric: 0,
			drop: (a) => 2.64 + sweep(a),
			flare: 1.94,
			pleats: 13,
			flounce: 0.18,
			edge: "fa7282",
		});
		cut({
			fabric: 1,
			drop: (a) => 2.22 + sweep(a),
			flare: 2.03,
			pleats: 13,
			flounce: 0.18,
			edge: "bc304a",
		});
		cut({
			fabric: 0,
			drop: (a) => 1.82 + sweep(a),
			flare: 1.93,
			split: 0.53,
			bias: -0.27,
			flounce: 0.21,
			pleats: 13,
			edge: "ff8a8b",
		});
	} else if (armor) {
		// Split dark armour tabs overlap a short skirt and a crimson train.
		const battle = (a: number) => 2.05 + 1.38 * back(a) - 0.34 * sin(a);
		cut({
			fabric: 2,
			drop: (a) => battle(a) + 0.29,
			flare: 1.27,
			pleats: 14,
			flounce: 0.12,
			edge: "c73045",
		});
		cut({
			fabric: 1,
			drop: (a) => battle(a) + 0.04,
			flare: 1.38,
			pleats: 14,
			flounce: 0.1,
			edge: "4c2836",
		});
		cut({
			fabric: 0,
			drop: (a) => battle(a) + 0.94 * back(a) - 0.2,
			flare: 1.84,
			split: 0.93,
			bias: 0.32,
			flounce: 0.16,
			edge: "ed344f",
		});
		cut({
			fabric: 1,
			drop: (a) => 1.09 + 0.77 * back(a) + 0.26 * Math.abs(sin(6 * a)),
			flare: 1.43,
			split: 0.23,
			bias: 0.35,
			pleats: 12,
			edge: "e6b1b0",
		});
	} else if (p.snow) {
		const bounce = (a: number) => 2.16 + 0.54 * back(a) + 0.12 * swish(a);
		cut({
			fabric: 2,
			drop: (a) => bounce(a) + 0.29,
			flare: 0.97,
			pleats: 17,
			flounce: 0.09,
			edge: "eef2ff",
		});
		cut({
			fabric: 1,
			drop: (a) => bounce(a) + 0.1,
			flare: 1.08,
			pleats: 17,
			flounce: 0.07,
			edge: gold,
		});
		cut({
			fabric: 0,
			drop: (a) => bounce(a) - 0.14,
			flare: 1.16,
			pleats: 17,
			edge: gold,
		});
	} else if (tarot) {
		// A real overlapping slit opens over the leading leg. The train
		// reaches nearly to the ground, clear of the jewelled sandal.
		cut({
			fabric: 2,
			drop: (a) => 7.37 + 0.06 * sin(4 * a),
			flare: 1.35,
			split: 0.44,
			bias: 0.34,
			pleats: 14,
			edge: gold,
		});
		cut({
			fabric: 0,
			drop: (a) => 6.4 + 0.81 * back(a) + 0.39 * sin(4 * a),
			flare: 1.64,
			split: 0.68,
			bias: 0.34,
			pleats: 12,
			edge: gold,
		});
		cut({
			fabric: 1,
			drop: (a) => 4.91 + 1.79 * back(a) + 0.51 * swish(a),
			flare: 1.82,
			split: 0.93,
			bias: 0.22,
			pleats: 10,
			edge: gold,
		});
		cut({
			fabric: 0,
			drop: (a) => 2.94 + 1.58 * back(a) - 0.36 * swish(a),
			flare: 1.36,
			split: 0.61,
			bias: 0.34,
			pleats: 9,
			edge: gold,
		});
	} else if (plum) {
		// Each scallop is a petal, with the next tier offset half a petal.
		for (let n = 0; n < 4; n++) {
			const petal = (a: number) =>
				0.53 * (0.5 - 0.5 * cos(7 * a + PI * n)) ** 0.54;
			cut({
				fabric: [2, 0, 1, 0][n],
				drop: (a) =>
					5.26 - 0.87 * n + 1.14 * back(a) + 0.44 * swish(a) + petal(a),
				flare: 1.74 - 0.14 * n,
				pleats: 12,
				flounce: 0.044,
				edge: n % 2 ? gold : "ffe0cd",
			});
		}
	} else if (star) {
		const night = (a: number) => 3.37 + 3.6 * back(a) - 0.65 * sin(a);
		cut({
			fabric: 1,
			drop: (a) => night(a) + 0.16,
			flare: 1.22,
			pleats: 9,
			edge: "9ecffb",
		});
		cut({
			fabric: 0,
			drop: (a) => night(a) + 0.27 * sin(4 * a),
			flare: 1.57,
			split: 0.81,
			bias: 0.43,
			pleats: 9,
			edge: gold,
		});
		cut({
			fabric: 1,
			drop: (a) => night(a) - 0.76 + 0.64 * swish(a),
			flare: 1.78,
			split: 1.11,
			bias: 0.08,
			pleats: 8,
			edge: gold,
		});
	} else if (brush) {
		const sail = (a: number) =>
			4.43 + 1.07 * back(a) - 0.48 * swish(a) + 0.47 * sin(3 * a + 0.44);
		cut({
			fabric: 2,
			drop: (a) => sail(a) + 0.25,
			flare: 1.42,
			dye: "f6d9c8",
			pleats: 9,
			edge: gold,
		});
		cut({ fabric: 0, drop: sail, flare: 1.63, pleats: 9, edge: gold });
		cut({
			fabric: 1,
			drop: (a) => sail(a) - 0.38 + 0.82 * sin(a * 2 + 0.61),
			flare: 1.88,
			split: 0.84,
			bias: -0.34,
			pleats: 9,
			edge: gold,
		});
		cut({
			fabric: 1,
			drop: (a) => 2.43 + 1.14 * back(a) + 0.55 * swish(a),
			flare: 1.49,
			split: 1.21,
			bias: 0.24,
			pleats: 8,
			edge: gold,
		});
	} else {
		const moon = (a: number) =>
			5.05 + 1.5 * back(a) + 0.65 * swish(a) - 0.28 * cos(2 * a);
		cut({
			fabric: 2,
			drop: (a) => moon(a) + 0.23,
			flare: 1.38,
			dye: "cce6de",
			pleats: 10,
			edge: "fff3dc",
		});
		cut({ fabric: 0, drop: moon, flare: 1.57, pleats: 10, edge: gold });
		cut({
			fabric: 2,
			drop: (a) => moon(a) - 0.61,
			flare: 1.71,
			pleats: 10,
			split: 0.72,
			bias: 0.1,
			edge: gold,
		});
		cut({
			fabric: 1,
			drop: (a) => moon(a) - 1.19 + 0.52 * sin(2 * a + 0.54),
			flare: 1.88,
			pleats: 10,
			split: 0.95,
			bias: 0.22,
			edge: gold,
		});
	}
	const geom = new T.BufferGeometry();
	geom.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
	geom.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
	geom.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
	geom.setIndex(idx);
	const skirts = new T.Mesh(
		geom,
		new T.MeshBasicMaterial({
			vertexColors: true,
			map: brocade(p),
			side: T.DoubleSide,
		}),
	);
	skirts.name = "Layered skirt";
	group.add(skirts);
	return group;
}
