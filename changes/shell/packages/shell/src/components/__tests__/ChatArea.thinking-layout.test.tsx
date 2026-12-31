// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { capturedOnChunk, capturedRequests, setupChatAreaTests } from "./chat-area-fixture";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setWebAssetsModeForTests } from "../../lib/web-runtime/web-assets";
import { resetWebAdkStatusForTests, setWebAdkStatus } from "../../lib/web-runtime/web-adk-status";
import { ChatArea } from "../ChatArea";

setupChatAreaTests();
describe("ChatArea thinking outputStage layout (no empty cursor bubble)", () => {
	beforeEach(() => {
		setWebAdkStatus({ phase: "ready" });
		localStorage.setItem("naia-config", JSON.stringify({
			provider: "codex", model: "gpt-6.3-astra", ttsEnabled: true, locale: "ko",
		}));
	});
	afterEach(() => {
		resetWebAdkStatusForTests();
		setWebAssetsModeForTests(null);
	});

	it.each([true, false])("only renders a blinking cursor once the first token arrives (web=%s)", async (web) => {
		setWebAssetsModeForTests(web);
		const { container } = render(<ChatArea />);
		const input = screen.getByRole("textbox");
		fireEvent.change(input, { target: { value: "자기소개 줄래?" } });
		fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
		await waitFor(() => expect(capturedRequests).toHaveLength(1));
		const requestId = capturedRequests[0].requestId;

		const outputStage = container.querySelector(
			"output.chat-output-stage, button.chat-output-stage[data-testid='chat-live-progress']",
		);
		expect(outputStage).not.toBeNull();
		expect(outputStage?.getAttribute("aria-live")).toBe("polite");
		expect(outputStage?.textContent?.trim()).toBeTruthy();
		expect(outputStage?.getAttribute("data-stage")).toBe("thinking");

		// No empty blinking cursor or empty streaming bubble above outputStage
		expect(container.querySelector(".cursor-blink")).toBeNull();
		expect(container.querySelector(".chat-message.assistant.streaming")).toBeNull();

		act(() => capturedOnChunk?.({
			type: "text", requestId, text: "안녕하세요, 대표님!",
		}));
		await waitFor(() => expect(container.querySelector(".chat-message.assistant.streaming .message-content .cursor-blink")).not.toBeNull());
		act(() => capturedOnChunk?.({ type: "finish", requestId }));
		await waitFor(() => expect(container.querySelector(".cursor-blink")).toBeNull());
	});
});
