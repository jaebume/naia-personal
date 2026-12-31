// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { capturedOnChunk, capturedRequests, setupChatAreaTests } from "./chat-area-fixture";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setWebAssetsModeForTests } from "../../lib/web-runtime/web-assets";
import { resetWebAdkStatusForTests, setWebAdkStatus } from "../../lib/web-runtime/web-adk-status";
import { useChatStore } from "../../stores/chat";
import { ChatArea } from "../ChatArea";

setupChatAreaTests();
describe("ChatArea immediate user message visibility and ordering", () => {
	beforeEach(() => {
		setWebAdkStatus({ phase: "ready" });
		localStorage.setItem("naia-config", JSON.stringify({
			provider: "codex", model: "gpt-6.3-astra", ttsEnabled: false, locale: "ko",
		}));
	});
	afterEach(() => {
		resetWebAdkStatusForTests();
		setWebAssetsModeForTests(null);
	});

	it.each([
		["floating", false], ["rail", false], ["floating", true], ["rail", true],
	] as const)(
		"shows the user synchronously above progress and the response in %s (web=%s)",
		async (variant, web) => {
			setWebAssetsModeForTests(web);
			useChatStore.getState().setLocalSessionId("ordered-" + variant + "-" + web);
			const { container } = render(<ChatArea variant={variant} />);
			const log = container.querySelector<HTMLElement>(".chat-messages")!;
			// JSDOM has no layout. Give this log measurable growth so we can
			// assert the automatic scroll, including when a user scrolls up.
			Object.defineProperty(log, "scrollHeight", {value: 920, configurable: true});
			Object.defineProperty(log, "clientHeight", {value: 360});
			const input = screen.getByRole("textbox");

			fireEvent.change(input, { target: { value: "내가 보낸 메시지가 먼저 보여야 해" } });
			// Submit WITHOUT awaiting async microtasks — user message must enter store immediately!
			fireEvent.keyDown(input, { key: "Enter", code: "Enter" });

			const storeMessagesImmediate = useChatStore.getState().messages;
			expect(storeMessagesImmediate.some((m) => m.role === "user" && m.content === "내가 보낸 메시지가 먼저 보여야 해")).toBe(true);

			const userBubble = container.querySelector(".chat-message.user");
			expect(userBubble).not.toBeNull();
			expect(userBubble?.textContent).toContain("내가 보낸 메시지가 먼저 보여야 해");

			await waitFor(() => expect(capturedRequests).toHaveLength(1));
			const requestId = capturedRequests[0].requestId;
			const outputStage = container.querySelector(".chat-output-stage");
			expect(outputStage).not.toBeNull();
			expect(outputStage?.getAttribute("data-stage")).toBe("thinking");

			// User message must appear ABOVE the thinking indicator in DOM order
			const orderToThinking = userBubble!.compareDocumentPosition(outputStage!);
			expect(orderToThinking & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

			// Once streaming starts, user message must remain ABOVE the assistant streaming bubble
			act(() => capturedOnChunk?.({
				type: "text", requestId, text: "네, 바로 보이도록 처리했어요!",
			}));
			await waitFor(() => expect(container.querySelector(".chat-message.assistant.streaming")).not.toBeNull());
			const assistantStreaming = container.querySelector(".chat-message.assistant.streaming");
			expect(assistantStreaming).not.toBeNull();
			const orderToStreaming = userBubble!.compareDocumentPosition(assistantStreaming!);
			expect(orderToStreaming & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

			act(() => capturedOnChunk?.({type: "finish", requestId}));
			await waitFor(() => expect(log.scrollTop).toBe(920));
			log.scrollTop = 33;
			fireEvent.scroll(log);
			Object.defineProperty(log, "scrollHeight", {value: 1200});
			act(() => useChatStore.getState().addMessage({role: "assistant", content: "이어지는 답변"}));
			await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
			expect(log.scrollTop).toBe(33);
			act(() => useChatStore.getState().addMessage({role: "user", content: "내가 쓴 새 메시지"}));
			expect(log.scrollTop).toBe(1200);
			log.scrollTop = 22;
			fireEvent.scroll(log);
			act(() => useChatStore.getState().setLocalSessionId("other-room"));
			expect(log.scrollTop).toBe(1200);
		},
	);
});
