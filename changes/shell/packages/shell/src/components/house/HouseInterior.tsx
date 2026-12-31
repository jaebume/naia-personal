import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { loadConfig } from "../../lib/config";
import { Furnishing, type Kind, kinds, objects } from "./Furnishings";
import { RoomLighting, useRoomLight } from "./RoomLighting";
import { LIGHTS, type Light, StudyScene } from "./StudyScene";
import { OfficeScene } from "./OfficeScene";
import { roomKey as key, type Space } from "./room-space";
import { trackReply } from "./furnishing-reply";
import "./house.css";

type Item = {
	kind: Kind;
	x: number;
	y: number;
	scale: number;
	unlit?: boolean;
};
const responses: Record<Kind, string> = {
	desk: "한 줄 써 볼까요?",
	tea: "따끈한 차 한 잔",
	cushion: "폭신폭신",
	chest: "반짝이는 보물",
	rug: "연꽃이 피었어요",
	pine: "솔바람이 살랑",
	jar: "매화 향기가 솔솔",
	books: "책장이 사르륵",
	lamp: "초롱불",
	screen: "산 너머로 날아가요",
	cat: "고르릉…",
	star: "별이 돌아요",
	peony: "모란이 활짝!",
	treats: "달콤한 꽃떡 한 입",
	rabbit: "깡충!",
	tulips: "봄이 왔어요",
	finch: "짹짹!",
	lotus: "연꽃등",
	workstation: "작업등과 모니터를",
	swivel: "의자를 돌려 볼까요?",
	files: "수납장에 노트를 넣어 뒀어요",
	armchair: "푹신한 의자에서 잠깐 쉬어요",
	planter: "몬스테라에 물을 줬어요",
	arcLamp: "플로어 조명을",
	espresso: "커피 한 잔 내릴게요",
	board: "아이디어를 정리해 봤어요",
	aquarium: "물고기들이 모였어요",
	player: "오늘은 어떤 레코드가 좋을까요?",
	carpet: "폭신한 러그에서 잠시 쉬어요",
};
const play: Partial<Record<Kind, string>> = {
	cat: "야옹!",
	rabbit: "깡총깡총!",
	finch: "재잘재잘",
};
const isLight = (kind: Kind) =>
	kind === "lamp" ||
	kind === "lotus" ||
	kind === "workstation" ||
	kind === "arcLamp";
const isSurface = (kind: Kind) => kind === "rug" || kind === "carpet";

function alternateFrame(item: Item, active: boolean) {
	return isLight(item.kind) ? item.unlit : active;
}
type Layout = {
	light: Light;
	followClock?: boolean;
	items: (Item & { slot: number })[];
};
type Room = Layout & { space?: "hanok" | "office"; other?: Layout };
type Draft = {
	room: Room;
	committed: Room;
	history: Room[];
	future: Room[];
};
export type PendingDecor = { current: Draft | null };
type Drag = {
	id: number;
	index: number;
	dx: number;
	dy: number;
	initial: Room;
};
const limit = 28;
const clamp = (v: number, min: number, max: number) =>
	Math.min(max, Math.max(min, v));

function place(kind: Kind, x: number, y: number, size = 100): Item {
	const scale = clamp(Math.round(size), 60, 150);
	const width = (objects[kind][1] * scale) / 100;
	const centerX = clamp(x, width * 0.48, 100 - width * 0.48);
	const baseY =
		kind === "lamp"
			? clamp(y, Math.max(18, width * 1.6), 61)
			: clamp(y, isSurface(kind) ? 66 + width * 0.36 : 67, 99);
	return {
		kind,
		x: Math.round(centerX * 10) / 10,
		y: Math.round(baseY * 10) / 10,
		scale,
	};
}

// Match the SVG viewBox, CSS size cap and translate(-50%, -92%).
// Work in room percentages so the stored positions never depend on pixel size.
function footprint(item: Item, aspect: number) {
	const [, width, height] = objects[item.kind];
	const size = (width * item.scale) / 100;
	const w = size * Math.min(1, 1.65 / aspect);
	const h = (size * height * Math.min(aspect, 1.65)) / 320;
	return { x: item.x, y: item.y - h * 0.42, w, h, kind: item.kind };
}

function freeSpot(kind: Kind, items: Item[], room?: DOMRect, panel?: DOMRect) {
	const measured = room && room.width > 0 && room.height > 0;
	const aspect = measured ? room.width / room.height : 1.5;
	// On wide windows the scale controls can extend the panel after the first Add.
	const covered =
		measured && panel && panel.width > 0
			? {
					left: ((panel.left - room.left) * 100) / room.width,
					right: ((panel.right - room.left) * 100) / room.width,
					bottom:
						((panel.bottom - room.top + (room.width > 700 ? 48 : 0)) * 100) /
						room.height,
					padX: 600 / room.width,
					padY: 600 / room.height,
				}
			: null;
	const preferred = objects[kind][3];
	// A rug is a surface for furniture, but not for another rug.
	const occupied = items
		.filter((item) => isSurface(item.kind) === isSurface(kind))
		.map((item) => footprint(item, aspect));
	const start = place(kind, 50, preferred);
	const { w, h } = footprint(start, aspect);
	let best = start;
	let lowest = Number.POSITIVE_INFINITY;
	// Only on Add. No layout reads inside the search or during dragging.
	const minY = place(kind, 50, 0).y;
	const maxY = place(kind, 50, 100).y;
	const margin = Math.ceil(Math.max(w / 2 + 1, place(kind, 0, preferred).x));
	for (let base = Math.ceil(minY); base <= maxY; base++) {
		const y = base - h * 0.42;
		if (y - h / 2 < 0 || y + h / 2 > 100) continue;
		for (let x = margin; x <= 100 - margin; x++) {
			let cost = Math.abs(x - 50) + 1.2 * Math.abs(base - preferred);
			if (cost >= lowest) continue;
			if (covered) {
				const dx = Math.max(covered.left - x, x - covered.right);
				const dy = y - covered.bottom;
				if (dx < covered.padX && dy < covered.padY) continue;
				if (dx < w / 2 + covered.padX / 2 && dy < h / 2 + covered.padY / 2)
					cost += 60;
			}
			for (const other of occupied) {
				const dx = Math.abs(x - other.x);
				const dy = Math.abs(y - other.y);
				const horizontal = (w + other.w) / 2 + 1 - dx;
				if (horizontal <= 0) continue;
				if (kind === "lamp" && other.kind === "lamp") {
					// Prefer separate cords, then stagger heights in a full row.
					cost += 25 * horizontal;
				}
				const vertical = (h + other.h) / 2 + 1 - dy;
				if (vertical <= 0) continue;
				const overlap =
					Math.min(horizontal, w, other.w) * Math.min(vertical, h, other.h);
				cost += (600 * overlap) / Math.min(w * h, other.w * other.h);
				if (
					(dx < w / 2 && dy < h / 2) ||
					(dx < other.w / 2 && dy < other.h / 2)
				)
					cost += 900;
			}
			if (cost < lowest) {
				lowest = cost;
				best = place(kind, x, base);
				if (cost === 0) return best;
			}
		}
	}
	return best;
}

const initial: Room = {
	light: "day",
	items: [
		place("rug", 50, 93, 118),
		place("lamp", 17.5, 32),
		place("lamp", 82.5, 32),
		place("pine", 9, 73, 90),
		place("jar", 86, 72, 85),
		place("desk", 13, 90),
		place("tea", 82, 88),
		place("cushion", 76, 95),
		place("cat", 94, 79, 85),
		place("peony", 24, 74, 79),
		place("treats", 68, 77, 80),
	].map((item, slot) => ({ ...item, slot })),
};
const office: Layout = {
	light: "day",
	followClock: true,
	items: [
		place("carpet", 50, 90, 104),
		place("planter", 6, 74, 94),
		place("files", 84, 73, 88),
		place("arcLamp", 66, 74, 91),
		place("workstation", 20, 81, 96),
		place("armchair", 74, 84),
		place("espresso", 92, 87, 85),
		place("swivel", 30, 87),
		place("cat", 59, 87, 80),
	].map((item, slot) => ({ ...item, slot })),
};

function swapped(room: Room): Room {
	const { space, other, ...layout } = room;
	const toOffice = space !== "office";
	return {
		...(other ?? (toOffice ? office : initial)),
		space: toOffice ? "office" : "hanok",
		other: layout,
	};
}

function restore(): Room | null {
	let raw: string | null;
	try {
		raw = localStorage.getItem(key);
	} catch {
		// A failed read must never replace an existing layout with the starter room.
		return null;
	}
	try {
		const saved = JSON.parse(raw || "null");
		function parseLayout(room: Layout): Layout {
			if (
				!room ||
				!Object.keys(LIGHTS).includes(room.light) ||
				!Array.isArray(room.items) ||
				room.items.length > limit
			)
				throw Error("Invalid layout");
			const items = room.items.map((i: Item, slot: number) => {
				if (
					!kinds.includes(i.kind) ||
					![i.x, i.y, i.scale].every(Number.isFinite)
				)
					throw Error("Invalid furnishing");
				return {
					...place(i.kind, i.x, i.y, i.scale),
					slot,
					...(isLight(i.kind) && i.unlit === true ? { unlit: true } : {}),
				};
			});
			return {
				items,
				light: room.light,
				...(typeof room.followClock === "boolean"
					? { followClock: room.followClock }
					: {}),
			};
		}
		const layout = parseLayout(saved);
		const space = saved.space === "office" ? "office" : "hanok";
		const fallback = space === "office" ? initial : office;
		let other: Layout | undefined;
		if (saved.other) {
			try {
				other = parseLayout(saved.other);
			} catch {
				other = fallback;
			}
		}
		return { ...layout, space, ...(other ? { other } : {}) };
	} catch {
		return initial;
	}
}

export function savedHouseLayout() {
	const { committed, unreadable } = loadDraft();
	if (unreadable) return null;
	const publicLayout = (layout: Room) => ({
		space: layout.space ?? "hanok",
		light: layout.light,
		followClock: !!layout.followClock,
		items: layout.items.map(({ kind, x, y, scale, slot, unlit }) => ({
			kind,
			x,
			y,
			scale,
			slot,
			unlit: !!unlit,
		})),
	});
	return {
		...publicLayout(committed),
		other: publicLayout(swapped(committed)),
	};
}

function loadDraft() {
	const stored = restore();
	const layout = stored ?? initial;
	// A missing flag is a legacy room. An explicit false is a manual choice
	// and must survive reopening even when this workspace defaults to auto.
	const room =
		layout.followClock === undefined && loadConfig()?.houseAutoLight === true
			? { ...layout, followClock: true }
			: layout;
	return {
		room,
		committed: room,
		history: [],
		future: [],
		unreadable: !stored,
	};
}

export function selectInterior(space: Space) {
	const { room, unreadable } = loadDraft();
	if (unreadable) return false;
	if ((room.space ?? "hanok") !== space) {
		try {
			localStorage.setItem(key, JSON.stringify(swapped(room)));
		} catch {
			return false;
		}
		window.dispatchEvent(new Event("naia-house-saved"));
		window.dispatchEvent(new Event("naia-interior-selected"));
	}
	return true;
}

export function HouseInterior({
	editing,
	onClose,
	pending,
	onSaveIssue,
	onPet,
}: {
	editing: boolean;
	onClose: () => void;
	pending?: PendingDecor;
	onSaveIssue?: (active: boolean) => void;
	onPet?: (source: HTMLElement | null) => void;
}) {
	const id = `house-${useId().replace(/:/g, "")}`;
	const host = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLElement>(null);
	const [draft, setDraft] = useState<Draft & { unreadable?: boolean }>(
		() => pending?.current ?? loadDraft(),
	);
	const { room, committed, history, future, unreadable } = draft;
	const light = useRoomLight(room.light, room.followClock);
	const notSaved = room !== committed;
	const [selected, choose] = useState(-1);
	const [compact, fold] = useState(false);
	const [left, dock] = useState(false);
	const [tour, setTour] = useState(false);
	const looking = editing && tour;
	const arranging = editing && !tour;
	const toggle = useRef<HTMLButtonElement>(null);
	const backButton = useRef<HTMLButtonElement>(null);
	const doneButton = useRef<HTMLButtonElement>(null);
	const wasLooking = useRef(false);
	const [preview, setPreview] = useState<Item | null>(null);
	const drag = useRef<Drag | null>(null);
	const current = room.items[selected];
	const reply = useRef<HTMLOutputElement>(null);
	const [reaction, reactTo] = useState<{
		slot: number;
		message: string;
		playful: boolean;
		inPreview: boolean;
		tick: number;
	} | null>(null);
	const active =
		!arranging && reaction && reaction.inPreview === looking
			? room.items.find((v) => v.slot === reaction.slot)
			: undefined;
	useEffect(() => {
		const reload = () => {
			if (notSaved || drag.current) return;
			setDraft(loadDraft());
			choose(-1);
			reactTo(null);
		};
		window.addEventListener("naia-interior-selected", reload);
		return () => window.removeEventListener("naia-interior-selected", reload);
	}, [notSaved]);
	useLayoutEffect(() => {
		if (active && reaction && reply.current) return trackReply(reply.current);
	}, [active, reaction]);
	useEffect(() => {
		if (!onPet || editing || !active || !play[active.kind]) return;
		const source = host.current?.querySelector<HTMLElement>(
			".nh-piece[data-reacting]",
		);
		if (!source) return;
		onPet(source);
		return () => onPet(null);
	}, [active, editing, onPet]);
	useEffect(() => {
		if (!reaction) return;
		if (arranging || reaction.inPreview !== looking) {
			reactTo(null);
			return;
		}
		const timer = window.setTimeout(() => reactTo(null), 2100);
		return () => window.clearTimeout(timer);
	}, [arranging, looking, reaction]);

	useEffect(() => {
		if (!editing) {
			drag.current = null;
			setPreview(null);
			choose(-1);
			fold(false);
			setTour(false);
			return;
		}
		doneButton.current?.focus({ preventScroll: true });
		const guard = (e: Event) => {
			if (drag.current || e.type === "naia-house-busy") e.preventDefault();
		};
		window.addEventListener("naia-before-deploy", guard);
		window.addEventListener("naia-house-busy", guard);
		return () => {
			window.removeEventListener("naia-before-deploy", guard);
			window.removeEventListener("naia-house-busy", guard);
		};
	}, [editing]);
	useEffect(() => {
		if (looking) backButton.current?.focus();
		else if (wasLooking.current) toggle.current?.focus();
		wasLooking.current = looking;
		if (!looking) return;
		const back = (e: globalThis.KeyboardEvent) => {
			if (e.key !== "Escape" || e.isComposing) return;
			e.preventDefault();
			e.stopPropagation();
			setTour(false);
		};
		window.addEventListener("keydown", back, true);
		return () => window.removeEventListener("keydown", back, true);
	}, [looking]);
	function save(
		next: Room,
		past = [...history.slice(-23), room],
		redo: Room[] = [],
	) {
		if (unreadable) return;
		let stored = committed;
		if (next !== committed) {
			try {
				localStorage.setItem(key, JSON.stringify(next));
				stored = next;
				window.dispatchEvent(new Event("naia-house-saved"));
			} catch {
				// Preserve the exact snapshot and its undo chain until retry or undo.
			}
		}
		const state = {
			room: next,
			committed: stored,
			history: past,
			future: redo,
		};
		const failed = stored !== next;
		if (pending) pending.current = failed ? state : null;
		if (failed !== notSaved) onSaveIssue?.(failed);
		setDraft(state);
	}
	function add(kind: Kind) {
		if (room.items.length >= limit) return;
		const item = freeSpot(
			kind,
			room.items,
			host.current?.getBoundingClientRect(),
			panel.current?.getBoundingClientRect(),
		);
		choose(room.items.length);
		const slot = Math.max(-1, ...room.items.map((v) => v.slot)) + 1;
		save({ ...room, items: [...room.items, { ...item, slot }] });
	}
	function jumpTo(selector: string) {
		const control = panel.current?.querySelector<HTMLElement>(selector);
		control?.focus({ preventScroll: true });
		control?.scrollIntoView({ block: "start" });
	}
	function visit(index: number) {
		const item = room.items[index];
		const light = isLight(item.kind);
		if (light) {
			save({
				...room,
				items: room.items.map((v, i) =>
					i === index ? { ...v, unlit: !v.unlit } : v,
				),
			});
		}
		reactTo((prev) => {
			const alternate =
				prev?.slot === item.slot && !prev.playful ? play[item.kind] : undefined;
			return {
				slot: item.slot,
				message: light
					? `${responses[item.kind]} ${item.unlit ? "켰어요" : "껐어요"}`
					: (alternate ?? responses[item.kind]),
				playful: !!alternate,
				inPreview: looking,
				tick: (prev?.tick ?? 0) + 1,
			};
		});
	}
	function change(index: number, item: Item) {
		const old = room.items[index];
		if (old.x === item.x && old.y === item.y && old.scale === item.scale)
			return;
		save({
			...room,
			items: room.items.map((v, i) => (i === index ? { ...v, ...item } : v)),
		});
	}
	function remove(index: number) {
		choose(-1);
		save({ ...room, items: room.items.filter((_, i) => i !== index) });
	}
	function undo() {
		const old = history[history.length - 1];
		if (!old) return;
		choose(-1);
		save(old, history.slice(0, -1), [...future, room]);
	}
	function redo() {
		const next = future.at(-1);
		if (!next) return;
		choose(-1);
		save(next, [...history, room], future.slice(0, -1));
	}
	function position(e: PointerEvent) {
		const box = host.current?.getBoundingClientRect();
		if (!box) return [0, 0];
		return [
			((e.clientX - box.left) * 100) / (box.width || 1),
			((e.clientY - box.top) * 100) / (box.height || 1),
		];
	}
	function grab(e: PointerEvent<HTMLButtonElement>, index: number) {
		if (unreadable || !arranging || drag.current || e.button !== 0) return;
		const item = room.items[index];
		const [x, y] = position(e);
		choose(index);
		e.stopPropagation();
		e.currentTarget.setPointerCapture(e.pointerId);
		drag.current = {
			id: e.pointerId,
			index,
			dx: x - item.x,
			dy: y - item.y,
			initial: room,
		};
	}
	function move(e: PointerEvent, finish = false) {
		const d = drag.current;
		if (!d || d.id !== e.pointerId) return;
		if (room !== d.initial) {
			cancel();
			return;
		}
		const item = room.items[d.index];
		const [x, y] = position(e);
		const next = place(item.kind, x - d.dx, y - d.dy, item.scale);
		if (!finish) {
			setPreview(next);
			return;
		}
		cancel();
		if (item.x !== next.x || item.y !== next.y) change(d.index, next);
	}
	function cancel() {
		drag.current = null;
		setPreview(null);
	}
	function keyMove(e: KeyboardEvent, index: number) {
		if (!arranging || drag.current) return;
		const n = e.shiftKey ? 5 : 1;
		const item = room.items[index];
		const keys: Record<string, [number, number]> = {
			ArrowRight: [n, 0],
			ArrowLeft: [-n, 0],
			ArrowUp: [0, -n],
			ArrowDown: [0, n],
		};
		if (e.key === "Delete") remove(index);
		else if (e.key in keys) {
			const [dx, dy] = keys[e.key];
			choose(index);
			change(index, place(item.kind, item.x + dx, item.y + dy, item.scale));
		} else return;
		e.stopPropagation();
		e.preventDefault();
	}
	const warning = (unreadable || notSaved) && (
		<div role="alert" className="nh-warning">
			<span>
				{unreadable ? "배치를 읽지 못했어요." : "배치가 저장되지 않았어요."}
			</span>
			{unreadable ? (
				<button type="button" data-usage-event="house-interior.set-draft-ui1.click" onClick={() => setDraft(loadDraft())}>
					다시 읽기
				</button>
			) : (
				<button type="button" data-usage-event="house-interior.button-ui1.click" onClick={() => save(room, history, future)}>
					배치 다시 저장
				</button>
			)}
		</div>
	);
	return (
		<>
			<div className="nh-background" aria-hidden="true">
				{room.space === "office" ? (
					<OfficeScene id={id} light={light} />
				) : (
					<StudyScene id={id} light={light} />
				)}
			</div>
			<div
				ref={host}
				className={`nh-room nh-${light}${arranging ? " nh-edit" : " nh-visit"}${looking ? " nh-tour" : ""}`}
			>
				{room.items.map((v, i) => {
					const item = preview && drag.current?.index === i ? preview : v;
					const [label, w] = objects[item.kind];
					return (
						<button
							type="button"
							key={v.slot}
							disabled={unreadable}
							aria-pressed={
								arranging
									? selected === i
									: isLight(v.kind)
										? !v.unlit
										: undefined
							}
							aria-label={`${label} ${i + 1}`}
							data-piece={item.kind}
							data-unlit={v.unlit || undefined}
							data-reacting={active?.slot === v.slot || undefined}
							data-playful={
								(active?.slot === v.slot && reaction?.playful) || undefined
							}
							className="nh-piece"
							style={{
								left: `${item.x}%`,
								top: `${item.y}%`,
								width: `min(${(w * item.scale) / 100}cqw, ${w * item.scale * 0.0165}cqh)`,
								zIndex:
									arranging && selected === i
										? 1100
										: isSurface(item.kind)
											? 1
											: Math.round(item.y * 10),
							}}
							onPointerDown={(e) => grab(e, i)}
							onPointerMove={(e) => move(e)}
							onPointerUp={(e) => move(e, true)}
							onPointerCancel={cancel}
							onLostPointerCapture={cancel}
							data-usage-event="house-interior.nh-piece-ui1.click"
							onClick={() => (arranging ? choose(i) : visit(i))}
							onKeyDown={(e) => keyMove(e, i)}
						>
							{item.kind === "lamp" && <span className="nh-cord" />}
							<Furnishing
								id={id}
								kind={item.kind}
								alternate={alternateFrame(item, active?.slot === v.slot)}
							/>
							{active?.slot === v.slot && reaction && (
								<span
									className="nh-effect"
									aria-hidden="true"
									key={reaction.tick}
								>
									{[1, 2, 3].map((n) => (
										<i key={n}>
											{["peony", "jar", "tulips"].includes(item.kind)
												? "❀"
												: ["rabbit", "cat"].includes(item.kind)
													? "♥"
													: item.kind === "finch"
														? "♪"
														: item.kind === "tea"
															? "∿"
															: "✦"}
										</i>
									))}
								</span>
							)}
						</button>
					);
				})}
				{Array.from({ length: 16 }, (_, i) => (
					<i
						key={(i * 29) % 75}
						className="nh-mote"
						style={{
							left: `${13 + ((i * 29) % 75)}%`,
							top: `${20 + ((i * 47) % 54)}%`,
							animationDelay: `${-0.8 * i}s`,
							animationDuration: `${7 + (i % 5)}s`,
						}}
					/>
				))}
			</div>
			{active && reaction && (
				<output
					ref={reply}
					key={reaction.tick}
					className="nh-reply"
					data-playful={reaction.playful || undefined}
					aria-label={`${objects[active.kind][0]} · ${reaction.message}`}
				>
					<span aria-hidden="true" className="nh-reply-token">
						<Furnishing
							id={id}
							kind={active.kind}
							alternate={alternateFrame(active, true)}
						/>
					</span>
					{reaction.message}
				</output>
			)}
			{!editing && warning}
			{editing && (
				<section
					ref={panel}
					aria-label="집 꾸미기"
					className={`nh-panel${left ? " nh-left" : ""}${compact || looking ? " nh-fold" : ""}`}
					onPointerDown={(e) => e.stopPropagation()}
					onKeyDown={(e) => {
						if (e.key !== "Escape") e.stopPropagation();
					}}
				>
					<div className="nh-head">
						{looking ? (
							<select
								aria-label="가려진 소품 눌러보기"
								value=""
								disabled={!room.items.length}
								data-usage-event="house-interior.select-ui1.select"
								onChange={(e) => {
									const i = Number(e.target.value);
									if (e.target.value && room.items[i]) visit(i);
								}}
							>
								<option value="" disabled>
									{room.items.length ? "소품 눌러보기" : "소품 없음"}
								</option>
								{room.items.map(({ slot, kind, unlit }, i) => (
									<option key={slot} value={i}>
										{objects[kind][0]} {i + 1}{" "}
										{isLight(kind) ? (unlit ? "켜기" : "끄기") : ""}
									</option>
								))}
							</select>
						) : (
							<>
								<strong>집 꾸미기</strong>
								{!compact && !unreadable && (
									<div className="nh-jumps">
										<button
											type="button"
											data-usage-event="house-interior.button-ui2.click"
											onClick={() =>
												jumpTo(".nh-light button[aria-pressed=true]")
											}
										>
											조명
										</button>
										<button
											type="button"
											data-usage-event="house-interior.button-ui3.click"
											onClick={() => jumpTo(".nh-catalog button:enabled")}
											disabled={room.items.length >= limit}
										>
											소품
										</button>
										<button
											type="button"
											data-usage-event="house-interior.button-ui4.click"
											onClick={() => jumpTo(".nh-controls select")}
										>
											배치
										</button>
									</div>
								)}
							</>
						)}
						{!looking && (
							<>
								<button
									type="button"
									aria-label="패널 위치 바꾸기"
									title="패널 위치 바꾸기"
									data-usage-event="house-interior.button-ui5.click"
									onClick={() => dock((v) => !v)}
								>
									{left ? "→" : "←"}
								</button>
								<button
									type="button"
									data-usage-event="house-interior.button-ui6.click"
									onClick={() => fold((v) => !v)}
									aria-expanded={!compact}
								>
									{compact ? "펼치기" : "접기"}
								</button>
							</>
						)}
						{looking && (
							<button
								type="button"
								ref={backButton}
								data-usage-event="house-interior.set-tour-ui1.click"
								onClick={() => setTour(false)}
							>
								편집으로
							</button>
						)}
						<button
							type="button"
							className="nh-done"
							ref={doneButton}
							data-usage-event="house-interior.on-close-ui1.click"
							onClick={onClose}
						>
							완료
						</button>
					</div>
					{warning}
					{!compact && !looking && !unreadable && (
						<>
							<div className="nh-spaces" role="group" aria-label="공간 선택">
								{(["hanok", "office"] as const).map((space) => (
									<button
										key={space}
										type="button"
										aria-pressed={(room.space ?? "hanok") === space}
										disabled={notSaved}
										data-usage-event="house-interior.button-ui7.click"
										onClick={() => {
											if ((room.space ?? "hanok") === space) return;
											cancel();
											choose(-1);
											reactTo(null);
											save(swapped(room), [], []);
										}}
									>
										{space === "office" ? "현대식 사무실" : "한옥"}
									</button>
								))}
							</div>
							<RoomLighting
								current={light}
								manual={room.light}
								auto={room.followClock}
								onChange={(next) =>
									save(
										next === "auto"
											? { ...room, followClock: true }
											: { ...room, light: next, followClock: false },
									)
								}
							>
								<button
									type="button"
									ref={toggle}
									data-usage-event="house-interior.set-tour-ui2.click"
									onClick={() => {
										cancel();
										setTour(true);
									}}
								>
									<svg
										aria-hidden="true"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.7"
									>
										<path d="M2 12Q12 -2 22 12Q12 26 2 12Z" />
										<circle cx="12" cy="12" r="3.3" />
									</svg>
									미리보기
								</button>
							</RoomLighting>
							<div className="nh-label">
								<span>
									소품 {room.items.length} / {limit}
								</span>
								<button type="button" data-usage-event="house-interior.button-ui8.click" onClick={undo} disabled={!history.length}>
									되돌리기
								</button>
								<button type="button" data-usage-event="house-interior.button-ui9.click" onClick={redo} disabled={!future.length}>
									다시 실행
								</button>
							</div>
							<div className="nh-catalog">
								{(room.space === "office"
									? [
											...kinds.slice(kinds.indexOf("workstation")),
											...kinds.slice(0, kinds.indexOf("workstation")),
										]
									: kinds
								).map((kind) => (
									<button
										key={kind}
										type="button"
										disabled={room.items.length >= limit}
										aria-label={`${objects[kind][0]} 추가`}
										data-usage-event="house-interior.button-ui10.click"
										onClick={() => add(kind)}
									>
										<Furnishing kind={kind} id={id} />
										<span>{objects[kind][0]}</span>
									</button>
								))}
							</div>
							<details className="nh-studio-credit">
								<summary>작업실 소품 출처</summary>
								NVIDIA SimReady · CodePawl GLB · CC BY 4.0
								<br />
								재질과 배치를 바꾸고 동작별로 렌더링했습니다.
								<br />
								huggingface.co/datasets/nvidia/simready-assets
								<br />
								huggingface.co/datasets/codepawl/simready-glb
								<br />
								creativecommons.org/licenses/by/4.0/
							</details>
							<div className="nh-controls">
								<select
									aria-label="배치한 물건"
									value={selected}
									data-usage-event="house-interior.select-ui2.select"
									onChange={(e) => choose(Number(e.target.value))}
								>
									<option value={-1}>배치한 물건 선택</option>
									{room.items.map(({ kind, slot }, i) => (
										<option key={slot} value={i}>
											{i + 1}. {objects[kind][0]}
										</option>
									))}
								</select>
								<button
									type="button"
									data-usage-event="house-interior.button-ui11.click"
									onClick={() => remove(selected)}
									disabled={!current}
								>
									치우기
								</button>
							</div>
							{current && (
								<div className="nh-controls">
									<button
										type="button"
										aria-label="크기 줄이기"
										disabled={current.scale <= 60}
										data-usage-event="house-interior.button-ui12.click"
										onClick={() =>
											change(
												selected,
												place(
													current.kind,
													current.x,
													current.y,
													current.scale - 10,
												),
											)
										}
									>
										−
									</button>
									<output>{current.scale}%</output>
									<button
										type="button"
										aria-label="크기 키우기"
										disabled={current.scale >= 150}
										data-usage-event="house-interior.button-ui13.click"
										onClick={() =>
											change(
												selected,
												place(
													current.kind,
													current.x,
													current.y,
													current.scale + 10,
												),
											)
										}
									>
										＋
									</button>
									<button
										type="button"
										disabled={room.items.length >= limit}
										data-usage-event="house-interior.button-ui14.click"
										onClick={() => add(current.kind)}
									>
										하나 더
									</button>
								</div>
							)}
							<p>
								{room.items.length >= limit
									? "먼저 물건 하나를 치워 주세요."
									: notSaved
										? "저장 공간을 확인한 뒤 다시 저장해 주세요."
										: "소품을 끌거나 방향키로 옮기세요. 자동 저장됩니다."}
							</p>
						</>
					)}
				</section>
			)}
		</>
	);
}
