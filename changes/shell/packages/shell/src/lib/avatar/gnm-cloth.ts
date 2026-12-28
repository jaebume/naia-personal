// Local couture for the verified GNM models. A seam is one circumference
// of the cloth. The motifs follow the UVs as the panels turn and fold.
import * as T from "three";

const { sin, cos, PI, pow } = Math;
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
		if (p.stars) {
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
		dye.addColorStop(0, `#${p.ink}`);
		dye.addColorStop(0.28, `#${k === 0 ? p.silk : p.ink}`);
		dye.addColorStop(0.72, `#${k === 0 ? p.light : k === 1 ? p.silk : p.sash}`);
		dye.addColorStop(1, `#${k === 0 ? p.silk : p.ink}`);
		if (k === 2 && p.snow) {
			dye.addColorStop(0.64, "#eff4ff");
			dye.addColorStop(0.94, "#bacbf9");
		}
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
		for (let i = 0; i < 8; i++) {
			c.save();
			c.translate(64 + 128 * i, 254);
			c.globalAlpha = 0.78;
			c.fillStyle = thread;
			if (k === 1 && i % 2 === 0) {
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
		c.globalAlpha = 0.9;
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
	}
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
	const short = p.snow || p.red;
	// From the waist to a scalloped, lifted hem. The cut-away upper layer
	// frames the front panel. Each pleat casts a soft shadow on its neighbour.
	function panel(
		layer: number,
		start: number,
		end: number,
		sections: number,
		rows: number,
	) {
		const offset = pts.length / 3;
		const over = layer === 1;
		const lining = layer === 2;
		for (let j = 0; j <= rows; j++) {
			const v = j / rows;
			for (let i = 0; i <= sections; i++) {
				const u = i / sections;
				const angle = start + (end - start) * u;
				const weight = sin(PI * u);
				const wrap = over ? (0.11 + 0.69 * pow(v, 0.76)) * (1 - 2 * u) : 0;
				const a =
					angle +
					wrap +
					0.09 * v * sin(3 * angle + 2 * v) +
					0.035 * sin(PI * v);
				const front = cos(a);
				const side = sin(a);
				const bias = 0.5 - 0.5 * front;
				const wave =
					sin(10 * a + 0.38 + v) +
					0.33 * cos(16 * a - 1.6 * v) +
					0.18 * sin(21 * a);
				const lift = (p.red ? 0.124 : 0.105) * wave + 0.225 * sin(3 * a + 0.28);
				const length =
					(short ? (p.snow ? 3.5 : 3.97) : 5.04) + (short ? 0.91 : 0.68) * bias;
				const hem = over
					? (p.snow ? 3.07 : p.red ? 3.04 : 3.63) +
						(p.snow ? 1.21 : p.red ? 2.68 : 2.21) * weight +
						0.45 * sin(a) * sin(a * 2)
					: length + (lining ? 0.18 : 0);
				const d = (hem + lift) * v;
				const q = d / (short ? 4.1 : 5.65);
				const drape =
					0.31 * sin(PI * q) +
					(p.snow ? 1.48 : p.red ? 1.35 : 1.51) * q +
					0.28 * q * q;
				const folds = (0.045 + 0.107 * q) * wave;
				const width =
					0.734 + drape + folds + (over ? 0.096 : lining ? -0.09 : 0);
				const depth =
					0.51 +
					0.57 * drape +
					0.79 * folds +
					(over ? 0.13 : lining ? -0.09 : 0);
				const x =
					side * width +
					(p.stars ? -0.46 : 0.31) * q * q +
					0.06 * sin(3 * v) * q;
				const y = -2.54 - d;
				const z = front * depth - 0.14 * q;
				pts.push(x, y, z);
				const light =
					0.87 +
					0.1 * front -
					0.12 * side +
					0.22 * sin(a * 10 + v - 0.87) +
					0.047 * wave +
					0.05 * cos(a * 19 - v);
				const glint = pow(Math.max(0, cos(a * 10 + v + 2.8)), 7) * 0.18;
				const tone = Math.max(
					0.24,
					(light + glint) * (1 - 0.24 * pow(1 - v, 5)) * (lining ? 0.86 : 1),
				);
				rgb.push(tone, tone, tone * 1.03);
				uv.push(
					(over ? 1.25 : 1) * u + 0.0625,
					1 - (layer * 341 + 2 + v * 336) / 1024,
				);
				if (j && i) {
					const m = offset + j * (sections + 1) + i;
					idx.push(
						m - sections - 2,
						m - 1,
						m,
						m - sections - 2,
						m,
						m - sections - 1,
					);
				}
			}
		}
	}
	panel(0, 0, TAU, 112, 25);
	panel(2, 0, TAU, 96, 16);
	panel(1, 0, TAU, 112, 23);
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
