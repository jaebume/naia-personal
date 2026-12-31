import { useLayoutEffect, useRef } from "react";
import type { Kind } from "./Furnishings";
import "./visit.css";

const reactions: Partial<Record<Kind, [string, string]>> = {
	workstation: ["read", "✎ 아이디어 메모"],
	swivel: ["spin", "빙글!"],
	files: ["read", "노트를 찾아볼까?"],
	armchair: ["rest", "잠깐 쉬어 가요"],
	planter: ["water", "새잎이 자랐어요"],
	espresso: ["sip", "커피 향이 좋네요"],
	board: ["read", "다음 작업을 정리해요"],
	aquarium: ["rest", "물고기를 보고 있어요"],
	player: ["spin", "레코드를 골라요"],
	books: ["read", "📖 한 장 더…"],
	desk: ["read", "✎ 잠깐 메모"],
	tea: ["sip", "차 향이 좋네"],
	treats: ["snack", "한 입 냠냠"],
	pine: ["water", "새잎이 났네"],
	peony: ["water", "물 주는 중"],
	cushion: ["rest", "폭신하다"],
	star: ["spin", "별이 돈다!"],
	tulips: ["water", "쑥쑥 자라렴"],
	jar: ["flower", "✿ 매화 향기"],
	cat: ["pet", "♡ 쓰담쓰담"],
	rabbit: ["pet", "♡ 쫑긋쫑긋"],
	finch: ["pet", "♪ 짹짹"],
};

const center = (r: DOMRect) => r.left + r.width / 2;
// One lightweight overlay per room, anchored to the current piece. Nothing
// in the overlay receives pointer events or becomes an avatar click target.
export function VisitProps() {
	return (
		<div aria-hidden="true" className="visit-props">
			<svg className="visit-cup" viewBox="0 0 64 72">
				<g stroke="#fff9e5" strokeWidth="3" fill="none" strokeLinecap="round">
					<path d="M24 28C12 18 34 17 22 5" />
					<path d="M39 29C28 20 47 14 39 6" />
				</g>
				<path
					d="M23 58h18v7H23z"
					fill="#e4a859"
					stroke="#7d5134"
					strokeWidth="2"
				/>
				<path
					d="M6 37Q11 64 32 62Q54 62 58 37"
					fill="#acd9ca"
					stroke="#5c4942"
					strokeWidth="2"
				/>
				<path
					d="M13 49Q32 60 51 49M22 54l11-9 9 9"
					fill="none"
					stroke="#308078"
					strokeWidth="3"
				/>
				<ellipse
					cx="32"
					cy="37"
					rx="26"
					ry="7"
					fill="#c08032"
					stroke="#fff1bd"
					strokeWidth="4"
				/>
				<path d="M15 37l11-2" stroke="#ffeca4" strokeWidth="2" />
			</svg>
			<svg className="visit-water" viewBox="0 0 130 110">
				<g stroke="#414c45" strokeWidth="2.4" strokeLinejoin="round">
					<path
						d="M72 41C62 -6 117 -6 107 43M104 37C138 29 130 71 102 67"
						fill="none"
						stroke="#dab06b"
						strokeWidth="7"
					/>
					<path d="M71 57L27 44 26 52 72 74Z" fill="#67aa96" />
					<path d="M21 39L34 52 18 61 11 50Z" fill="#e2b26a" />
					<path d="M61 32H110L115 72Q89 84 58 72Z" fill="#4d9b8b" />
					<ellipse
						cx="86"
						cy="33"
						rx="25"
						ry="6"
						fill="#195a56"
						stroke="#ffdd94"
					/>
					<path
						d="M61 68Q85 76 113 68M86 44l4 8 8 3-8 3-4 8-4-8-8-3 8-3Z"
						fill="#ffedac"
						stroke="#e5ba73"
					/>
				</g>
			</svg>
			<span className="visit-rain">
				<i />
				<i />
				<i />
			</span>
			<svg className="visit-stroke" viewBox="0 0 84 48" fill="none" strokeLinecap="round">
				<path d="M6 35 Q32 1 74 23" stroke="#7b4223" strokeWidth="5" opacity=".35"/>
				<path d="M6 35 Q32 1 74 23" stroke="#fff6cc" strokeWidth="3"/>
				<path d="M20 14 Q39 2 59 8" stroke="#ffe797" strokeWidth="3"/>
			</svg>
			<span className="visit-purr">♥</span>
		</div>
	);
}
const clamp = (n: number, lo: number, hi: number) =>
	Math.max(lo, Math.min(hi, n));

function move(
	seat: HTMLElement,
	x: number,
	y: number,
	action: string,
	note: string,
) {
	seat.style.setProperty("--visit-x", x + "px");
	seat.style.setProperty("--visit-y", y + "px");
	seat.dataset.visit = action;
	if (note) seat.dataset.visitNote = note;
	return () => {
		delete seat.dataset.visit;
		delete seat.dataset.visitNote;
		seat.style.removeProperty("--visit-x");
		seat.style.removeProperty("--visit-y");
	};
}

function available(seat: HTMLElement) {
	return (
		seat.matches("[data-resting]:not(.busy, [data-pet-smile], :hover)") &&
		!seat.querySelector(
			":focus-visible, .house-status, [data-video-avatar-status]",
		)
	);
}

function startVisit(
	stage: HTMLElement,
	room: HTMLElement,
	turn: number,
	pair: number | null,
	previous?: HTMLElement,
) {
	const area = room.getBoundingClientRect();
	const floor = stage.getBoundingClientRect();
	if (area.width < 640 || area.height < 480 || floor.height < 320) return;
	const seats = Array.from(stage.querySelectorAll<HTMLElement>(".house-seat"));
	// Adjacent seats shrink by 8% on each side during the trip. Keep both
	// hit areas in their own lanes, including on the way back.
	if (pair !== null && seats.length > 1) {
		for (let offset = 0; offset < seats.length - 1; offset++) {
			const i = (pair + offset) % (seats.length - 1);
			const left = seats[i];
			const right = seats[i + 1];
			if (!available(left) || !available(right)) continue;
			const a = left.getBoundingClientRect();
			const b = right.getBoundingClientRect();
			if (
				Math.min(a.width, b.width) < 140 ||
				Math.min(a.height, b.height) < 120
			)
				continue;
			const hello = [
				["안녕!", "반가워!"],
				["오늘 어때?", "기분 좋은걸!"],
				["차 한잔할까?", "좋아, 고마워!"],
			][pair % 3];
			const back = move(left, a.width * 0.075, -14, "greet", hello[0]);
			const reply = move(right, -b.width * 0.075, -14, "reply", hello[1]);
			return {
				nextPair: pair + offset + 1,
				stop() {
					back();
					reply();
				},
			};
		}
	}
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

	type Walk = { next: number; stop: () => void; piece?: HTMLElement; nextPair?: never };
	let stroll: (() => Walk) | undefined;
	for (let offset = 0; offset < seats.length; offset++) {
		const index = (turn + offset) % seats.length;
		const seat = seats[index];
		if (!available(seat)) continue;
		const r = seat.getBoundingClientRect();
		if (r.width < 140 || r.height < (seats.length > 1 ? 120 : 145)) continue;

		// visit-trip scales to .68 about the feet. Use the freed space on
		// both sides without covering a neighbour's click target.
		const left = index ? r.left : area.left + 12;
		const right = index + 1 < seats.length ? r.right : area.right - 12;
		const inset = r.width * 0.16;
		const minX = left - r.left - inset;
		const maxX = right - r.right + inset;
		const rise = Math.max(0, r.bottom - floor.top - r.height * 0.68 - 54);
		const options = pieces.flatMap(({ piece, box, reaction }) => {
			const dx = center(box) - center(r);
			const sit = reaction[0] === "rest";
			const gap = sit ? 0 : box.width * 0.32 + r.height * 0.13;
			const x = clamp(Math.sign(dx) * Math.max(0, Math.abs(dx) - gap), minX, maxX);
			const dy = box.bottom - box.height * 0.08 - (r.bottom - 20);
			const y = clamp(dy, -rise, 0);
			// Never trigger a remote interaction across another seat.
			if (Math.abs(dx - x) > gap + 36 || Math.abs(dy - y) > r.height * 0.32)
				return [];
			return [
				{ piece, box, reaction, x, y, score: (piece === previous ? 2 : 0) +
					(Math.hypot(x, y) < 40 ? 1 : 0) + Math.random() },
			];
		});
		const target = options.sort((a, b) => a.score - b.score)[0];
		if (!target) {
			const x = seats.length === 1
				? (turn % 2 ? minX : maxX)
				: index === 0 ? minX : maxX;
			stroll ??= () => ({
				next: seats.length === 1 ? turn + 1 : index + 1,
				stop: move(
					seat,
					x,
					-Math.min(rise, floor.height * 0.22),
					"stroll",
					"",
				),
			});
			continue;
		}
		const { piece, box, reaction, x, y } = target;
		const back = move(seat, x, y, ...reaction);
		const overlay = room.querySelector<HTMLElement>(".visit-props");
		if (overlay) {
			const pet = piece.dataset.piece === "cat";
			const px = center(box) - area.left - (pet ? box.width * 0.22 : 0);
			const py = box.top - area.top + box.height * (pet ? 0.32 : 0.21);
			overlay.style.setProperty("--px", px + "px");
			overlay.style.setProperty("--py", py + "px");
			overlay.style.setProperty(
				"--mouth-x",
				center(r) + x - area.left - px - r.height * 0.022 + "px",
			);
			overlay.style.setProperty(
				"--mouth-y",
				r.bottom + y - r.height * 0.595 - area.top - py + "px",
			);
			overlay.style.setProperty("--face", px > area.width * 0.76 ? "-1" : "1");
			overlay.dataset.action = reaction[0];
			if (pet) overlay.dataset.cat = "";
		}
		piece.dataset.visited = "";
		return {
			next: index + 1,
			piece,
			stop() {
				delete piece.dataset.visited;
				if (overlay) {
					delete overlay.dataset.action;
					delete overlay.dataset.cat;
				}
				back();
			},
		};
	}
	return stroll?.();
}

export function useHouseVisit(members: readonly string[], enabled: boolean) {
	const root = useRef<HTMLDivElement>(null);
	const turn = useRef(0);
	const pair = useRef(0);
	const social = useRef(false);
	useLayoutEffect(() => {
		const room = root.current;
		const stage = room?.querySelector<HTMLElement>(".house-stage");
		if (
			!room ||
			!stage ||
			!enabled ||
			!members.length ||
			typeof ResizeObserver === "undefined" ||
			!window.matchMedia
		)
			return;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
		let visit: ReturnType<typeof startVisit>;
		let previous: HTMLElement | undefined;
		let timer: number;
		const blocked = () =>
			document.hidden ||
			reduced.matches ||
			room.querySelector(
				"input:focus, textarea:focus, [contenteditable]:focus, .house-options, .house-idea",
			);

		function reset() {
			window.clearTimeout(timer);
			visit?.stop();
			visit = undefined;
			if (!blocked())
				timer = window.setTimeout(begin, 6500 + Math.random() * 4500);
			else if (!document.hidden && !reduced.matches)
				timer = window.setTimeout(reset, 5000);
		}
		const begin = () => {
			if (blocked()) return reset();
			if (
				!room.querySelector(
					".nh-piece[data-reacting], .nh-reply, .house-seat:active",
				)
			) {
				visit = startVisit(
					stage,
					room,
					turn.current,
					social.current ? pair.current : null,
					previous,
				);
				if (visit) {
					if (visit.nextPair !== undefined) {
						pair.current = visit.nextPair;
						social.current = false;
					} else {
						turn.current = visit.next;
						previous = visit.piece;
						social.current = true;
					}
				}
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
		// A job or speech can start without a click in this room.
		const activity = new MutationObserver(() => {
			if (
				visit &&
				stage.querySelector(
					"[data-visit]:not([data-resting]), [data-visit].busy",
				)
			)
				reset();
		});
		activity.observe(stage, {
			subtree: true,
			attributeFilter: ["data-resting", "class"],
		});
		resize.observe(stage);
		resize.observe(room);
		for (const type of events) room.addEventListener(type, interrupt, true);
		document.addEventListener("visibilitychange", reset);
		reduced.addEventListener("change", reset);
		reset();
		return () => {
			resize.disconnect();
			activity.disconnect();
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
