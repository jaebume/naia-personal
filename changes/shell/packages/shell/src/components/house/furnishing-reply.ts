type Rect = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;
const margin = 9;
const clamp = (n: number, low: number, high: number) =>
	Math.max(low, Math.min(n, high));

// The nearest free position must be at the preferred coordinate, the room
// edge or the edge of an obstacle. All coordinates here are viewport pixels.
export function placeReply(
	room: Rect,
	piece: Rect,
	{ width, height }: Pick<DOMRectReadOnly, "width" | "height">,
	controls: Rect[],
) {
	const minX = room.left + margin,
		maxX = room.right - margin - width;
	const minY = room.top + margin,
		maxY = room.bottom - margin - height;
	if (!width || !height || maxX < minX || maxY < minY) return null;
	const center = (piece.left + piece.right) / 2;
	const aimX = center - width / 2,
		aimY = piece.top - margin - height;
	const xs = new Set([minX, maxX, clamp(aimX, minX, maxX)]);
	const ys = new Set([minY, maxY, clamp(aimY, minY, maxY)]);
	for (const r of [piece, ...controls]) {
		xs.add(clamp(r.left - margin - width, minX, maxX));
		xs.add(clamp(r.right + margin, minX, maxX));
		ys.add(clamp(r.top - margin - height, minY, maxY));
		ys.add(clamp(r.bottom + margin, minY, maxY));
	}
	let best: { x: number; y: number } | null = null,
		score = Infinity;
	for (const x of xs) {
		const spans = (r: Rect) =>
			r.left < x + width + margin - 0.01 && r.right > x - margin + 0.01;
		const obstacles = controls.filter(spans);
		for (const y of ys) {
			const covers = (r: Rect) =>
				r.top < y + height + margin - 0.01 && r.bottom > y - margin + 0.01;
			const cost =
				(x - aimX) ** 2 +
				(y - aimY) ** 2 +
				(spans(piece) && covers(piece) ? 1e9 : 0);
			if (cost >= score || obstacles.some(covers)) continue;
			best = { x, y };
			score = cost;
		}
	}
	if (!best) return null;
	const { x, y } = best;
	const aligned = center >= x - 8 && center <= x + width + 8;
	const tail =
		aligned && Math.abs(y - aimY) < 12
			? "down"
			: aligned && Math.abs(y - piece.bottom - margin) < 12
				? "up"
				: "none";
	return {
		left: x - room.left,
		top: y - room.top,
		tail,
		tip: clamp(center - x, 14, width - 14),
	};
}

const protectedUI = [
	".house-top",
	".house-options",
	".house-idea",
	".house-dock",
	".house-side",
	".house-seat",
	".house-status",
	".house-hover",
	".nh-panel",
	".nh-warning",
].join(",");

// Listen only for the lifetime of a reply. The SVG animates inside its fixed
// button, so following the button does not require a frame loop.
export function trackReply(node: HTMLOutputElement) {
	const room = node.closest<HTMLElement>(".house-room");
	const source = room?.querySelector<HTMLElement>(".nh-piece[data-reacting]");
	if (!room || !source) return;
	let controls: Element[] = [];
	const position = () => {
		const boxes: DOMRect[] = [];
		for (const c of controls) {
			const rect = c.getBoundingClientRect();
			if (
				rect.width &&
				rect.height &&
				getComputedStyle(c).visibility === "visible"
			)
				boxes.push(rect);
		}
		const point = placeReply(
			room.getBoundingClientRect(),
			source.getBoundingClientRect(),
			node.getBoundingClientRect(),
			boxes,
		);
		node.toggleAttribute("data-shelved", !point);
		if (!point) return;
		node.style.left = point.left + "px";
		node.style.top = point.top + "px";
		node.dataset.tail = point.tail;
		node.style.setProperty("--nh-tip", point.tip + "px");
	};
	const resize =
		typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
	const bind = () => {
		controls = Array.from(room.querySelectorAll(protectedUI));
		resize?.disconnect();
		for (const el of [room, node, source, ...controls]) resize?.observe(el);
		position();
	};
	const changes = new MutationObserver((records) => {
		for (const record of records) {
			for (const child of [...record.addedNodes, ...record.removedNodes]) {
				if (
					child instanceof Element &&
					(child.matches(protectedUI) || child.querySelector(protectedUI))
				) {
					bind();
					return;
				}
			}
		}
	});
	bind();
	changes.observe(room, { childList: true, subtree: true });
	return () => {
		changes.disconnect();
		resize?.disconnect();
	};
}
