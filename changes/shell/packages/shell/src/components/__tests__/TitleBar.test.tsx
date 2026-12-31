// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "../../lib/i18n";

const {
	mockMinimize,
	mockMaximize,
	mockUnmaximize,
	mockIsMaximized,
	mockClose,
	mockStartDragging,
} = vi.hoisted(() => ({
	mockMinimize: vi.fn(),
	mockMaximize: vi.fn(),
	mockUnmaximize: vi.fn(),
	mockIsMaximized: vi.fn<() => Promise<boolean>>(),
	mockClose: vi.fn(),
	mockStartDragging: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({
	getCurrentWindow: () => ({
		minimize: mockMinimize,
		maximize: mockMaximize,
		unmaximize: mockUnmaximize,
		isMaximized: mockIsMaximized,
		close: mockClose,
		startDragging: mockStartDragging,
	}),
}));

import { TitleBar } from "../TitleBar";

function stubNavigatorPlatform(platform: string, userAgent: string) {
	vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
	vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
}

describe("TitleBar platform window controls and shortcut labels", () => {
	beforeEach(() => {
		mockMinimize.mockReset();
		mockMaximize.mockReset();
		mockUnmaximize.mockReset();
		mockIsMaximized.mockReset();
		mockIsMaximized.mockResolvedValue(false);
		mockClose.mockReset();
		mockStartDragging.mockReset();
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("renders Windows/Linux button order on the right with Ctrl+B shortcut tooltip", () => {
		stubNavigatorPlatform(
			"Linux x86_64",
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15",
		);
		const onToggleApp = vi.fn();
		const { container, rerender } = render(
			<TitleBar appVisible={true} onToggleApp={onToggleApp} title="Naia" />,
		);

		const bar = container.querySelector(".titlebar");
		expect(bar).not.toHaveClass("titlebar--macos");
		expect(bar?.getAttribute("data-titlebar-platform")).toBe("other");
		expect(container.querySelector("[data-macos-window-controls]")).toBeNull();

		const buttons = screen.getAllByRole("button");
		expect(buttons.map((b) => b.getAttribute("title"))).toEqual([
			`${t("hardkoG1a.titleBar.hideChat")} (Ctrl+B)`,
			t("hardkoG1a.titleBar.minimize"),
			t("hardkoG1a.titleBar.maximize"),
			t("hardkoG1a.close"),
		]);

		rerender(
			<TitleBar appVisible={false} onToggleApp={onToggleApp} title="Naia" />,
		);
		expect(screen.getByTitle(`${t("hardkoG1a.titleBar.showChat")} (Ctrl+B)`)).toBeInTheDocument();
	});

	it("renders left-side macOS traffic lights (close -> minimize -> maximize) and ⌘B tooltip on Darwin", async () => {
		stubNavigatorPlatform(
			"",
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
		);
		const onToggleApp = vi.fn();
		const { container, rerender } = render(
			<TitleBar appVisible={true} onToggleApp={onToggleApp} title="Studio" />,
		);

		const bar = container.querySelector(".titlebar");
		expect(bar).toHaveClass("titlebar--macos");
		expect(bar?.getAttribute("data-titlebar-platform")).toBe("macos");

		const trafficGroup = container.querySelector(
			"[data-macos-window-controls='true']",
		);
		expect(trafficGroup).not.toBeNull();

		const buttons = screen.getAllByRole("button");
		expect(buttons.map((b) => b.getAttribute("title"))).toEqual([
			t("hardkoG1a.close"),
			t("hardkoG1a.titleBar.minimize"),
			t("hardkoG1a.titleBar.maximize"),
			`${t("hardkoG1a.titleBar.hideChat")} (⌘B)`,
		]);
		expect(
			buttons.slice(0, 3).map((b) => b.getAttribute("data-macos-traffic")),
		).toEqual(["close", "minimize", "maximize"]);

		const [closeButton, minimizeButton, maximizeButton, toggleButton] = buttons;
		expect(closeButton).toBeDefined();
		expect(minimizeButton).toBeDefined();
		expect(maximizeButton).toBeDefined();
		expect(toggleButton).toBeDefined();

		// Clicking traffic lights triggers Tauri window actions and never starts dragging.
		fireEvent.mouseDown(closeButton!);
		fireEvent.click(closeButton!);
		expect(mockClose).toHaveBeenCalledTimes(1);
		expect(mockStartDragging).not.toHaveBeenCalled();

		fireEvent.click(minimizeButton!);
		expect(mockMinimize).toHaveBeenCalledTimes(1);

		fireEvent.click(maximizeButton!);
		await waitFor(() => {
			expect(mockMaximize).toHaveBeenCalledTimes(1);
		});

		fireEvent.click(toggleButton!);
		expect(onToggleApp).toHaveBeenCalledTimes(1);

		rerender(
			<TitleBar appVisible={false} onToggleApp={onToggleApp} title="Studio" />,
		);
		expect(screen.getByTitle(`${t("hardkoG1a.titleBar.showChat")} (⌘B)`)).toBeInTheDocument();

		// Dragging and double-clicking the titlebar surface still work on macOS.
		fireEvent.mouseDown(bar!, { detail: 1 });
		expect(mockStartDragging).toHaveBeenCalledTimes(1);

		mockIsMaximized.mockResolvedValueOnce(true);
		fireEvent.mouseDown(bar!, { detail: 2 });
		await waitFor(() => {
			expect(mockUnmaximize).toHaveBeenCalledTimes(1);
		});
	});
});

const props = () => ({
	appVisible: true,
	onToggleApp: vi.fn(),
	onHouse: vi.fn(),
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("UC-HOUSE title bar", () => {
	const initialLocale = getLocale();
	beforeEach(async () => { await setLocale("ko"); });
	afterEach(async () => { await setLocale(initialLocale); });
	it("localizes the guest controls and task count", async () => {
		await setLocale("en");
		render(<TitleBar {...props()} onTeam={vi.fn()} houseBusy={3} />);
		expect(screen.getByRole("button", { name: "Invite or remove avatars" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Work together" })).toBeInTheDocument();
		expect(screen.getByTitle("Open Naia’s home").textContent).toContain("Tasks 3");
	});
	it("keeps both save warnings and the active count independent outside the room", () => {
		const controls = props();
		const { rerender } = render(
			<TitleBar
				{...controls}
				houseBusy={4}
				houseHistoryIssue
				houseDecorIssue
			/>,
		);
		const opener = screen.getByTitle("나이아의 집 열기");
		// One avatar can own several jobs. The title counts jobs, not people.
		expect(opener.textContent).toMatch(/작업 4건.*내역 확인.*배치 미저장/);
		rerender(<TitleBar {...controls} houseBusy={1} houseDecorIssue />);
		expect(opener.textContent).toContain("작업 1건");
		expect(opener.textContent).not.toContain("내역 확인");
		expect(opener.textContent).toContain("배치 미저장");
		rerender(<TitleBar {...controls} houseHistoryIssue />);
		expect(opener.textContent).not.toMatch(/작업 중|배치 미저장/);
		expect(opener.textContent).toContain("내역 확인");
		rerender(<TitleBar {...controls} />);
		expect(opener.textContent).toBe("나이아의 집");
	});

	it("opens the room separately from chat visibility and window gestures", () => {
		const controls = props();
		render(<TitleBar {...controls} appVisible={false} />);
		const opener = screen.getByTitle("나이아의 집 열기");
		fireEvent.mouseDown(opener.querySelector("svg") ?? opener, { detail: 2 });
		fireEvent.click(opener);
		expect(controls.onHouse).toHaveBeenCalledOnce();
		expect(controls.onToggleApp).not.toHaveBeenCalled();
		fireEvent.click(screen.getByTitle(new RegExp(t("hardkoG1a.titleBar.showChat"))));
		expect(controls.onToggleApp).toHaveBeenCalledOnce();
		expect(controls.onHouse).toHaveBeenCalledOnce();
		expect(mockIsMaximized).not.toHaveBeenCalled();
		expect(mockStartDragging).not.toHaveBeenCalled();
	});

	it("restores a lost focus on close without taking focus from a draft", () => {
		const controls = props();
		const view = (open: boolean) => (
			<>
				<TitleBar {...controls} houseOpen={open} />
				<input aria-label="대화 입력" />
			</>
		);
		const { rerender } = render(view(true));
		const room = screen.getByTitle("나이아의 집 닫기");
		expect(room.getAttribute("aria-expanded")).toBe("true");
		rerender(view(false));
		expect(document.activeElement).toBe(room);
		expect(room.getAttribute("aria-expanded")).toBe("false");
		rerender(view(true));
		const draft = screen.getByRole("textbox");
		draft.focus();
		rerender(view(false));
		expect(document.activeElement).toBe(draft);
	});
});
