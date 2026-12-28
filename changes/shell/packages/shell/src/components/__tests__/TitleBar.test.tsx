// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TitleBar } from "../TitleBar";

const native = vi.hoisted(() => ({
	startDragging: vi.fn(),
	isMaximized: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native }));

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
		expect(opener.textContent).toMatch(/4명 작업 중.*내역 확인.*배치 미저장/);
		rerender(<TitleBar {...controls} houseBusy={1} houseDecorIssue />);
		expect(opener.textContent).toContain("1명 작업 중");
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
		fireEvent.click(screen.getByTitle("채팅 보이기 (Ctrl+B)"));
		expect(controls.onToggleApp).toHaveBeenCalledOnce();
		expect(controls.onHouse).toHaveBeenCalledOnce();
		expect(native.isMaximized).not.toHaveBeenCalled();
		expect(native.startDragging).not.toHaveBeenCalled();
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
