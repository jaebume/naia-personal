import type { BufferAttribute, Mesh, Object3D } from "three";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
function rise(x: number, a: number, b: number) {
	const t = clamp((x - a) / (b - a));
	return t * t * (3 - 2 * t);
}
class DampedAngle {
	angle = 0;
	speed = 0;
	constructor(
		readonly frequency: number,
		readonly damping: number,
	) {}
	reset(x: number) {
		this.angle = x;
		this.speed = 0;
	}
	step(t: number, goal: number) {
		const f = this.frequency;
		this.speed +=
			(f * f * (goal - this.angle) - 2 * this.damping * f * this.speed) * t;
		this.angle += this.speed * t;
		return this.angle;
	}
}
// Bind each segment at its own root. The Pearl models share the original UV coordinates.
function bind(root: Object3D, key: string) {
	const mesh = root.getObjectByName(key) as Mesh;
	const pos = mesh.geometry.getAttribute("position") as BufferAttribute;
	const tex = mesh.geometry.getAttribute("uv");
	const side = key === "Silk" || key === "FigureSilk";
	const train = key === "Train" || key === "FigureTrain";
	const positions = pos.array as Float32Array;
	const base = positions.slice();
	const rows: number[] = [];
	for (let i = 0; i < pos.count; i++) {
		const x = 1254 * tex.getX(i);
		const y = 1254 * tex.getY(i);
		const ear = side
			? rise(y, 646, 693) *
				(1 - rise(y, 787, 815)) *
				(1 - rise(Math.abs(x - (x < 650 ? 481 : 814)), 26, 52))
			: 0;
		const cord = side
			? 0
			: rise(x, 129, 176) *
				(1 - rise(x, 344, 403)) *
				rise(y, 283, 424) *
				(1 - rise(y, 743, 830));
		const curl = side
			? rise(Math.abs(x - 650), 170, 234) * rise(y, 526, 806) * (1 - ear)
			: 0;
		const tail = train
			? rise(y, 180, 690) * (1 - rise(x, 380, 440)) * (1 - cord)
			: 0;
		if (Math.max(ear, cord, curl, tail) < 0.0001) continue;
		const d = Math.max(0, (y - 222) / 220);
		const h = Math.min(d, 1.47);
		rows.push(
			3 * i,
			(ear * (y - 646)) / 220,
			(cord * (y - 281)) / 220,
			(curl * (y - 501)) / 220,
			h * tail * (1 - 0.4 * rise(y, 902, 1180)),
			(d - h) * tail * (1 - 0.44 * rise(y, 902, 1180)),
			x < 650 ? -1 : 1,
		);
	}
	const table = new Float32Array(rows);
	return (s: number[], c: number[]) => {
		let peak = 0;
		for (let i = 0; i < table.length; i += 7) {
			const k = table[i];
			let x = 0;
			let y = 0;
			for (let j = 0; j < 5; j++) {
				const weight = table[i + 1 + j];
				x += weight * s[j];
				y += weight * c[j];
			}
			positions[k] = base[k] + x;
			positions[k + 1] = base[k + 1] + y;
			positions[k + 2] = base[k + 2] + x * 0.19 * table[i + 6];
			peak = Math.max(peak, Math.abs(positions[k] - base[k]));
		}
		pos.needsUpdate = true;
		return peak;
	};
}
export class PearlMotion {
	private readonly paint;
	private figurePaint?: ReturnType<typeof bind>;
	private longHair?: Object3D;
	private fringePaint?: ReturnType<typeof bind>;
	// Restore the bind pose before copying hair to a lazily built figure.
	// Otherwise the turn at the moment of zoom would be baked into the mesh.
	resetStrands() {
		const zero = [0, 0, 0, 0, 0];
		this.paint[0](zero, zero);
		this.paint[1](zero, zero);
	}
	fitFigure(root: Object3D) {
		this.longHair = root.getObjectByName("FigureTrain");
		if (root.getObjectByName("FigureSilk"))
			this.fringePaint = bind(root, "FigureSilk");
		if (this.longHair) this.figurePaint = bind(root, "FigureTrain");
	}
	private readonly filters = [
		[20, 0.28],
		[13, 0.36],
		[11, 0.58],
		[9, 0.49],
		[7, 0.56],
	].map(([f, d]) => new DampedAngle(f, d));
	private before = Number.NEGATIVE_INFINITY;
	private drive = 0;
	hair = 0;
	constructor(root: Object3D) {
		this.paint = ["Train", "Silk", "Diadem"].map((key) => bind(root, key));
	}
	step(ms: number, target: number, reduce: boolean) {
		if (reduce && this.hair === 0 && this.before === Number.NEGATIVE_INFINITY)
			return;
		if (reduce || ms - this.before > 280) {
			for (const f of this.filters) f.reset(target);
			this.before = ms;
			this.drive = target;
		}
		const dt = Math.max(0, ms - this.before) * 0.001;
		const n = Math.max(1, Math.ceil(dt * 144));
		const [ear, cord, curl, top, tip] = this.filters;
		for (let i = 1; i <= n; i++) {
			const goal = this.drive + ((target - this.drive) * i) / n;
			const h = dt / n;
			ear.step(h, goal);
			cord.step(h, goal);
			curl.step(h, goal);
			tip.step(h, top.step(h, goal));
		}
		this.drive = target;
		this.before = reduce ? Number.NEGATIVE_INFINITY : ms;
		const lag = (f: DampedAngle, g: number, l: number) =>
			l * Math.tanh((g * (f.angle - target)) / l);
		const a = [
			lag(ear, 1.38, 0.133),
			lag(cord, 0.46, 0.079),
			lag(curl, 0.3, 0.063),
			lag(top, 0.27, 0.07),
			lag(tip, 0.37, 0.106),
		];
		const s = a.map(Math.sin);
		const c = a.map((x) => 1 - Math.cos(x));
		this.hair =
			this.longHair?.visible && this.figurePaint
				? this.figurePaint(s, c)
				: this.paint[0](s, c);
		if (this.longHair?.visible && this.fringePaint) this.fringePaint(s, c);
		else this.paint[1](s, c);
		this.paint[2](s, c);
	}
}
