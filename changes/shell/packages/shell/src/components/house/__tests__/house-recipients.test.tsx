// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HouseRoom from "../HouseRoom";

const fake = vi.hoisted(() => ({
	menu: vi.fn(() => null),
	start: vi.fn(
		async (_batch: { who: string; task: string }[], _shared: boolean) => {},
	),
	update: (_jobs: object[]) => {},
	notice: (_text: string) => {},
	capacity: vi.fn(async () => ({ limit: 2 })),
}));
vi.mock("../../../lib/adk-store", () => ({
	getAdkPath: () => "test",
	listNaiaAssets: async () => ["A", "B", "C"],
}));
vi.mock("../../../lib/task-progress", () => ({ houseCapacity: fake.capacity }));
vi.mock("../../VideoAvatarCanvas", () => ({ VideoAvatarCanvas: () => null }));
vi.mock("../HouseInterior", () => ({ HouseInterior: () => null }));
// No furniture or movement clock in the recipient/badge fixture. The
// UC-HOUSE idle visits browser test exercises the real layout and timers.
vi.mock("../HouseVisit", () => ({
	useHouseVisit: () => null,
	VisitProps: () => null,
}));
vi.mock("../HouseIdeas", () => ({ HouseIdeas: fake.menu }));
vi.mock("../house-jobs", async (importOriginal) => ({
	...(await importOriginal<typeof import("../house-jobs")>()),
	createBoard: (
		_key: string,
		update: typeof fake.update,
		notice: typeof fake.notice,
	) => {
		fake.update = update;
		fake.notice = notice;
		return { start: fake.start, dispose: vi.fn(), busy: false };
	},
}));

const key = "naia.house.guests.v1/test";
const click = (name: string) =>
	fireEvent.click(screen.getByRole("button", { name }));
const type = () =>
	fireEvent.change(screen.getByRole("textbox"), {
		target: { value: "synthetic" },
	});
const allowed = (event: string) =>
	window.dispatchEvent(new Event(event, { cancelable: true }));
async function openRoom() {
	localStorage.setItem(key, JSON.stringify(["A", "B"]));
	const props = {
		mode: "visit" as const,
		setMode: vi.fn(),
		onWorking: vi.fn(),
	};
	const view = render(<HouseRoom {...props} nvaModel="A" />);
	await screen.findByRole("button", { name: "B 선택" });
	return () => view.rerender(<HouseRoom {...props} nvaModel="C" />);
}
afterEach(() => {
	cleanup();
	localStorage.removeItem(key);
	vi.clearAllMocks();
});

it("gives the room exit a stable name and restores the menu key after a dialog", async () => {
	await openRoom();
	const back = screen.getByRole("button", { name: "대화로" });
	expect(back).toHaveFocus();
	const history = screen.getByRole("button", { name: "내역" });
	fireEvent.click(history);
	fireEvent.keyDown(screen.getByRole("button", { name: "닫기 ×" }), {
		key: "Escape",
	});
	expect(history).toHaveFocus();
	expect(fake.start).not.toHaveBeenCalled();
});

it("keeps keyboard navigation in the empty history and returns to the originating actor", async () => {
	await openRoom();
	click("A 작업 내역");
	const dialog = screen.getByRole("dialog", { name: "작업 내역" });
	const close = screen.getByRole("button", { name: "닫기 ×" });
	expect(close).toHaveFocus();
	expect(screen.queryByRole("combobox", { name: "작업 바로가기" })).toBeNull();
	fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
	const log = screen.getByRole("region", { name: "A 작업 기록" });
	expect(log).toHaveFocus();
	fireEvent.keyDown(log, { key: "Tab" });
	expect(close).toHaveFocus();
	const a = screen.getByRole("button", { name: "A" });
	const b = screen.getByRole("button", { name: "B" });
	fireEvent.keyDown(a, { key: "ArrowLeft" });
	expect(b).toHaveFocus();
	expect(b).toHaveAttribute("aria-pressed", "true");
	expect(
		screen.getByRole("region", { name: "B 작업 기록" }),
	).toBeInTheDocument();
	fireEvent.keyDown(b, { key: "Home" });
	expect(a).toHaveFocus();
	fireEvent.keyDown(a, { key: "End" });
	expect(b).toHaveFocus();
	fireEvent.keyDown(b, { key: "Escape" });
	expect(dialog).not.toBeInTheDocument();
	expect(screen.getByRole("button", { name: "A 작업 내역" })).toHaveFocus();
});

it("remembers a scroll even when the tab switches before the next scroll event", async () => {
	await openRoom();
	act(() =>
		fake.update([
			{
				id: "record",
				who: "A",
				task: "검토",
				start: 10,
				end: 20,
				state: "done",
				answer: "긴 답변",
				phase: "작업 완료",
			},
		]),
	);
	click("A 작업 내역");
	const log = () => screen.getByRole("region", { name: "A 작업 기록" });
	const rect = vi
		.spyOn(HTMLElement.prototype, "getBoundingClientRect")
		.mockImplementation(function (this: HTMLElement) {
			const top = this.closest(".house-scroll")?.scrollTop ?? 0;
			if (this.matches("article")) return new DOMRect(0, -top, 300, 2000);
			if (this.matches(".house-answer"))
				return new DOMRect(0, 92 - top, 300, 1800);
			return new DOMRect(0, 0, 300, 400);
		});
	try {
		// jsdom does not deliver a synthetic scroll event for this assignment.
		log().scrollTop = 422;
		click("B");
		click("A");
		expect(log().scrollTop).toBe(422);
		log().scrollTop = 0;
		click("B");
		click("A");
		expect(log().scrollTop).toBe(0);
	} finally {
		rect.mockRestore();
	}
});

it("uses the WebView caret fallback after reflow and tolerates a shortened answer", async () => {
	await openRoom();
	const job = {
		id: "long",
		who: "A",
		task: "읽기",
		start: 10,
		state: "running",
		answer: "앞 🌙 읽던 곳",
		phase: "작업 중",
	};
	act(() => fake.update([job]));
	click("A 작업 내역");
	const log = () => screen.getByRole("region", { name: "A 작업 기록" });
	let width = 340;
	const wide = () => width === 340;
	const rect = vi
		.spyOn(HTMLElement.prototype, "getBoundingClientRect")
		.mockImplementation(function (this: HTMLElement) {
			const scroll = this.closest(".house-scroll")?.scrollTop ?? 0;
			if (this.matches("article")) return new DOMRect(0, -scroll, width, 2200);
			if (this.matches(".house-answer"))
				return new DOMRect(0, 90 - scroll, width, wide() ? 1000 : 1500);
			return new DOMRect(0, 0, width, 400);
		});
	const createRange = document.createRange.bind(document);
	const range = vi.spyOn(document, "createRange").mockImplementation(() => {
		const probe = createRange();
		probe.getBoundingClientRect = () =>
			new DOMRect(15, (wide() ? 425 : 540) - log().scrollTop, 12, 16);
		return probe;
	});
	const caret = Object.getOwnPropertyDescriptor(
		document,
		"caretRangeFromPoint",
	);
	const hit = vi.fn(() => {
		const result = createRange();
		result.setStart(log().querySelector(".house-answer")!.firstChild!, 5);
		return result;
	});
	Object.defineProperty(document, "caretRangeFromPoint", {
		configurable: true,
		value: hit,
	});
	try {
		log().scrollTop = 422;
		click("B");
		expect(hit).toHaveBeenCalledOnce();
		width = 270;
		click("A •");
		expect(log().scrollTop).toBe(537);
		// The scroll caused by restoration is not a fresh reading position.
		fireEvent.scroll(log());
		click("B");
		expect(hit).toHaveBeenCalledOnce();
		act(() => fake.update([{ ...job, answer: "짧게" }]));
		click("A •");
		expect(log().scrollTop).toBe(90 + (422 - 90) * 1.5);
	} finally {
		if (caret) Object.defineProperty(document, "caretRangeFromPoint", caret);
		else Reflect.deleteProperty(document, "caretRangeFromPoint");
		range.mockRestore();
		rect.mockRestore();
	}
});

it("returns focus to the reader when a focused stop control goes away", async () => {
	await openRoom();
	const job = {
		who: "A",
		id: "A",
		task: "검토",
		start: Date.now(),
		phase: "작업 중",
		state: "running",
	};
	act(() => fake.update([job]));
	click("A 작업 내역");
	const stop = screen.getByRole("button", { name: "작업 중단" });
	stop.focus();
	expect(stop).toHaveFocus();
	act(() =>
		fake.update([
			{ ...job, state: "done", end: Date.now(), phase: "작업 완료" },
		]),
	);
	expect(screen.getByRole("region", { name: "A 작업 기록" })).toHaveFocus();
	expect(fake.start).not.toHaveBeenCalled();
});

const clockMocks = () =>
	vi.useFakeTimers({
		toFake: [
			"Date",
			"setTimeout",
			"clearTimeout",
			"setInterval",
			"clearInterval",
		],
	});

it("updates the visible clock without rendering the entire room, and sleeps when scrolled away", async () => {
	await openRoom();
	clockMocks();
	const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
	let inView: ((shown: boolean) => void) | undefined;
	const detached = vi.fn();
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(readonly change: (entries: object[]) => void) {}
			observe(target: Element) {
				inView = (shown) =>
					this.change([
						{
							target,
							isIntersecting: shown,
							boundingClientRect: new DOMRect(0, 0, 44, 16),
						},
					]);
			}
			disconnect = detached;
		},
	);
	try {
		const job = {
			who: "A",
			id: "live",
			state: "running",
			task: "표시 확인",
			start: Date.now() - 750,
			model: "local",
			phase: "진행 중",
		};
		const actor = screen.getByRole("button", { name: "A 작업 내역" });
		act(() => fake.update([job]));
		act(() => inView?.(true));
		fake.menu.mockClear();
		for (let i = 0; i < 5; i++) act(() => vi.advanceTimersByTime(1000));
		expect(actor).toHaveAccessibleDescription(/00:05 경과/);
		expect.soft(fake.menu).not.toHaveBeenCalled();
		act(() => inView?.(false));
		expect.soft(vi.getTimerCount()).toBe(0);
		act(() => vi.advanceTimersByTime(7000));
		fireEvent.focus(actor);
		expect(actor).toHaveAccessibleDescription(/00:12 경과/);
		expect(vi.getTimerCount()).toBe(0);
		act(() => inView?.(true));
		expect(actor).toHaveAccessibleDescription(/00:12 경과/);
		act(() => vi.advanceTimersByTime(250));
		expect(actor).toHaveAccessibleDescription(/00:13 경과/);
		hidden.mockReturnValue(true);
		fireEvent(document, new Event("visibilitychange"));
		expect(vi.getTimerCount()).toBe(0);
		act(() => vi.advanceTimersByTime(3600000));
		hidden.mockReturnValue(false);
		fireEvent(document, new Event("visibilitychange"));
		expect(actor).toHaveAccessibleDescription(/01:00:13 경과/);
		act(() => fake.update([]));
		expect(detached).toHaveBeenCalled();
		// The browser may have queued one last notification before disconnect.
		act(() => inView?.(true));
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		cleanup();
		vi.unstubAllGlobals();
		hidden.mockRestore();
		vi.useRealTimers();
	}
});

it("does not spin a timer for a partial job without a start time", async () => {
	await openRoom();
	clockMocks();
	try {
		act(() => fake.update([{ who: "B", state: "running" }]));
		expect(
			screen.getByRole("button", { name: "B 작업 내역" }),
		).toHaveAccessibleDescription(/--:-- 경과/);
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		cleanup();
		vi.useRealTimers();
	}
});

it("expires each finished badge at its deadline without waking the room every second", async () => {
	await openRoom();
	clockMocks();
	const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
	const repeat = vi.spyOn(window, "setInterval");
	try {
		const a = screen.getByRole("button", { name: "A 작업 내역" });
		const b = screen.getByRole("button", { name: "B 작업 내역" });
		const now = Date.now();
		const done = {
			id: "a",
			who: "A",
			state: "done",
			task: "완료 확인",
			start: now - 180000,
			end: now - 176890,
			phase: "작업 완료",
		};
		const failed = {
			...done,
			id: "b",
			who: "B",
			state: "failed",
			end: now - 175450,
			phase: "오류",
		};
		act(() => fake.update([done, failed]));
		expect.soft(repeat).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(1);
		act(() => vi.advanceTimersByTime(3109));
		expect(a).toHaveTextContent("작업 완료");
		act(() => vi.advanceTimersByTime(1));
		expect.soft(a).not.toHaveTextContent("작업 완료");
		expect(b).toHaveTextContent("작업 실패");
		expect(vi.getTimerCount()).toBe(1);
		act(() => vi.advanceTimersByTime(1440));
		expect(b).not.toHaveTextContent("작업 실패");
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		cleanup();
		repeat.mockRestore();
		hidden.mockRestore();
		vi.useRealTimers();
	}
});

it("clears only a finished badge while another worker is still running", async () => {
	await openRoom();
	clockMocks();
	const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
	try {
		const now = Date.now();
		const running = {
			id: "b",
			who: "B",
			state: "running",
			task: "그대로 진행",
			start: now - 1250,
			phase: "진행 중",
		};
		const done = {
			...running,
			id: "a",
			who: "A",
			state: "done",
			start: now - 195000,
			end: now - 179600,
			phase: "작업 완료",
		};
		act(() => fake.update([done, running]));
		const a = screen.getByRole("button", { name: "A 작업 내역" });
		const b = screen.getByRole("button", { name: "B 작업 내역" });
		expect(a).toHaveTextContent("작업 완료");
		act(() => vi.advanceTimersByTime(400));
		expect(a).not.toHaveTextContent("작업 완료");
		expect(b).toHaveTextContent("작업 중");
		expect(allowed("naia-before-deploy")).toBe(false);
		act(() => fake.update([{ ...running, end: Date.now(), state: "done" }]));
		expect(b).toHaveTextContent("작업 완료");
		vi.setSystemTime(Date.now() + 181000);
		fireEvent(window, new Event("pageshow"));
		expect(b).not.toHaveTextContent("작업 완료");
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		cleanup();
		hidden.mockRestore();
		vi.useRealTimers();
	}
});

it("sleeps without work and restores elapsed time and expiry after visibility changes", async () => {
	const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
	try {
		await openRoom();
		clockMocks();
		const worker = screen.getByRole("button", { name: "A 작업 내역" });
		const job = {
			who: "A",
			id: "A",
			state: "running",
			task: "test",
			model: "mock",
			start: Date.now(),
			phase: "진행 중",
		};
		expect(vi.getTimerCount()).toBe(0);
		act(() => fake.update([job]));
		expect(vi.getTimerCount()).toBe(1);
		act(() => vi.advanceTimersByTime(3000));
		expect(worker).toHaveAccessibleDescription(/00:03 경과/);
		function visibility(hide: boolean) {
			hidden.mockReturnValue(hide);
			fireEvent(document, new Event("visibilitychange"));
		}
		visibility(true);
		expect(vi.getTimerCount()).toBe(0);
		act(() => vi.advanceTimersByTime(30000));
		visibility(false);
		visibility(false);
		expect(vi.getTimerCount()).toBe(1);
		expect(worker).toHaveAccessibleDescription(/00:33 경과/);
		act(() => fake.update([{ ...job, state: "done", end: Date.now() }]));
		act(() => vi.advanceTimersByTime(179000));
		expect(worker).toHaveTextContent("작업 완료");
		act(() => vi.advanceTimersByTime(1000));
		expect(worker).not.toHaveTextContent("작업 완료");
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		cleanup();
		hidden.mockRestore();
		vi.useRealTimers();
	}
});

it("never redirects a hidden question when an individual recipient is changed", async () => {
	await openRoom();
	click("공통 질문");
	type();
	click("개별 지시");
	click("A 선택");
	click("B 선택");
	type();
	click("공통 질문 초안 열기");
	expect(screen.getByRole("textbox", { name: "A" })).toHaveValue("synthetic");
	click("A 선택");
	expect(screen.getByRole("textbox", { name: "받는 사람 선택" })).toHaveValue(
		"synthetic",
	);
	expect(screen.getByRole("button", { name: "보내기 ↑" })).toBeDisabled();
	click("B 초안 열기");
	expect(screen.getByRole("textbox", { name: "B" })).toHaveValue("synthetic");
	click("A 선택");
	expect(
		screen.getAllByRole("textbox").map((input) => input.dataset.owner),
	).toEqual(["A", "B"]);
	expect(fake.start).not.toHaveBeenCalled();
});

it("lets the owner add a busy worker explicitly from history", async () => {
	await openRoom();
	click("공통 질문");
	type();
	act(() =>
		fake.update([
			{
				id: "B",
				who: "B",
				task: "one",
				start: Date.now(),
				state: "running",
				phase: "진행 중",
			},
		]),
	);
	click("B 작업 내역");
	click("작업 담당으로 선택");
	act(() => fake.update([]));
	expect(screen.getByRole("textbox", { name: "A, B" })).toHaveValue(
		"synthetic",
	);
});

it("reopens a stopped individual instruction only for its owner without overwriting a different draft", async () => {
	await openRoom();
	type();
	const past = {
		id: "B",
		who: "B",
		task: "stopped task",
		start: Date.now(),
		end: Date.now(),
		state: "stopped",
		phase: "작업 중단",
		askOnly: false,
	};
	act(() => fake.update([past]));
	click("B 작업 내역");
	click("입력창에 복원");
	const field = screen.getByRole("textbox", { name: "B" });
	expect(field).toHaveValue("stopped task");
	expect(field).toHaveFocus();
	expect(allowed("naia-before-deploy")).toBe(false);
	expect(fake.start).not.toHaveBeenCalled();
	click("A 초안 열기");
	expect(screen.getByRole("textbox", { name: "A" })).toHaveValue("synthetic");
	click("B 작업 내역");
	expect(screen.getByRole("button", { name: "입력창에 복원" })).toBeDisabled();
	expect(fake.start).not.toHaveBeenCalled();
});

it("links each active actor to its own preview and removes expired descriptions", async () => {
	await openRoom();
	const a = screen.getByRole("button", { name: "A 작업 내역" });
	const b = screen.getByRole("button", { name: "B 작업 내역" });
	const jobs = ["A", "B"].map((who) => ({
		who,
		id: who,
		state: "running",
		provider: "fixture",
		model: `model-${who}`,
		start: Date.now(),
		task: `task-${who}`,
		phase: "진행 중",
		reported: true,
	}));
	act(() => fake.update(jobs));
	expect(screen.getByRole("button", { name: "A 선택" })).toBeEnabled();
	expect(a).toHaveAccessibleDescription(/model-A.*task-A.*경과/);
	expect(b).toHaveAccessibleDescription(/model-B.*task-B.*경과/);
	act(() =>
		fake.update([
			{ ...jobs[0], state: "done", end: Date.now() - 181000 },
			jobs[1],
		]),
	);
	expect(a).not.toHaveAttribute("aria-describedby");
	expect(b).toHaveAccessibleDescription(/model-B.*task-B.*경과/);
});

it("retains the chosen recipient until the draft and active task finish", async () => {
	const changeAvatar = await openRoom();
	click("공통 질문");
	click("A 선택");
	click("B 선택");
	type();
	await act(async () => changeAvatar());
	expect(screen.getByRole("textbox", { name: "B" })).toHaveValue("synthetic");
	expect(allowed("naia-house-busy")).toBe(false);
	expect(allowed("naia-before-deploy")).toBe(false);
	fake.start.mockImplementationOnce(async () => {
		fake.update([{ who: "B", state: "running" }]);
	});
	await act(async () => {
		click("1명에게 보내기 ↑");
	});
	expect(fake.start).toHaveBeenCalledWith(
		[{ who: "B", task: "synthetic", choice: undefined, project: false }],
		true,
	);
	expect(screen.queryByRole("button", { name: "C 선택" })).toBeNull();
	expect(allowed("naia-house-busy")).toBe(false);
	act(() => fake.update([]));
	expect(screen.getByRole("button", { name: "C 선택" })).toBeInTheDocument();
	expect(allowed("naia-house-busy")).toBe(true);
	act(() => fake.notice("저장 실패"));
	expect(screen.getByRole("alert")).toHaveTextContent("저장 실패");
});

it("keeps explicitly selected busy recipients while a common draft is edited", async () => {
	await openRoom();
	click("공통 질문");
	click("B 선택");
	act(() => fake.update([{ who: "A", state: "running" }]));
	type();
	act(() => fake.update([]));
	expect(screen.getByRole("textbox", { name: "A, B" })).toHaveValue(
		"synthetic",
	);
	await act(async () => {
		click("2명에게 보내기 ↑");
	});
	expect(fake.start).toHaveBeenCalledWith(
		["A", "B"].map((who) => ({
			who,
			task: "synthetic",
			choice: undefined,
			project: false,
		})),
		true,
	);
});

it("keeps individual input available through three streams and offers queue cancellation", async () => {
	await openRoom();
	const tasks = ["running", "running", "running", "queued"].map((state, i) => ({
		who: "A",
		task: "work " + i,
		id: "job" + i,
		model: "test",
		state,
		phase: state,
		start: Date.now(),
	}));
	act(() => fake.update(tasks));
	expect(screen.getByText("진행 3 · 대기 1")).toBeInTheDocument();
	type();
	await act(async () => click("1명에게 보내기 ↑"));
	expect(fake.start).toHaveBeenCalledTimes(1);
	click("A 작업 내역");
	expect(screen.getByRole("button", { name: "대기 취소" })).toBeEnabled();
	expect(screen.getAllByRole("button", { name: "작업 중단" })).toHaveLength(3);
});

it("preserves individual typing begun during a slow mobile roster refresh", async () => {
	const changeAvatar = await openRoom();
	click("A 선택");
	click("B 선택");
	let done!: (value: { limit: number }) => void;
	fake.capacity.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				done = resolve;
			}),
	);
	changeAvatar();
	type();
	await act(async () => done({ limit: 2 }));
	expect(screen.getByRole("textbox", { name: "B" })).toHaveValue("synthetic");
});

it("keeps individual work out of a pending common question when switching modes", async () => {
	await openRoom();
	click("공통 질문");
	click("B 선택");
	type();
	click("개별 지시");
	fireEvent.change(screen.getByRole("textbox", { name: "A" }), {
		target: { value: "individual" },
	});
	fake.start.mockImplementationOnce(async () => {
		fake.update([{ who: "A", state: "running" }]);
	});
	await act(async () => {
		click("1명에게 보내기 ↑");
	});
	click("공통 질문");
	act(() => fake.update([]));
	expect(screen.getByRole("textbox", { name: "B" })).toHaveValue("synthetic");
});
