// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { kinds, objects } from "../Furnishings";
import { HouseInterior, type PendingDecor, savedHouseLayout, selectInterior } from "../HouseInterior";
import { placeReply } from "../furnishing-reply";
import { useHouseVisit } from "../HouseVisit";

const key = "naia-house-interior-v1";
const room = () => JSON.parse(localStorage.getItem(key) ?? "{}");
const button = (name: string) => screen.getByRole("button", { name });

it("rotates idle pairs and walks without furniture, leaving busy seats alone", async () => {
	const members = ["a", "b", "c", "d"];
	function Stage() {
		return (
			<div ref={useHouseVisit(members, true)}>
				<div className="house-stage">
					{members.map((id, i) => (
						<div key={id} className={i ? "house-seat" : "house-seat busy"}
							data-resting={i ? id : undefined} />
					))}
				</div>
			</div>
		);
	}
	vi.useFakeTimers();
	try {
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		vi.stubGlobal("matchMedia", () => new EventTarget());
		vi.spyOn(Math, "random").mockReturnValue(0);
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				return this.matches(".house-seat")
					? new DOMRect(0, 200, 180, 200)
					: new DOMRect(0, 0, 960, 640);
			},
		);
		const { container, unmount } = render(<Stage />);
		const seats = Array.from(container.querySelectorAll<HTMLElement>(".house-seat"));
		const actions = () => seats.map((s) => s.dataset.visit ?? "-").join(" ");
		vi.advanceTimersByTime(6500);
		expect(actions()).toBe("- stroll - -");
		vi.advanceTimersByTime(12700);
		expect(actions()).toBe("- greet reply -");
		vi.advanceTimersByTime(12700);
		expect(actions()).toBe("- - stroll -");
		vi.advanceTimersByTime(12700);
		expect(actions()).toBe("- - greet reply");
		delete seats[2].dataset.resting;
		await Promise.resolve();
		expect(actions()).toBe("- - - -");
		expect(container.querySelector("[data-visit-note]")).toBeNull();
		unmount();
	} finally {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	}
});

it("walks to opposite furnishings on successive trips and clears the interaction on input", () => {
	function Stage() {
		return (
			<div ref={useHouseVisit(["a"], true)}>
				<div className="house-stage">
					<div className="house-seat" data-resting="" />
				</div>
				<div className="nh-visit">
					<div className="nh-piece" data-piece="tea" />
					<div className="nh-piece" data-piece="pine" />
				</div>
				<div className="visit-props" />
			</div>
		);
	}
	vi.useFakeTimers();
	try {
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		vi.stubGlobal("matchMedia", () => new EventTarget());
		vi.spyOn(Math, "random").mockReturnValue(0);
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.matches(".house-seat")) return new DOMRect(250, 180, 500, 400);
				if (this.dataset.piece)
					return new DOMRect(this.dataset.piece === "tea" ? 100 : 800, 360, 100, 100);
				return new DOMRect(0, 0, 1000, 660);
			},
		);
		const { container, unmount } = render(<Stage />);
		const seat = container.querySelector<HTMLElement>(".house-seat")!;
		const x = () => Number.parseFloat(seat.style.getPropertyValue("--visit-x"));
		vi.advanceTimersByTime(6500);
		expect(x()).toBeLessThan(-240);
		expect(container.querySelector('[data-action="sip"]')).not.toBeNull();
		vi.advanceTimersByTime(12700);
		expect(x()).toBeGreaterThan(240);
		expect(container.querySelector('[data-action="water"]')).not.toBeNull();
		fireEvent.keyDown(seat, { key: "Tab" });
		expect(container.querySelector("[data-action],[data-visit],[data-visited]")).toBeNull();
		unmount();
	} finally {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	}
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	localStorage.removeItem(key);
});

// Flush zero-delay DOM events (including the storage event in jsdom)
// before counting outstanding lighting timers.
function pendingTimers() {
	act(() => {
		vi.advanceTimersByTime(0);
	});
	return vi.getTimerCount();
}
it.each([null, { light: "day", items: [] }])(
	"honours the workspace default once and restores a manual override for %j",
	(layout) => {
		const previous = localStorage.getItem("naia-config");
		try {
			localStorage.setItem(
				"naia-config",
				JSON.stringify({ houseAutoLight: true }),
			);
			if (layout) localStorage.setItem(key, JSON.stringify(layout));
			const open = () => render(<HouseInterior editing onClose={() => {}} />);
			const auto = () => button("시간에 맞춰 자동 변경");
			const first = open();
			expect(auto()).toHaveAttribute("aria-pressed", "true");
			expect(localStorage.getItem(key)).toBe(layout && JSON.stringify(layout));
			fireEvent.click(button("노을"));
			expect(room().followClock).toBe(false);
			expect(room().items.length).toBe(layout ? 0 : 11);
			first.unmount();
			open();
			expect(auto()).toHaveAttribute("aria-pressed", "false");
			expect(button("노을")).toHaveAttribute("aria-pressed", "true");
		} finally {
			if (previous === null) localStorage.removeItem("naia-config");
			else localStorage.setItem("naia-config", previous);
		}
	},
);
it("switches only the scenery on local time boundaries without extra saves or undo entries", () => {
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
	try {
		const date = (hour: number, min = 0, sec = 0) =>
			new Date(2026, 11, 28, hour, min, sec);
		vi.setSystemTime(date(5, 59, 59));
		localStorage.setItem(
			key,
			JSON.stringify({
				light: "dusk",
				items: [{ kind: "lamp", x: 15, y: 40, scale: 85, unlit: true }],
			}),
		);
		const write = vi.spyOn(Object.getPrototypeOf(localStorage), "setItem");
		const { container, unmount } = render(
			<HouseInterior editing onClose={() => {}} />,
		);
		const light = (name: string) =>
			expect(container.querySelector(".nh-room")).toHaveClass(`nh-${name}`);
		light("dusk");
		const start = pendingTimers();
		fireEvent.click(button("시간에 맞춰 자동 변경"));
		expect(pendingTimers()).toBe(start + 1);
		light("night");
		expect(room()).toMatchObject({
			light: "dusk",
			followClock: true,
			items: [{ kind: "lamp", unlit: true }],
		});
		act(() => vi.advanceTimersByTime(1000));
		light("day");
		act(() => vi.advanceTimersByTime(11 * 3600000));
		light("dusk");
		act(() => vi.advanceTimersByTime(3 * 3600000));
		light("night");
		act(() => vi.advanceTimersByTime(10 * 3600000));
		light("day");
		expect(write).toHaveBeenCalledTimes(1);
		expect(room().items[0].unlit).toBe(true);
		fireEvent.click(button("되돌리기"));
		light("dusk");
		expect(pendingTimers()).toBe(start);
		fireEvent.click(button("다시 실행"));
		light("day");
		fireEvent.click(button("아침"));
		light("day");
		expect(room().followClock).toBeFalsy();
		expect(pendingTimers()).toBe(start);
		act(() => vi.advanceTimersByTime(14 * 3600000));
		light("day");
		fireEvent.click(button("시간에 맞춰 자동 변경"));
		light("night");
		unmount();
		expect(pendingTimers()).toBe(start);
	} finally {
		vi.useRealTimers();
	}
});

it("pauses time changes when hidden and resumes without modifying an empty room", () => {
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
	try {
		vi.setSystemTime(new Date(2026, 11, 28, 12));
		const saved = JSON.stringify({
			light: "night",
			followClock: true,
			items: [],
		});
		localStorage.setItem(key, saved);
		const { container } = render(
			<HouseInterior editing={false} onClose={() => {}} />,
		);
		const scene = container.querySelector(".nh-room");
		expect(scene).toHaveClass("nh-day");
		const timers = pendingTimers();
		const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
		fireEvent(document, new Event("visibilitychange"));
		expect(pendingTimers()).toBe(timers - 1);
		act(() => vi.advanceTimersByTime(6 * 3600000));
		expect(scene).toHaveClass("nh-day");
		hidden.mockReturnValue(false);
		fireEvent(document, new Event("visibilitychange"));
		fireEvent(window, new Event("focus"));
		expect(scene).toHaveClass("nh-dusk");
		expect(pendingTimers()).toBe(timers);
		expect(localStorage.getItem(key)).toBe(saved);
		expect(container.querySelectorAll(".nh-piece")).toHaveLength(0);
	} finally {
		vi.useRealTimers();
	}
});

it("retains the automatic choice on interrupted writes but never treats a string as consent", () => {
	localStorage.setItem(
		key,
		JSON.stringify({ light: "night", items: [], followClock: "true" }),
	);
	const pending: PendingDecor = { current: null };
	const storage = vi
		.spyOn(Object.getPrototypeOf(localStorage), "setItem")
		.mockImplementationOnce(() => {
			throw Error("storage");
		});
	render(<HouseInterior editing onClose={() => {}} pending={pending} />);
	const auto = button("시간에 맞춰 자동 변경");
	expect(auto).toHaveAttribute("aria-pressed", "false");
	fireEvent.click(auto);
	expect(pending.current?.room.followClock).toBe(true);
	fireEvent.click(button("배치 다시 저장"));
	expect(pending.current).toBeNull();
	expect(room().followClock).toBe(true);
	expect(storage).toHaveBeenCalledTimes(2);
});

it("finds room for different new pieces and a second copy without reshuffling the original", () => {
	const original = {
		light: "dusk",
		followClock: true,
		items: [
			{ kind: "lamp", x: 50, y: 44, scale: 140, unlit: true, slot: 0 },
			{ kind: "desk", x: 50, y: 84, scale: 150, slot: 1 },
		],
	};
	localStorage.setItem(key, JSON.stringify(original));
	render(<HouseInterior editing onClose={() => {}} />);
	for (const label of [
		"달토끼 추가",
		"봄꽃 단지 추가",
		"동박새 추가",
		"하나 더",
		"청사초롱 추가",
	]) {
		fireEvent.click(button(label));
	}
	const placed = room();
	expect(placed.items.slice(0, 2)).toEqual(original.items);
	expect(placed.followClock).toBe(true);
	expect(placed.items[6].y).toBeLessThanOrEqual(61);
	expect(Math.abs(placed.items[6].x - 50)).toBeGreaterThan(12);
	for (const piece of placed.items.slice(2, 6)) {
		expect(piece.y).toBeGreaterThanOrEqual(67);
		expect(Math.abs(piece.x - 50)).toBeGreaterThan(18);
	}
	expect(
		new Set(
			placed.items.map(({ x, y }: { x: number; y: number }) => `${x}:${y}`),
		).size,
	).toBe(7);
	fireEvent.click(button("되돌리기"));
	expect(room().items).toEqual(placed.items.slice(0, -1));
	fireEvent.click(button("다시 실행"));
	expect(room()).toEqual(placed);
});

it("keeps the first seat on a rug available and places repeated lanterns on separate cords", () => {
	localStorage.setItem(key, JSON.stringify({ light: "day", items: [] }));
	render(<HouseInterior editing onClose={() => {}} />);
	for (const label of [
		"연화 융단 추가",
		"달토끼 추가",
		"청사초롱 추가",
		"하나 더",
		"하나 더",
	]) {
		fireEvent.click(button(label));
	}
	const items = room().items;
	expect(items[1]).toMatchObject({ kind: "rabbit", x: 50, y: 80 });
	for (const lamp of items.slice(2)) {
		expect(lamp.y).toBeLessThanOrEqual(61);
		expect(lamp.x).toBeGreaterThanOrEqual(5.5);
		expect(lamp.x).toBeLessThanOrEqual(94.5);
	}
	expect(Math.abs(items[3].x - items[2].x)).toBeGreaterThanOrEqual(11);
	expect(Math.abs(items[4].x - items[3].x)).toBeGreaterThanOrEqual(11);
	expect(Math.abs(items[4].x - items[2].x)).toBeGreaterThanOrEqual(11);
});

it("uses a second row when another lantern will not fit side by side", () => {
	localStorage.setItem(
		key,
		JSON.stringify({
			light: "day",
			items: Array.from({ length: 8 }, (_, i) => ({
				kind: "lamp",
				x: 8 + i * 12,
				y: 44,
				scale: 100,
			})),
		}),
	);
	render(<HouseInterior editing onClose={() => {}} />);
	fireEvent.click(button("청사초롱 추가"));
	const last = room().items.at(-1);
	expect(Math.abs(last.y - 44)).toBeGreaterThanOrEqual(15);
});

it("keeps the resting scene free of editing controls and saves only the decor", () => {
	const close = vi.fn();
	const { container, rerender } = render(
		<HouseInterior editing={false} onClose={close} />,
	);
	expect(screen.queryByRole("region", { name: "집 꾸미기" })).toBeNull();
	expect(container.querySelector(".nh-piece")).toBeEnabled();
	fireEvent.keyDown(button("문방 책상 6"), { key: "Delete" });
	expect(button("문방 책상 6")).toBeInTheDocument();
	expect(localStorage.getItem(key)).toBeNull();
	rerender(<HouseInterior editing onClose={close} />);
	fireEvent.click(button("노을"));
	fireEvent.click(button("혼천의 추가"));
	fireEvent.click(button("크기 키우기"));
	const last = room().items.length - 1;
	expect(room().items[last]).toMatchObject({ kind: "star", scale: 110 });
	fireEvent.click(button("완료"));
	expect(close).toHaveBeenCalledOnce();
	cleanup();
	render(<HouseInterior editing onClose={close} />);
	expect(button("노을")).toHaveAttribute("aria-pressed", "true");
	const orb = button(`혼천의 ${last + 1}`);
	fireEvent.keyDown(orb, { key: "ArrowRight", shiftKey: true });
	expect(room().items[last].x).toBe(55);
	fireEvent.click(button("치우기"));
	expect(room().items).toHaveLength(last);
	fireEvent.click(button("되돌리기"));
	expect(room().items[last]).toMatchObject({ kind: "star", x: 55, scale: 110 });
});

it("commits a drag on pointer up and cancels an interrupted drag", () => {
	const { container } = render(<HouseInterior editing onClose={() => {}} />);
	const host = container.querySelector(".nh-room") as HTMLDivElement;
	vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
		new DOMRect(25, 40, 1000, 800),
	);
	const piece = button("문방 책상 6");
	piece.setPointerCapture = vi.fn();
	function pointer(name: string, x: number, y: number) {
		const event = new MouseEvent(name, {
			bubbles: true,
			clientX: x,
			clientY: y,
			button: 0,
		});
		Object.defineProperty(event, "pointerId", { value: 2 });
		fireEvent(piece, event);
	}
	pointer("pointerdown", 155, 760);
	pointer("pointermove", 425, 680);
	const canDeploy = () =>
		window.dispatchEvent(new Event("naia-before-deploy", { cancelable: true }));
	expect(canDeploy()).toBe(false);
	pointer("pointercancel", 425, 680);
	expect(canDeploy()).toBe(true);
	expect(localStorage.getItem(key)).toBeNull();
	pointer("pointerdown", 155, 760);
	pointer("pointermove", 425, 680);
	pointer("pointerup", 425, 680);
	expect(canDeploy()).toBe(true);
	expect(room().items[5]).toMatchObject({ kind: "desk", x: 40, y: 80 });
});

it("retains unsaved changes across visits and retries without a duplicate undo step", () => {
	const pending: PendingDecor = { current: null };
	const issue = vi.fn();
	const view = () =>
		render(
			<HouseInterior
				editing
				pending={pending}
				onSaveIssue={issue}
				onClose={() => {}}
			/>,
		);
	const first = view();
	fireEvent.click(button("노을"));
	const write = vi
		.spyOn(Object.getPrototypeOf(localStorage), "setItem")
		.mockImplementation(() => {
			throw new Error("quota");
		});
	fireEvent.click(button("달토끼 추가"));
	fireEvent.click(button("크기 키우기"));
	expect(issue.mock.calls).toEqual([[true]]);
	expect(room().items).toHaveLength(11);
	first.unmount();
	view();
	expect(screen.getByRole("alert")).toHaveTextContent("저장되지");
	fireEvent.click(button("배치 다시 저장"));
	expect(pending.current).not.toBeNull();
	write.mockRestore();
	fireEvent.click(button("배치 다시 저장"));
	expect(pending.current).toBeNull();
	expect(issue.mock.calls).toEqual([[true], [false]]);
	expect(room().items.at(-1)).toMatchObject({ kind: "rabbit", scale: 110 });
	fireEvent.click(button("되돌리기"));
	expect(room().items.at(-1).scale).toBe(100);
	fireEvent.click(button("되돌리기"));
	expect(room().items).toHaveLength(11);
	fireEvent.click(button("다시 실행"));
	expect(room().items.at(-1).kind).toBe("rabbit");
	fireEvent.click(button("아침"));
	expect(button("다시 실행")).toBeDisabled();
});

it("can undo directly to the last saved layout even while storage remains full", () => {
	const pending: PendingDecor = { current: null };
	render(<HouseInterior editing pending={pending} onClose={() => {}} />);
	fireEvent.click(button("노을"));
	vi.spyOn(Object.getPrototypeOf(localStorage), "setItem").mockImplementation(
		() => {
			throw new Error("quota");
		},
	);
	fireEvent.click(button("달토끼 추가"));
	fireEvent.click(button("되돌리기"));
	expect(screen.queryByRole("alert")).toBeNull();
	expect(pending.current).toBeNull();
	expect(room().items).toHaveLength(11);
	fireEvent.click(button("다시 실행"));
	expect(pending.current).not.toBeNull();
	expect(screen.getByRole("alert")).toHaveTextContent("저장되지");
});

it("does not replace a temporarily unreadable layout with the starter room", () => {
	const original = JSON.stringify({
		light: "day",
		items: [{ kind: "lamp", scale: 100, x: 22, y: 35, unlit: true }],
	});
	localStorage.setItem(key, original);
	const read = vi
		.spyOn(Object.getPrototypeOf(localStorage), "getItem")
		.mockImplementation(() => {
			throw new Error("read");
		});
	render(<HouseInterior editing onClose={() => {}} />);
	expect(button("청사초롱 2")).toBeDisabled();
	expect(screen.queryByRole("button", { name: "달토끼 추가" })).toBeNull();
	read.mockRestore();
	fireEvent.click(button("다시 읽기"));
	expect(screen.queryByRole("alert")).toBeNull();
	expect(button("청사초롱 1")).toHaveAttribute("data-unlit", "true");
	expect(localStorage.getItem(key)).toBe(original);
});

it("keeps preview interactive without moving props or interrupting the editor", () => {
	render(<HouseInterior editing onClose={() => {}} />);
	expect(
		window.dispatchEvent(new Event("naia-house-busy", { cancelable: true })),
	).toBe(false);
	fireEvent.click(button("달토끼 추가"));
	fireEvent.click(button("미리보기"));
	const rabbit = button("달토끼 12");
	fireEvent.keyDown(rabbit, { key: "Delete" });
	fireEvent.keyDown(rabbit, { key: "ArrowRight" });
	fireEvent.click(rabbit);
	expect(screen.getByRole("status")).toHaveTextContent("깡충!");
	fireEvent.click(rabbit);
	expect(screen.getByRole("status")).toHaveTextContent("깡총깡총!");
	expect(room().items.at(-1)).toMatchObject({ kind: "rabbit", x: 50 });
	fireEvent.click(button("청사초롱 2"));
	expect(room().items[1].unlit).toBe(true);
	fireEvent.keyDown(window, { key: "Escape" });
	expect(button("달토끼 12")).toHaveAttribute("aria-pressed", "true");
	expect(button("미리보기")).toHaveFocus();
	expect(screen.queryByText("깡충!")).toBeNull();
});

it("keeps a preview bird interaction separate from the visiting avatar", () => {
	const onPet = vi.fn();
	const props = { onPet, onClose: vi.fn() };
	const view = render(<HouseInterior editing {...props} />);
	fireEvent.click(button("동박새 추가"));
	fireEvent.click(button("미리보기"));
	const finch = button("동박새 12");
	fireEvent.click(finch);
	expect(screen.getByRole("status")).toHaveTextContent("짹짹!");
	fireEvent.click(finch);
	expect(screen.getByRole("status")).toHaveTextContent("재잘재잘");
	view.rerender(<HouseInterior editing={false} {...props} />);
	expect(screen.queryByRole("status")).toBeNull();
	expect(onPet).not.toHaveBeenCalled();
	fireEvent.click(finch);
	expect(onPet).toHaveBeenCalledWith(finch);
	fireEvent.click(button("문방 책상 6"));
	expect(onPet).toHaveBeenLastCalledWith(null);
});

it("bounds the gallery, handles invalid cache and survives unavailable storage", () => {
	localStorage.setItem(
		key,
		JSON.stringify({ light: "day", items: [{ kind: "other", x: -100 }] }),
	);
	const { container } = render(<HouseInterior editing onClose={() => {}} />);
	expect(container.querySelectorAll(".nh-piece")).toHaveLength(11);
	const gallery = Array.from(container.querySelectorAll(".nh-catalog button"));
	expect(gallery.map((el) => el.getAttribute("aria-label"))).toEqual(
		kinds.map((kind) => `${objects[kind][0]} 추가`),
	);
	for (const el of gallery) fireEvent.click(el);
	const add = button("비단 방석 추가");
	for (let i = 0; i < 12; i++) fireEvent.click(add);
	expect(add).toBeDisabled();
	expect(room().items).toHaveLength(28);
	vi.spyOn(Object.getPrototypeOf(localStorage), "setItem").mockImplementation(
		() => {
			throw new Error("quota");
		},
	);
	fireEvent.click(button("치우기"));
	expect(screen.getByRole("alert")).toBeInTheDocument();
	expect(container.querySelectorAll(".nh-piece")).toHaveLength(27);
});

it("keeps legacy hanok layout and separate office furniture and lighting after reopening", () => {
	localStorage.setItem(key, JSON.stringify({ light:"dusk", followClock:false,
		items:[{kind:"desk",x:27,y:81,scale:90}] }));
	const view = render(<HouseInterior editing onClose={()=>{}} />);
	expect(button("한옥")).toHaveAttribute("aria-pressed","true");
	fireEvent.click(button("현대식 사무실"));
	expect(button("되돌리기")).toBeDisabled();
	fireEvent.click(button("달밤"));
	fireEvent.click(button("열대어 수조 추가"));
	expect(room().items.at(-1).kind).toBe("aquarium");
	expect(savedHouseLayout()?.other).toMatchObject({space:"hanok",light:"dusk",items:[{kind:"desk",x:27,y:81,scale:90}]});
	fireEvent.click(button("한옥"));
	expect(room().items).toHaveLength(1);
	expect(button("노을")).toHaveAttribute("aria-pressed","true");
	view.unmount();
	expect(selectInterior("office")).toBe(true);
	expect(savedHouseLayout()).toMatchObject({space:"office",light:"night",followClock:false});
	expect(room().items.at(-1).kind).toBe("aquarium");
	expect(room().other.other).toBeUndefined();
});

it("adds studio furniture, keeps display power and resets moving parts", () => {
	vi.useFakeTimers();
	try {
		const view = render(<HouseInterior editing onClose={() => {}} />);
		for (const label of ["작업 책상", "회전의자", "시계 수납장", "가죽 안락의자"]) {
			fireEvent.click(button(label + " 추가"));
		}
		view.rerender(<HouseInterior editing={false} onClose={() => {}} />);
		const desk = button("작업 책상 12");
		const frame = (name: string) =>
			button(name).querySelector("image")?.getAttribute("href");
		const lit = frame("작업 책상 12");
		expect(lit).toBeTruthy();
		fireEvent.click(desk);
		expect(frame("작업 책상 12")).not.toBe(lit);
		expect(room().items[11].unlit).toBe(true);
		for (const name of ["회전의자 13", "시계 수납장 14"]) {
			const before = frame(name);
			fireEvent.click(button(name));
			expect(frame(name)).not.toBe(before);
			act(() => vi.advanceTimersByTime(2200));
			expect(frame(name)).toBe(before);
		}
		view.unmount();
		render(<HouseInterior editing={false} onClose={() => {}} />);
		expect(button("작업 책상 12")).toHaveAttribute("aria-pressed", "false");
		expect(frame("작업 책상 12")).not.toBe(lit);
	} finally {
		vi.useRealTimers();
	}
});

it("preserves independent lantern switches and never toggles lights while editing", () => {
	const view = render(<HouseInterior editing={false} onClose={() => {}} />);
	const lamp = button("청사초롱 2");
	expect(lamp).toHaveAttribute("aria-pressed", "true");
	fireEvent.click(lamp);
	expect(lamp).toHaveAttribute("aria-pressed", "false");
	expect(button("청사초롱 3")).toHaveAttribute("aria-pressed", "true");
	expect(room().items[1].unlit).toBe(true);
	view.rerender(<HouseInterior editing onClose={() => {}} />);
	fireEvent.click(lamp);
	fireEvent.keyDown(lamp, { key: "ArrowRight" });
	expect(room().items[1]).toMatchObject({ unlit: true, x: 18.5 });
	cleanup();
	render(<HouseInterior editing={false} onClose={() => {}} />);
	expect(button("청사초롱 2")).toHaveAttribute("aria-pressed", "false");
	fireEvent.click(button("청사초롱 2"));
	expect(room().items[1].unlit).toBe(false);
});

it("keeps a reply in the room, flips below an obstruction and yields when no space remains", () => {
	const room = new DOMRect(30, 55, 380, 420);
	const piece = new DOMRect(155, 170, 50, 54);
	const box = { width: 104, height: 36 };
	const top = placeReply(room, piece, box, []);
	expect(top).toMatchObject({ tail: "down", left: 98, top: 70 });
	const bottom = placeReply(room, piece, box, [new DOMRect(30, 55, 380, 155)]);
	expect(bottom).toMatchObject({ tail: "up", top: 178 });
	expect(placeReply(room, piece, box, [room])).toBeNull();
	expect(placeReply(room, piece, { width: 480, height: 20 }, [])).toBeNull();
});

it("varies a repeat visit to the same pet, then resets without saving an interaction", () => {
	vi.useFakeTimers();
	try {
		render(<HouseInterior editing={false} onClose={() => {}} />);
		const cat = button("낮잠 고양이 9");
		fireEvent.click(cat);
		expect(screen.getByRole("status")).toHaveTextContent("고르릉");
		fireEvent.click(cat);
		expect(screen.getByRole("status")).toHaveTextContent("야옹");
		expect(cat).toHaveAttribute("data-playful", "true");
		act(() => vi.advanceTimersByTime(2200));
		expect(cat).not.toHaveAttribute("data-playful");
		fireEvent.click(cat);
		expect(screen.getByRole("status")).toHaveTextContent("고르릉");
		expect(localStorage.getItem(key)).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});

it("shows temporary visit reactions without touching the arrangement", () => {
	vi.useFakeTimers();
	try {
		const view = render(<HouseInterior editing={false} onClose={() => {}} />);
		fireEvent.click(button("낮잠 고양이 9"));
		expect(screen.getByRole("status")).toHaveTextContent("고르릉");
		expect(button("낮잠 고양이 9")).toHaveAttribute("data-reacting", "true");
		fireEvent.click(button("모란 화병 10"));
		expect(screen.getByRole("status")).toHaveTextContent("모란이 활짝");
		expect(button("낮잠 고양이 9")).not.toHaveAttribute("data-reacting");
		act(() => vi.advanceTimersByTime(2200));
		expect(screen.queryByRole("status")).toBeNull();
		expect(localStorage.getItem(key)).toBeNull();
		view.unmount();
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		vi.useRealTimers();
	}
});
