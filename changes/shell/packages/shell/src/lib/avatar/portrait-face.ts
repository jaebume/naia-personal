import type { NvaManifest } from "../nva";
import type { EmotionName } from "../vrm/expression";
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
	},
];
export function portraitRig(m: NvaManifest) {
	if (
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
	g.addColorStop(1, color + "00");
	c.fillStyle = g;
	c.fillRect(-1, -1, 2, 2);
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
	const snow = r.width === 859;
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
		// Keep the fringe above the eyelids, particularly on Snow Drum.
		if (snow) {
			c.beginPath();
			c.moveTo(-1.09, 1.24);
			c.lineTo(-1.09, -0.36);
			c.quadraticCurveTo(-0.62, -1.19, 0.28, -1.07);
			c.quadraticCurveTo(1.08, -0.65, 1.05, 0.45);
			c.lineTo(1, 1.27);
			c.closePath();
			c.clip();
		}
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
		c.quadraticCurveTo(0.23, y + arc + (snow ? 0.24 : 0.36), -0.92, y - tilt);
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
	const ratio = r.lips[2] / r.lips[3];
	wash(c, 0, 0.21, 1.4, 1.39, r.skin, 0.8);
	c.scale(1, ratio);
	const open = jaw * 0.62;
	const vowel = clamp(round + 0.26 * jaw * (1 + Math.sin(t * 0.018)));
	const width = 0.79 + smile * 0.14 - 0.27 * vowel - 0.2 * round;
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
// smile, narrowing, outer lid slope, rounding
const moods: Record<EmotionName, number[]> = {
	neutral: [0.47, 0, 0, 0],
	happy: [1, 1, 0, 0],
	sad: [-0.85, 0.25, 0.29, 0],
	angry: [-0.42, 0.28, -0.38, 0],
	surprised: [0, 0, 0, 1],
	think: [-0.05, 0.33, 0, 0.35],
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
				((i === 1 && relax ? 0 : target[i]) - this.mood[i]) *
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
