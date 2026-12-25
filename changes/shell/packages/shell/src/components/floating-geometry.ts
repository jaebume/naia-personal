export type Rect = { x: number; y: number; w: number; h: number };
export type Edge = "move" | "nw" | "ne" | "sw" | "se";
const clamp = (v: number, min: number, max: number) =>
	Math.max(min, Math.min(max, Math.round(v)));

export function parseChat(raw: string | null): Rect | null {
	try {
		const r = JSON.parse(raw ?? "null");
		if (
			!r ||
			![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
			r.w <= 0 ||
			r.h <= 0
		)
			return null;
		return { x: r.x, y: r.y, w: r.w, h: r.h };
	} catch {
		return null;
	}
}
function limits(width: number, height: number) {
	const top = Math.min(76, Math.max(0, height - 44)),
		left = Math.min(4, Math.floor(width / 4));
	const right = width - left,
		bottom = height - 4;
	return {
		top,
		left,
		right,
		bottom,
		minW: Math.min(320, right - left),
		minH: Math.min(240, bottom - top),
	};
}
export function fitChat(r: Rect, width: number, height: number): Rect {
	const { top, left, right, bottom, minW, minH } = limits(width, height);
	const w = clamp(r.w, minW, right - left),
		h = clamp(r.h, minH, bottom - top);
	return {
		x: clamp(r.x, left, right - w),
		y: clamp(r.y, top, bottom - h),
		w,
		h,
	};
}
export function adjustChat(
	r: Rect,
	edge: Edge,
	dx: number,
	dy: number,
	width: number,
	height: number,
): Rect {
	if (edge === "move")
		return fitChat({ ...r, x: r.x + dx, y: r.y + dy }, width, height);
	const { top, left, right, bottom, minW, minH } = limits(width, height);
	const west = edge.endsWith("w"),
		north = edge.startsWith("n");
	const x = west ? clamp(r.x + dx, left, r.x + r.w - minW) : r.x;
	const y = north ? clamp(r.y + dy, top, r.y + r.h - minH) : r.y;
	const x2 = west ? r.x + r.w : clamp(r.x + r.w + dx, r.x + minW, right);
	const y2 = north ? r.y + r.h : clamp(r.y + r.h + dy, r.y + minH, bottom);
	return { x, y, w: x2 - x, h: y2 - y };
}
