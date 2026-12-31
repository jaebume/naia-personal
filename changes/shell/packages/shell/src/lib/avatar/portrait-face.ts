import type { NvaManifest } from "../nva";
import type { EmotionName } from "../vrm/expression";
import { landmarks as g } from "./gnm-landmarks";
import { bustNames } from "./gnm-model";
import type { DrawRect } from "./nva-procedural-motion";

type Anchor = [x: number, y: number, rx: number, ry: number, angle: number];
interface Rig {
	name: string;
	width: number;
	height: number;
	left: Anchor;
	right: Anchor;
	lips: Anchor;
	skin: string;
	ink: string;
	lip: string;
	paint?: Paint;
}
// All eye measurements are local to the rotated anchors. X runs from
// the tear duct to the outer lashes for *both* eyes. The far eye in a
// three-quarter portrait must not inherit the near eye's silhouette.
type Contour = [
	start: number,
	inner: number,
	end: number,
	outer: number,
	upperInside: number,
	upperOutside: number,
	lowerInside: number,
	lowerOutside: number,
];
interface Paint {
	eyes: [Contour, Contour];
	blush: string;
	shadow: string;
	open: number;
	slant: number;
}
// Rig in decoded clip coordinates. Do not infer facial landmarks on arbitrary videos.
const rigs: Rig[] = [
	{
		name: "월필 · Moonbrush",
		width: 1086,
		height: 1448,
		left: [443, 159, 18, 9, 15],
		right: [491.5, 174.5, 11, 8, 17],
		lips: [465, 206, 15.8, 9, 13],
		skin: "#f5d4c1",
		ink: "#55201a",
		lip: "#883729",
	},
	{
		name: "달의 점술가 · Lunar Cards",
		width: 1024,
		height: 1536,
		left: [493, 212, 22, 10, 16],
		right: [550, 229, 13, 10, 16],
		lips: [517.5, 261.5, 17, 8, 17],
		skin: "#ffdece",
		ink: "#321529",
		lip: "#872535",
		paint: {
			eyes: [
				[-0.92, 0.05, 0.94, 0.05, -1.57, -1.6, 0.89, 1.22],
				[-0.85, 0.17, 0.71, -0.22, -1.24, -1.25, 0.98, 1.14],
			],
			blush: "#e98879",
			shadow: "#b8515a",
			open: 0.62,
			slant: 0.055,
		},
	},
	{
		name: "장미낫 · Rose Arc",
		width: 1055,
		height: 1491,
		left: [482, 466, 11.7, 8, -32],
		right: [521, 438, 16, 8, -30],
		lips: [516.5, 479, 12, 5, -32],
		skin: "#f9e7df",
		ink: "#501929",
		lip: "#8b3846",
		paint: {
			eyes: [
				[-0.8, 0.04, 0.86, 0.14, -1.29, -1.46, 1.17, 1.05],
				[-0.91, 0.18, 0.99, 0.03, -1.34, -1.51, 1.27, 1.31],
			],
			blush: "#ee968e",
			shadow: "#a34955",
			open: 0.63,
			slant: -0.025,
		},
	},
	{
		name: "홍련 · Scarlet Reaper",
		width: 900,
		height: 1050,
		left: [458, 179.5, 11, 5, 18],
		right: [493, 193, 8.3, 6, 23],
		lips: [466.7, 209.4, 9.5, 4.5, 26],
		skin: "#fae6de",
		ink: "#3b1721",
		lip: "#732635",
		paint: {
			eyes: [
				[-0.59, -0.18, 1.02, -0.17, -1.28, -0.83, 1.24, 1.26],
				[-0.65, -0.13, 0.92, -0.16, -1.22, -1.04, 1.16, 1.3],
			],
			blush: "#d87979",
			shadow: "#903b52",
			open: 0.57,
			slant: 0.074,
		},
	},
	{
		name: "설고 · Snow Drum",
		width: 859,
		height: 1104,
		left: [344, 267, 16, 18, -23],
		right: [401.5, 247, 18, 17.5, -22],
		lips: [386.5, 291, 17.9, 14, -22],
		skin: "#fceedd",
		ink: "#562734",
		lip: "#9b4c4a",
		paint: {
			eyes: [
				[-0.74, -0.06, 0.92, 0.03, -1.12, -1.32, 1.34, 1.16],
				[-0.94, -0.22, 0.67, -0.07, -1.11, -1.43, 1.48, 1.23],
			],
			blush: "#ff9a85",
			shadow: "#ba7465",
			open: 0.92,
			slant: 0,
		},
	},
];
export const moonbrush3D = "월필 3D · Moonbrush";
for (const [name, id] of bustNames) {
	const source = id.replace(/3D$/, "");
	const base = rigs.find(
		(r) => r.name.split(" · ")[1]?.replaceAll(" ", "") === source,
	);
	rigs.push({ ...(base ?? rigs[0]), name });
}
export function portraitRig(m: NvaManifest) {
	if (
		// Canonical speech always owns a bundle that supplies its own atlas.
		"speech_motion" in m ||
		m.animations.idle?.clip !== "clips/portrait.webm" ||
		m.animations.talking?.clip !== m.animations.idle.clip
	)
		return;
	return rigs.find(
		(r) =>
			r.name === m.meta?.name &&
			r.width === m.canvas.width &&
			r.height === m.canvas.height,
	);
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));
export function blinkAt(ms: number) {
	if (ms < 0 || ms >= 208) return 0;
	return clamp(Math.min(ms / 72, (208 - ms) / 104));
}
export function jawTarget(speaking: boolean, level: number | null, ms: number) {
	if (!speaking) return 0;
	if (level !== null && Number.isFinite(level)) return Math.sqrt(clamp(level));
	return clamp(0.42 + 0.33 * Math.sin(ms * 0.029) + 0.2 * Math.sin(ms * 0.051));
}

type Ctx = CanvasRenderingContext2D;
function local(c: Ctx, [x, y, rx, ry, deg]: Anchor) {
	c.save();
	c.translate(x, y);
	c.rotate((deg * Math.PI) / 180);
	c.scale(rx, ry);
}
// Soft edge for the junction with painted skin.
function wash(
	c: Ctx,
	x: number,
	y: number,
	w: number,
	h: number,
	color: string,
	edge = 0.74,
) {
	c.save();
	c.translate(x, y);
	c.scale(w, h);
	const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
	g.addColorStop(0, color);
	g.addColorStop(edge, color);
	g.addColorStop(1, `${color}00`);
	c.fillStyle = g;
	c.fillRect(-1, -1, 2, 2);
	c.restore();
}
// Keep the illustrated iris and fringe. Only the portion covered by each
// eyelid is painted, with a tapered edge instead of a circular skin patch.
function paintedEye(
	c: Ctx,
	r: Rig,
	paint: Paint,
	side: number,
	closed: number,
	smile: number,
	tilt: number,
	wide: number,
) {
	const [x0, y0, x3, y3, u1, u2, l1, l2] = paint.eyes[side < 0 ? 0 : 1];
	const span = x3 - x0;
	const x1 = x0 + span * 0.16;
	const x2 = x3 - span * 0.14;
	const snow = r.width === 859;
	const h = snow ? 0.19 : 0.31;
	const tint = paint.shadow;
	if (smile > 0) {
		c.save();
		c.globalAlpha = smile * 0.53;
		wash(c, 0.09, 1.27, 1.01, 0.57, paint.blush, 0.02);
		c.restore();
	}
	if (wide > 0.01) {
		c.save();
		c.globalAlpha = 0.88 * wide * (1 - closed);
		wash(c, -0.21, -0.15, 0.16, 0.2, "#fffaf2", 0.54);
		wash(c, 0.11, 0.36, 0.09, 0.13, "#ffe2d5", 0.4);
		c.restore();
	}
	if (closed < 0.01 && Math.abs(tilt) < 0.01) return;
	const amount = clamp(closed * 3.6 + Math.abs(tilt) * 0.9);
	const end = 0.1 - smile * 0.055;
	const curve = 0.44 - 0.75 * smile;
	const inner = y0 + closed * (end - y0) - 0.42 * tilt;
	const outer = y3 + closed * (end - 0.13 - y3) + 0.49 * tilt;
	const top1 = u1 + h + closed * (curve - u1 - h) - tilt;
	const top2 = u2 + h + closed * (curve - 0.04 - u2 - h) + tilt;
	const edge = h * (1 - 0.15 * closed);
	c.save();
	c.globalAlpha = amount;
	// Leave the outer corner of the original lash visible where it
	// meets a hair strand. The lower lid comes up late in the blink.
	const lower = clamp((closed - 0.37) / 0.63);
	const center = (x0 + x3) * 0.5;
	const veil = (y: number) => {
		c.save();
		c.clip();
		wash(c, center, y, span * 0.5 + 0.35, 1.34, r.skin, 0.7);
		c.globalAlpha *= 0.27;
		wash(c, center, -0.75, span * 0.5 + 0.1, 0.76, tint, 0.06);
		c.restore();
	};
	c.beginPath();
	c.moveTo(x0 - 0.25, y0 - 0.13);
	c.bezierCurveTo(
		x1 - 0.18,
		u1 - 0.53,
		x2 + 0.16,
		u2 - 0.45,
		x3 + 0.3,
		y3 - 0.21,
	);
	c.lineTo(x3 + 0.04, outer);
	c.bezierCurveTo(x2, top2, x1, top1, x0, inner);
	c.closePath();
	veil(-0.11);
	if (lower > 0) {
		c.save();
		c.globalAlpha = clamp(lower * 2.3);
		c.beginPath();
		c.moveTo(x0 - 0.24, y0 - 0.11);
		c.bezierCurveTo(
			x1 - 0.1,
			l1 + 0.65,
			x2 + 0.1,
			l2 + 0.66,
			x3 + 0.2,
			y3 + 0.04,
		);
		c.lineTo(x3 + 0.04, outer);
		const b1 = l1 + (top1 - l1) * lower;
		const b2 = l2 + (top2 - l2) * lower;
		c.bezierCurveTo(x2, b2, x1, b1, x0, inner);
		c.closePath();
		veil(0.04);
		c.restore();
	}
	if (lower > 0.63) {
		c.save();
		c.globalAlpha = clamp((lower - 0.63) / 0.37) * 0.51;
		wash(c, center, 0.31, span * 0.5 + 0.36, 1.18, r.skin, 0.62);
		c.globalAlpha *= 0.49;
		wash(c, center, 0.91, span * 0.48, 0.62, paint.blush, 0.01);
		c.restore();
	}
	// Thin lid crease, lash band and individual tapered outer lashes.
	c.lineWidth = 0.048;
	c.strokeStyle = `${tint}50`;
	c.beginPath();
	c.moveTo(x0 + 0.16, inner - 0.21);
	c.bezierCurveTo(
		x1 + 0.16,
		top1 - 0.43,
		x2 - 0.07,
		top2 - 0.39,
		x3 - 0.11,
		outer - 0.25,
	);
	c.stroke();
	const lash = c.createLinearGradient(x0, 0, x3, 0);
	lash.addColorStop(0, tint);
	lash.addColorStop(0.29, r.ink);
	lash.addColorStop(0.83, r.ink);
	lash.addColorStop(1, tint);
	c.fillStyle = lash;
	c.beginPath();
	c.moveTo(x0, inner);
	c.bezierCurveTo(
		x1,
		top1 - edge * 0.25,
		x2,
		top2 - edge * 0.49,
		x3,
		outer - edge * 0.17,
	);
	c.quadraticCurveTo(x3 + 0.1, outer - 0.08, x3 + 0.21, outer - 0.24);
	c.quadraticCurveTo(x3 + 0.12, outer + 0.1, x3 - 0.09, outer + edge * 0.72);
	c.bezierCurveTo(
		x2 - 0.1,
		top2 + edge * 0.54,
		x1,
		top1 + edge * 0.49,
		x0,
		inner,
	);
	c.fill();
	c.beginPath();
	c.moveTo(x3 - 0.18, outer + edge * 0.52);
	c.quadraticCurveTo(x3 + 0.08, outer + edge * 0.41, x3 + 0.18, outer + 0.02);
	c.quadraticCurveTo(x3 + 0.12, outer + 0.19, x3 - 0.21, outer + edge * 0.8);
	c.fill();
	c.restore();
}
function paintedLips(
	c: Ctx,
	r: Rig,
	paint: Paint,
	jaw: number,
	smile: number,
	round: number,
	t: number,
) {
	const snow = r.width === 859;
	// Three of these portraits have delicate, almost closed painted lips.
	// Expose the original at rest; Snow Drum's original mouth is fully open.
	const delta = Math.abs(smile - moods.neutral[0]);
	const weight = snow ? 1 : clamp(4.8 * jaw + 5 * delta + round);
	if (weight < 0.005) return;
	c.save();
	c.globalAlpha = weight;
	wash(c, 0, snow ? 0.17 : 0.035, 1.32, snow ? 1.36 : 1.09, r.skin, 0.81);
	c.scale(1, r.lips[2] / r.lips[3]);
	const open = jaw * paint.open;
	const vowel = clamp(round + jaw * (0.24 + 0.18 * Math.sin(t * 0.018)));
	const width =
		(snow ? 0.76 : 0.82) +
		smile * 0.15 -
		(1 - g.ou[4] / g.neutral[4]) * vowel * 1.6 -
		0.15 * round;
	const corner = (snow ? -0.3 : -0.23) * smile + 0.25 * open * vowel;
	const top = -0.32 * open;
	const bottom = (snow ? 0.75 : 0.84) * open;
	const slant = paint.slant;
	c.scale(width, 1);
	// Airbrushed upper and lower lip retain the character's palette.
	c.save();
	c.globalAlpha *= snow ? 0.17 : 0.5;
	wash(c, 0.05, top, 0.77, 0.21, paint.blush, 0.15);
	wash(c, 0, bottom + 0.07, 0.64, 0.14, paint.blush, 0.13);
	c.restore();
	c.beginPath();
	c.moveTo(-1, corner - slant);
	c.bezierCurveTo(
		-0.69,
		top - 0.015 - slant,
		-0.34,
		top - 0.04,
		0.06,
		top - 0.008,
	);
	c.bezierCurveTo(0.39, top - 0.017, 0.69, top + slant, 1, corner + slant);
	const shade = c.createLinearGradient(-1, 0, 1, 0);
	shade.addColorStop(0, r.ink);
	shade.addColorStop(0.45, paint.shadow);
	shade.addColorStop(1, r.ink);
	c.strokeStyle = shade;
	c.lineWidth = snow ? 0.077 : 0.084;
	c.lineCap = "round";
	if (open > 0.04) {
		const edge = snow ? 1.1 : 0.66;
		c.bezierCurveTo(
			edge,
			bottom * 1.31 + slant,
			-edge,
			bottom * 1.31 - slant,
			-1,
			corner - slant,
		);
		c.closePath();
		const cavity = c.createLinearGradient(0, top, 0, bottom + 0.05);
		cavity.addColorStop(0, snow ? "#a65d60" : r.ink);
		cavity.addColorStop(0.48, r.lip);
		cavity.addColorStop(1, paint.blush);
		c.fillStyle = cavity;
		c.fill();
		c.lineWidth = snow ? 0.064 : 0.052;
		c.strokeStyle = r.lip;
		c.stroke();
		c.save();
		c.clip();
		c.fillStyle = snow ? "#eab5a8" : "#ea8e89";
		c.beginPath();
		c.ellipse(
			0,
			bottom,
			snow ? 0.93 : 0.74,
			open * (snow ? 0.72 : 0.46),
			0,
			0,
			Math.PI * 2,
		);
		c.fill();
		if (round < 0.7 && open > 0.1) {
			c.fillStyle = "#ffefe3";
			c.globalAlpha *= clamp((open - 0.1) * 8);
			c.beginPath();
			c.ellipse(
				0,
				top + 0.025 * open,
				0.81,
				Math.min(0.18, open * 0.33),
				slant,
				0,
				Math.PI * 2,
			);
			c.fill();
		}
		c.restore();
	} else c.stroke();
	if (!snow) {
		c.globalAlpha *= 0.67;
		wash(c, -0.09, bottom + 0.082, 0.27, 0.056, "#fffbec", 0.36);
	}
	c.restore();
}
function eye(
	c: Ctx,
	a: Anchor,
	r: Rig,
	side: number,
	closed: number,
	smile: number,
	tilt: number,
	wide: number,
) {
	local(c, a);
	c.scale(side, 1);
	if (r.paint) {
		paintedEye(c, r, r.paint, side, closed, smile, tilt, wide);
		c.restore();
		return;
	}
	if (smile > 0) {
		c.save();
		c.globalAlpha = smile * 0.44;
		wash(c, 0.16, 1.33, 1, 0.55, "#fa776d", 0.05);
		c.restore();
	}
	if (wide > 0) {
		c.save();
		c.globalAlpha = wide * (1 - closed);
		wash(c, -0.14, -0.1, 0.18, 0.24, "#fffafa", 0.48);
		c.restore();
	}
	if (closed > 0.01 || Math.abs(tilt) > 0.01) {
		const depth = closed * 1.24 - 0.86;
		const arc = 0.42 - 1.02 * smile;
		c.save();
		c.beginPath();
		c.moveTo(-1.45, -1.55);
		c.lineTo(-1.45, depth - tilt);
		c.quadraticCurveTo(0, depth + arc, 1.45, depth + tilt);
		c.lineTo(1.45, -1.55);
		c.closePath();
		c.clip();
		wash(c, 0, 0, 1.33, 1.38, r.skin, 0.82);
		c.restore();
		if (closed > 0.55) {
			c.save();
			c.globalAlpha = clamp((closed - 0.55) / 0.4);
			wash(c, 0, 0, 1.34, 1.38, r.skin, 0.82);
			c.restore();
		}
		c.save();
		c.globalAlpha = clamp(5 * closed + Math.abs(tilt) * 3);
		const y = depth - 0.15 * closed;
		c.save();
		c.globalAlpha *= 0.29;
		c.strokeStyle = r.lip;
		c.lineWidth = 0.06;
		c.beginPath();
		c.moveTo(-0.68, y - tilt - 0.27);
		c.quadraticCurveTo(0, y + arc - 0.52, 0.72, y + tilt - 0.27);
		c.stroke();
		c.restore();
		c.fillStyle = r.ink;
		c.beginPath();
		c.moveTo(-0.92, y - tilt);
		c.quadraticCurveTo(0, y + arc, 1.12, y + tilt - 0.19);
		c.lineTo(0.91, y + tilt + 0.04);
		c.lineTo(1.07, y + tilt + 0.03);
		c.quadraticCurveTo(0.23, y + arc + 0.36, -0.92, y - tilt);
		c.fill();
		c.restore();
	}
	c.restore();
}
function lips(
	c: Ctx,
	r: Rig,
	jaw: number,
	smile: number,
	round: number,
	t: number,
) {
	local(c, r.lips);
	if (r.paint) {
		paintedLips(c, r, r.paint, jaw, smile, round, t);
		c.restore();
		return;
	}
	const ratio = r.lips[2] / r.lips[3];
	wash(c, 0, 0.21, 1.4, 1.39, r.skin, 0.8);
	c.scale(1, ratio);
	const open = jaw * 0.62;
	const vowel = clamp(round + 0.26 * jaw * (1 + Math.sin(t * 0.018)));
	const width =
		0.79 +
		smile * 0.14 -
		(1 - g.ou[4] / g.neutral[4]) * 1.58 * vowel -
		0.2 * round;
	const corner = -0.26 * smile + 0.26 * open * vowel;
	const top = -0.38 * open;
	const bottom = 0.89 * open;
	c.scale(width, 1);
	c.lineCap = "round";
	c.lineWidth = 0.094;
	c.strokeStyle = r.lip;
	c.beginPath();
	c.moveTo(-1, corner);
	c.bezierCurveTo(-0.55, top, 0.54, top, 1, corner);
	if (open > 0.035) {
		c.bezierCurveTo(0.65, bottom * 1.32, -0.56, bottom * 1.32, -1, corner);
		c.closePath();
		c.fillStyle = r.lip;
		c.fill();
		c.save();
		c.clip();
		c.fillStyle = "#ee8e85";
		c.beginPath();
		c.ellipse(0.03, bottom, 0.68, open * 0.48, 0, 0, Math.PI * 2);
		c.fill();
		if (round < 0.7) {
			c.fillStyle = "#fff6ea";
			c.beginPath();
			c.ellipse(
				0,
				top + 0.08 * open,
				0.9,
				Math.min(0.165, open * 0.38),
				0,
				0,
				Math.PI * 2,
			);
			c.fill();
		}
		c.restore();
	} else c.stroke();
	c.restore();
}
// Retarget the measured GNM movements to each portrait's painted neutral pose.
function closureOf(k: EmotionName) {
	const aperture = (q: readonly number[]) => q[0] + q[1];
	return clamp(
		(aperture(g.neutral) - aperture(g[k])) /
			(aperture(g.neutral) - aperture(g.blink)),
	);
}
const lipLift = (g.happy[5] - g.neutral[5]) / g.neutral[4];
const surprise = (g.surprised[6] - g.neutral[6]) / (g.aa[6] - g.neutral[6]);
const moods: Record<EmotionName, number[]> = {
	neutral: [0.47, 0, 0, 0],
	happy: [clamp(0.47 + 5.4 * lipLift), clamp(closureOf("happy") * 4), 0, 0],
	sad: [-0.85, closureOf("sad"), (g.neutral[2] - g.sad[2]) * 0.4, 0],
	angry: [
		-0.42,
		closureOf("angry") * 0.62,
		(g.angry[3] - g.neutral[3]) * 0.35,
		0,
	],
	surprised: [0, 0, 0, clamp(1.32 * surprise)],
	think: [
		-0.05,
		closureOf("think"),
		0.08,
		clamp((g.think[6] - g.neutral[6]) / 8),
	],
};
export class PortraitFace {
	private blink = performance.now() + 1450 + Math.random() * 1800;
	private last = 0;
	private happySince: number | null = null;
	private jaw = 0;
	private mood = [...moods.neutral];
	speaking = false;
	constructor(private r: Rig) {}
	draw(
		c: Ctx,
		rect: DrawRect,
		t: number,
		emotion: EmotionName,
		level: number | null,
	) {
		const dt = Math.min(100, Math.max(1, t - this.last));
		this.last = t;
		if (t - this.blink > 208) this.blink = t + 2400 + Math.random() * 3300;
		const blink = blinkAt(t - this.blink);
		const target = moods[emotion] ?? moods.neutral;
		if (emotion === "happy") this.happySince ??= t;
		else this.happySince = null;
		// Smile with closed eyes briefly, then reopen them during a long answer.
		const relax = this.happySince !== null && t - this.happySince > 950;
		for (let i = 0; i < 4; i++)
			this.mood[i] +=
				((i === 1 && relax ? closureOf("happy") * 0.53 : target[i]) -
					this.mood[i]) *
				(1 - Math.exp(-dt / 88));
		const [smile, narrow, tilt, round] = this.mood;
		const next = jawTarget(this.speaking, level, t);
		this.jaw = this.speaking
			? this.jaw +
				(next - this.jaw) * (1 - Math.exp(-dt / (next > this.jaw ? 26 : 46)))
			: 0;
		const r = this.r;
		c.save();
		c.translate(rect.dx, rect.dy);
		c.scale(rect.dw / r.width, rect.dh / r.height);
		const closure = blink + (1 - blink) * narrow;
		for (const side of [-1, 1])
			eye(
				c,
				side < 0 ? r.left : r.right,
				r,
				side,
				closure,
				clamp(2 * smile - 1),
				tilt * (1 - blink),
				round,
			);
		lips(
			c,
			r,
			Math.max(this.jaw, round > 0.65 && !this.speaking ? 0.51 * round : 0),
			smile,
			round,
			t,
		);
		c.restore();
	}
}
