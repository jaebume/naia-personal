// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at ebbcc67bebbec949851de6be52f9e31377b19d04 · Apache-2.0
// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCascadeAvatarStore } from "../../stores/cascade-avatar";
import { VideoAvatarCanvas } from "../VideoAvatarCanvas";

const mockInvoke = vi.hoisted(() => vi.fn());
const mockToLocalBlobUrl = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => mockInvoke(...args),
}));
vi.mock("../../lib/adk-store", () => ({
	getAdkPath: () => "D:\\alpha-adk",
	toLocalBlobUrl: (...args: unknown[]) => mockToLocalBlobUrl(...args),
}));
const manifest = btoa(
	JSON.stringify({
		nva_version: "0.2",
		canvas: { width: 406, height: 720 },
		animations: {
			idle: { clip: "clips/body.webm", loop: true, can_talk: false },
		},
		vrm_slots: {
			profile: {
				generation_mode: "prebaked_webm_only",
				default_locale: "ko-KR",
			},
			visemes: { aiueo: { clip: "clips/viseme-aiueo.webm" } },
			speech: {},
		},
	}),
);

describe("VideoAvatarCanvas pre-baked contract", () => {
	beforeEach(() => {
		mockInvoke.mockImplementation((command: string) =>
			command === "read_local_binary"
				? Promise.resolve(manifest)
				: Promise.reject(new Error(command)),
		);
		mockToLocalBlobUrl.mockResolvedValue("blob:nva-asset");
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		Object.defineProperty(URL, "revokeObjectURL", {
			configurable: true,
			value: vi.fn(),
		});
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		useCascadeAvatarStore.getState().setRenderer(null);
	});

	it("only times out a stalled room seat while visible and clears both timers when closed", () => {
		vi.useFakeTimers();
		const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
		mockInvoke.mockImplementation(() => new Promise(() => {}));
		const report = vi.fn();
		try {
			const view = render(
				<VideoAvatarCanvas
					nvaModel="test"
					roomMood="neutral"
					onRoomIssue={report}
				/>,
			);
			const status = () =>
				view.container.querySelector("[data-video-avatar-status]");
			act(() => vi.advanceTimersByTime(20000));
			expect(status()).toBeNull();
			hidden.mockReturnValue(false);
			act(() => {
				document.dispatchEvent(new Event("visibilitychange"));
			});
			act(() => vi.advanceTimersByTime(399));
			expect(status()).toBeNull();
			act(() => vi.advanceTimersByTime(1));
			expect(status()).toHaveTextContent("준비 중");
			act(() => vi.advanceTimersByTime(11600));
			expect(status()).toHaveTextContent("표시 실패");
			expect(report).toHaveBeenLastCalledWith("test", true);
			view.rerender(
				<VideoAvatarCanvas
					key="again"
					nvaModel="test"
					roomMood="neutral"
					onRoomIssue={report}
				/>,
			);
			expect(report).toHaveBeenLastCalledWith("test", false);
			view.unmount();
			report.mockClear();
			act(() => vi.advanceTimersByTime(20000));
			expect(report).not.toHaveBeenCalled();
			expect(useCascadeAvatarStore.getState().renderer).toBeNull();
		} finally {
			hidden.mockRestore();
			vi.useRealTimers();
		}
	});

	it("loads WebM slots without probing or starting cascade", async () => {
		const { container } = render(<VideoAvatarCanvas nvaModel="naia" />);
		await vi.waitFor(() =>
			expect(container.querySelector("[data-video-avatar]")).toHaveAttribute(
				"data-video-avatar-mode",
				"prebaked",
			),
		);
		expect(
			container.querySelector("[data-video-avatar-prebaked]"),
		).toBeTruthy();
		expect(mockInvoke).not.toHaveBeenCalledWith(
			"start_voxcpm2",
			expect.anything(),
		);
		expect(useCascadeAvatarStore.getState().renderer).toBeTruthy();
	});

	it("works without a detected GPU because no GPU probe is made", async () => {
		const { container } = render(<VideoAvatarCanvas nvaModel="naia" />);
		await vi.waitFor(() =>
			expect(container.querySelector("[data-video-avatar]")).toHaveAttribute(
				"data-video-avatar-loaded",
				"true",
			),
		);
		expect(new Set(mockInvoke.mock.calls.map(([command]) => command))).toEqual(
			new Set(["read_local_binary"]),
		);
	});
});
