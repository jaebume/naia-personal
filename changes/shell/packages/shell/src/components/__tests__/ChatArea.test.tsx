// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupChatAreaTests, FakeSpeechRecognition, capturedRequests, mockInvoke, mockSendAppSkills } from "./chat-area-fixture";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getLocale, setLocale } from "../../lib/i18n";
import * as configApi from "../../lib/config";
import { useChatStore } from "../../stores/chat";
import { ChatArea } from "../ChatArea";
import { registerChatAreaCases01 } from "./chat-area-cases-01";
import { registerChatAreaCases02 } from "./chat-area-cases-02";
import { registerChatAreaCases03 } from "./chat-area-cases-03";
import { registerChatAreaCases04 } from "./chat-area-cases-04";
import { registerChatAreaCases05 } from "./chat-area-cases-05";
import { registerChatAreaCases06 } from "./chat-area-cases-06";
import { registerChatAreaCases07 } from "./chat-area-cases-07";

describe("ChatArea", () => {
	setupChatAreaTests();
	registerChatAreaCases01();
	registerChatAreaCases02();
	registerChatAreaCases03();
	registerChatAreaCases04();
	registerChatAreaCases05();
	registerChatAreaCases06();
	registerChatAreaCases07();

	describe("personal desktop sessions", () => {
		const initialLocale = getLocale();
		beforeEach(async () => { await setLocale("ko"); });
		afterEach(async () => { await setLocale(initialLocale); });
		// These cases exercise the editor and the queue with a ready local model.
		// Keep their runtime fixture scoped away from admission and denial tests.
		beforeEach(() => {
			mockInvoke.mockImplementation(async (command: string) => {
				if (command === "ollama_runtime_status") {
					return {
						serverState: "ready_managed",
						reservation: { kind: "local_llm", status: "running", bytes: null },
					};
				}
				if (command === "ollama_model_catalog_list") {
					return { candidates: [{tag: "test"}], contextDefaultTokens: 8192 };
				}
			});
		});

		function submitSample() {
			const input = screen.getByPlaceholderText(/메시지|message/i);
			fireEvent.change(input, { target: { value: "합성 질문 A" } });
			fireEvent.keyDown(input, { key: "Enter" });
		}
		function deploymentAllowed() {
			return window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true}));
		}

		it("prevents deployment while a draft, queue, file or turn is live; releases the guard on unmount", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			const {unmount}=render(<ChatArea />);
			expect(deploymentAllowed()).toBe(true);
			const input=screen.getByPlaceholderText(/메시지|message/i);
			fireEvent.change(input,{target:{value:"draft"}});
			expect(deploymentAllowed()).toBe(false);
			fireEvent.change(input,{target:{value:""}});
			act(()=>{
				useChatStore.getState().enqueueMessage("대기");
				expect(deploymentAllowed()).toBe(false);
				useChatStore.getState().dequeueMessage();
			});
			const sample=Object.assign(new File(["abc"],"pc.txt"),{arrayBuffer:async()=>new TextEncoder().encode("abc").buffer});
			fireEvent.change(document.querySelector('input[type="file"]')!,{target:{files:[sample]}});
			expect(deploymentAllowed()).toBe(false);
			await waitFor(()=>expect(screen.getByText("pc.txt")).toBeDefined());
			expect(deploymentAllowed()).toBe(false);
			fireEvent.click(screen.getByLabelText("첨부 삭제"));
			expect(deploymentAllowed()).toBe(true);
			submitSample();
			await waitFor(()=>expect(capturedRequests).toHaveLength(1));
			expect(deploymentAllowed()).toBe(false);
			unmount();
			expect(deploymentAllowed()).toBe(true);
		});

		it("restores the original typed draft only when its previous chat is reselected",async()=>{
			localStorage.setItem("naia-config",JSON.stringify({provider:"ollama",model:"test"}));
			render(<ChatArea />);
			const previous=useChatStore.getState().localSessionId;
			const input=screen.getByPlaceholderText(/메시지|message/i) as HTMLTextAreaElement;
			fireEvent.change(input,{target:{value:"A only"}});
			act(()=>useChatStore.getState().newConversation());
			expect(input.value).toBe("");
			act(()=>useChatStore.getState().setLocalSessionId(previous));
			expect(input.value).toBe("A only");
			expect(capturedRequests).toHaveLength(0);
		});

		it("never forwards prior workspace messages after an in-place ADK change",async()=>{
			localStorage.setItem("naia-config",JSON.stringify({provider:"ollama",model:"test"}));
			render(<ChatArea />);
			const previous=useChatStore.getState().localSessionId;
			act(()=>{
				useChatStore.getState().addMessage({role:"user",content:"A private question"});
				useChatStore.getState().addMessage({role:"assistant",content:"A private answer"});
				localStorage.setItem("naia-adk-path","/tmp/second");
				window.dispatchEvent(new Event("naia-adk-path-changed"));
			});
			submitSample();
			await waitFor(()=>expect(capturedRequests).toHaveLength(1));
			expect(capturedRequests[0].history).toEqual([]);
			expect(useChatStore.getState().localSessionId).not.toBe(previous);
		});

		it.each(["session", "hide"])("discards a pending microphone result after %s",async(target)=>{
			const voice=await import("../../lib/voice/index");
			const audio=await import("../../lib/audio-player");
			const mic=await import("../../lib/mic-stream");
			const fake={audioInput:{sampleRate:16000},connect:vi.fn().mockResolvedValue(undefined),disconnect:vi.fn()} as unknown as ReturnType<typeof voice.createVoiceSession>;
			vi.spyOn(voice,"createVoiceSession").mockReturnValue(fake);
			vi.spyOn(audio,"createAudioPlayer").mockReturnValue({destroy:vi.fn()} as unknown as ReturnType<typeof audio.createAudioPlayer>);
			let allow!:(stream:Awaited<ReturnType<typeof mic.createMicStream>>)=>void;
			vi.spyOn(mic,"createMicStream").mockImplementation(()=>new Promise(resolve=>{allow=resolve}));
			localStorage.setItem("naia-config",JSON.stringify({provider:"nextain",model:"azure-realtime",naiaKey:"test-only"}));
			const { rerender } = render(<ChatArea />);
			fireEvent.click(document.querySelector(".chat-voice-btn")!);
			await waitFor(()=>expect(allow).toBeDefined());
			expect(deploymentAllowed()).toBe(false);
			if (target === "hide") rerender(<ChatArea panelVisible={false} />);
			else act(()=>useChatStore.getState().newConversation());
			const stream={start:vi.fn(),stop:vi.fn()};
			await act(async()=>{allow(stream)});
			act(()=>fake.onInputTranscript?.("old transcript"));
			expect(stream.start).not.toHaveBeenCalled();
			expect(stream.stop).toHaveBeenCalled();
			expect(useChatStore.getState().messages).toEqual([]);
			expect(deploymentAllowed()).toBe(true);
		});

		it.each(["session","workspace"])("does not forward delayed speech across a %s switch", async (target) => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test",sttProvider:"web-speech",ttsEnabled:true}));
			Object.defineProperty(window,"SpeechRecognition",{configurable:true,value:FakeSpeechRecognition});
			render(<ChatArea />);
			fireEvent.click(document.querySelector(".chat-voice-btn")!);
			await waitFor(() => expect(FakeSpeechRecognition.latest?.start).toHaveBeenCalled());
			const speech = FakeSpeechRecognition.latest!;
			expect(deploymentAllowed()).toBe(false);
			const result = Object.assign([{ transcript: "첫 대화의 음성", confidence: 1 }], { isFinal: true });
			act(() => speech.onresult?.({ resultIndex: 0, results: [result] }));
			act(() => {
				if (target === "session") useChatStore.getState().newConversation();
				else {
					localStorage.setItem("naia-adk-path", "/tmp/second");
					window.dispatchEvent(new Event("naia-adk-path-changed"));
				}
			});
			await act(async () => {await new Promise(resolve => setTimeout(resolve, 410));});
			expect(capturedRequests).toHaveLength(0);
			expect(speech.abort).toHaveBeenCalled();
		});

		it("isolates unsent text and attachments when the workspace changes in place", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"codex",model:"test"}));
			render(<ChatArea />);
			const input = screen.getByPlaceholderText(/메시지|message/i) as HTMLTextAreaElement;
			fireEvent.change(input, {target:{value:"첫 작업실 본문"}});
			const sample = Object.assign(new File(["only A"],"only-a.txt"), {
				arrayBuffer: async () => new TextEncoder().encode("only A").buffer,
			});
			fireEvent.change(document.querySelector('input[type="file"]')!, {target:{files:[sample]}});
			await waitFor(() => expect(document.querySelector(".chat-file-preview")).not.toBeNull());
			act(() => {
				localStorage.setItem("naia-adk-path", "/tmp/second");
				window.dispatchEvent(new Event("naia-adk-path-changed"));
			});
			fireEvent.keyDown(input,{key:"Enter"});
			await act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
			expect(capturedRequests).toHaveLength(0);
			expect(input.value).toBe("");
			expect(document.querySelector(".chat-file-preview")).toBeNull();
		});

		it("holds the next queued message while hidden and resumes once without replacing a draft", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			const {rerender}=render(<ChatArea />);
			submitSample();
			await waitFor(()=>expect(capturedRequests).toHaveLength(1));
			const input = screen.getByPlaceholderText(/메시지|message/i) as HTMLTextAreaElement;
			fireEvent.change(input,{target:{value:"초안 유지"}});
			act(()=>useChatStore.getState().enqueueMessage("다음 작업"));
			rerender(<ChatArea panelVisible={false} />);
			fireEvent.keyDown(window, {key:"Escape"});
			expect(useChatStore.getState().isStreaming).toBe(true);
			act(()=>capturedRequests[0].onChunk({type:"finish",requestId:capturedRequests[0].requestId}));
			await act(async()=>{await new Promise(resolve=>setTimeout(resolve,15));});
			expect(capturedRequests).toHaveLength(1);
			expect(useChatStore.getState().messageQueue).toHaveLength(1);
			expect(deploymentAllowed()).toBe(false);
			rerender(<ChatArea />);
			await waitFor(()=>expect(capturedRequests).toHaveLength(2));
			expect(useChatStore.getState().messageQueue).toHaveLength(0);
			expect(input.value).toBe("초안 유지");
		});

		it("keeps a new typed draft while sending queued text", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			render(<ChatArea />);
			submitSample();
			await waitFor(() => expect(capturedRequests).toHaveLength(1));
			act(() => useChatStore.getState().enqueueMessage("이미 보낸 질문"));
			const input = screen.getByPlaceholderText(/메시지|message/i) as HTMLTextAreaElement;
			fireEvent.change(input,{target:{value:"아직 쓰는 중"}});
			act(() => capturedRequests[0].onChunk({type:"finish",requestId:capturedRequests[0].requestId}));
			await waitFor(() => expect(capturedRequests).toHaveLength(2));
			expect(input.value).toBe("아직 쓰는 중");
		});

		it.each(["cancel", "session", "workspace", "unmount"])("drops a pending send on %s", async (action) => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			let resume!: (ok: boolean) => void;
			mockSendAppSkills.mockImplementationOnce(() => new Promise<boolean>(fn => { resume = fn; }));
			const { unmount } = render(<ChatArea />);
			submitSample();
			await waitFor(() => expect(resume).toBeDefined());
			if (action === "unmount") unmount();
			else if (action === "cancel") fireEvent.keyDown(window, { key: "Escape" });
			else if (action === "session") act(() => useChatStore.getState().newConversation());
			else {
				act(() => {
					useChatStore.getState().enqueueMessage("대기 중인 이전 작업공간 질문");
					window.dispatchEvent(new Event("naia-adk-path-changed"));
				});
				expect(useChatStore.getState().isStreaming).toBe(true);
				localStorage.setItem("naia-adk-path", "/different");
				act(() => { window.dispatchEvent(new Event("naia-adk-path-changed")); });
				expect(useChatStore.getState().messageQueue).toEqual([]);
			}
			await act(async () => resume(true));
			await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
			expect(capturedRequests).toHaveLength(0);
			expect(useChatStore.getState().isStreaming).toBe(false);
		});

		it("releases the stream after a secure-store error without exposing its details", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			render(<ChatArea />);
			const loader = vi.spyOn(configApi, "loadConfigWithSecrets").mockRejectedValueOnce(new Error("synthetic-private-error"));
			try {
				submitSample();
				await waitFor(() => expect(screen.getByText(/대화 설정을 불러오지 못했습니다/)).toBeDefined());
				expect(document.body.textContent).not.toContain("synthetic-private-error");
				expect(useChatStore.getState().isStreaming).toBe(false);
			} finally { loader.mockRestore(); }
		});

		it("shows only the fixed storage warning and keeps it after finish", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test"}));
			render(<ChatArea />);
			submitSample();
			await waitFor(() => expect(capturedRequests).toHaveLength(1));
			const { onChunk, requestId } = capturedRequests[0];
			const warning = "대화 기록을 저장하지 못했습니다. 필요한 답변을 복사해 두세요.";
			act(() => {
				for (const message of ["다른 내부 로그", warning])
					onChunk({type:"log_entry", requestId, level:"warn", timestamp:"test", message});
				onChunk({type:"finish",requestId});
			});
			expect(screen.getByText(warning)).toBeDefined();
			expect(screen.queryByText("다른 내부 로그")).toBeNull();
		});

		it("queues a distinct final voice result once during a turn and releases recognition on unmount", async () => {
			localStorage.setItem("naia-config", JSON.stringify({provider:"ollama",model:"test",sttProvider:"web-speech",ttsEnabled:true}));
			Object.defineProperty(window,"SpeechRecognition",{configurable:true,value:FakeSpeechRecognition});
			const { unmount }=render(<ChatArea />);
			fireEvent.click(document.querySelector(".chat-voice-btn")!);
			await waitFor(() => expect(FakeSpeechRecognition.latest?.start).toHaveBeenCalled());
			const speech=FakeSpeechRecognition.latest!;
			const first=Object.assign([{transcript:"첫번째 질문",confidence:1}],{isFinal:true});
			act(() => speech.onresult?.({resultIndex:0,results:[first]}));
			await waitFor(() => expect(capturedRequests).toHaveLength(1));
			const result=Object.assign([{transcript:"별도 음성 질문",confidence:1}],{isFinal:true});
			act(() => speech.onresult?.({resultIndex:0,results:[result]}));
			await waitFor(() => expect(useChatStore.getState().messageQueue).toEqual(["별도 음성 질문"]));
			act(() => capturedRequests[0].onChunk({type:"finish",requestId:capturedRequests[0].requestId}));
			await waitFor(() => expect(capturedRequests).toHaveLength(2));
			expect(capturedRequests[1].message).toBe("별도 음성 질문");
			unmount();
			expect(speech.abort).toHaveBeenCalled();
		});
	});
});
