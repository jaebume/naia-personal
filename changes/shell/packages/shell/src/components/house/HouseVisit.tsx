import { useLayoutEffect, useRef } from "react";
import type { Kind } from "./Furnishings";
import "./visit.css";

const reactions: Partial<Record<Kind, [string, string]>> = {
	books: ["read", "📖 한 장 더…"],
	desk: ["read", "✎ 잠깐 메모"],
	tea: ["sip", "🍵 호로록"],
	treats: ["sip", "한 입 냠냠"],
	pine: ["flower", "🌿 새잎이 났네"],
	peony: ["flower", "✿ 향긋해"],
	tulips: ["flower", "✿ 활짝 폈네"],
	jar: ["flower", "✿ 매화 향기"],
	cat: ["pet", "♡ 쓰담쓰담"],
	rabbit: ["pet", "♡ 쫑긋쫑긋"],
	finch: ["pet", "♪ 짹짹"],
};

const center = (r: DOMRect) => r.left + r.width / 2;
const clamp = (n: number, lo: number, hi: number) =>
	Math.max(lo, Math.min(hi, n));

function startVisit(stage: HTMLElement, room: HTMLElement, turn: number) {
	const area = room.getBoundingClientRect();
	const floor = stage.getBoundingClientRect();
	if (area.width < 640 || area.height < 480 || floor.height < 320) return;
	const seats = Array.from(stage.querySelectorAll<HTMLElement>(".house-seat"));
	const pieces = Array.from(
		room.querySelectorAll<HTMLElement>(".nh-visit .nh-piece[data-piece]"),
	).flatMap((piece) => {
		const reaction = reactions[piece.dataset.piece as Kind];
		const box = piece.getBoundingClientRect();
		return reaction &&
			box.width &&
			box.height &&
			center(box) >= area.left &&
			center(box) <= area.right &&
			box.bottom > area.top &&
			box.top < area.bottom
			? [{ piece, box, reaction }]
			: [];
	});

	for (let offset = 0; offset < seats.length; offset++) {
		const index = (turn + offset) % seats.length;
		const seat = seats[index];
		if (
			!seat.matches("[data-resting]:not(.busy, [data-pet-smile], :hover)") ||
			seat.querySelector(
				":focus-visible, .house-status, [data-video-avatar-status]",
			)
		)
			continue;
		const r = seat.getBoundingClientRect();
		if (r.width < 140 || r.height < 145) continue;

		// Scale and translation share the same easing. Even at full stride
		// the seat stays inside its lane plus any empty space at the ends.
		const left = index ? r.left : area.left + 12;
		const right = index + 1 < seats.length ? r.right : area.right - 12;
		const stride = Math.min(105, area.width * 0.1);
		const inset = r.width * 0.08;
		const options = pieces.flatMap(({ piece, box, reaction }) => {
			const dx = center(box) - center(r);
			const dy = box.top + box.height * 0.65 - (r.bottom - 36);
			const distance = Math.hypot(dx, dy);
			if (distance > Math.min(480, area.width * 0.41)) return [];
			const x = clamp(
				dx * 0.65,
				Math.max(-stride, left - r.left - inset),
				Math.min(stride, right - r.right + inset),
			);
			const y = clamp(dy * 0.45, -36, Math.min(8, floor.bottom + 8 - r.bottom));
			if (Math.hypot(x, y) < 10) return [];
			return [{ piece, reaction, x, y, score: distance + Math.random() * 100 }];
		});
		const target = options.sort((a, b) => a.score - b.score)[0];
		if (!target) continue;
		const { piece, reaction, x, y } = target;
		seat.style.setProperty("--visit-x", x + "px");
		seat.style.setProperty("--visit-y", y + "px");
		seat.dataset.visit = reaction[0];
		seat.dataset.visitNote = reaction[1];
		piece.dataset.visited = "";
		return {
			next: index + 1,
			stop() {
				delete piece.dataset.visited;
				delete seat.dataset.visit;
				delete seat.dataset.visitNote;
				seat.style.removeProperty("--visit-x");
				seat.style.removeProperty("--visit-y");
			},
		};
	}
}

export function useHouseVisit(members: readonly string[], enabled: boolean) {
	const root = useRef<HTMLDivElement>(null);
	const turn = useRef(0);
	useLayoutEffect(() => {
		const room = root.current;
		const stage = room?.querySelector<HTMLElement>(".house-stage");
		if (!room || !stage || !enabled || !members.length ||
			typeof ResizeObserver === "undefined" || !window.matchMedia) return;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
		let visit: ReturnType<typeof startVisit>;
		let timer: number;
		const blocked = () =>
			document.hidden ||
			reduced.matches ||
			room.querySelector(
				"input:focus, textarea:focus, [contenteditable]:focus",
			);

		function reset() {
			window.clearTimeout(timer);
			visit?.stop();
			visit = undefined;
			if (!blocked())
				timer = window.setTimeout(begin, 12000 + Math.random() * 14000);
		}
		const begin = () => {
			if (blocked()) return;
			if (
				!room.querySelector(
					".nh-piece[data-reacting], .nh-reply, .house-seat:active",
				)
			) {
				visit = startVisit(stage, room, turn.current);
				if (visit) turn.current = visit.next;
			}
			timer = window.setTimeout(reset, visit ? 6200 : 3000);
		};

		// Keep pressed targets under the pointer until the original click fires.
		const events = ["click", "input", "keydown", "focusout", "focusin"];
		function interrupt(event: Event) {
			if (
				visit &&
				(event.type === "focusin" || event.type === "focusout") &&
				room?.querySelector("[data-visit]:active")
			)
				return;
			reset();
		}
		const resize = new ResizeObserver(reset);
		resize.observe(stage);
		resize.observe(room);
		for (const type of events) room.addEventListener(type, interrupt, true);
		document.addEventListener("visibilitychange", reset);
		reduced.addEventListener("change", reset);
		reset();
		return () => {
			resize.disconnect();
			for (const type of events)
				room.removeEventListener(type, interrupt, true);
			document.removeEventListener("visibilitychange", reset);
			reduced.removeEventListener("change", reset);
			window.clearTimeout(timer);
			visit?.stop();
		};
	}, [enabled, members]);
	return root;
}
