import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiSttSession } from "../stt/api-stt";

const bridge = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@tauri-apps/api/core", () => ({ invoke: bridge }));

function setup() {
	vi.useFakeTimers();
	const stop = vi.fn();
	const close = vi.fn().mockResolvedValue(undefined);
	const stream = { getTracks: () => [{ stop }] };
	const getUserMedia = vi.fn().mockResolvedValue(stream);
	const fetch = vi.fn();
	const processor = { connect: vi.fn(), onaudioprocess: vi.fn() };
	vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
	vi.stubGlobal("fetch", fetch);
	vi.stubGlobal("AudioContext", class {
		sampleRate = 48000;
		createMediaStreamSource() { return { connect: vi.fn() }; }
		createScriptProcessor() { return processor; }
		close = close;
	});
	const session = createApiSttSession({ provider:"vllm",apiKey:"",language:"ko",endpointUrl:"http://127.0.0.1:18242" });
	const input = () => processor.onaudioprocess({
		inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
	});
	return { stop, close, stream, getUserMedia, fetch, session, input };
}

describe("local microphone lifetime", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	it("closes a microphone that arrives after stop without installing a timer", async () => {
		const {session,stream,getUserMedia,stop,fetch}=setup();
		let resolve!: (s:typeof stream)=>void;
		getUserMedia.mockReturnValueOnce(new Promise(fn=>{resolve=fn;}));
		const pending = session.start();
		await session.stop();
		resolve(stream);
		await pending;
		expect(stop).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("scopes adjacent whisper chunks to one capture and rotates on restart", async () => {
		const {session,input,fetch}=setup();
		fetch.mockImplementation(async () => Response.json({text:""}));
		await session.start();
		for (let i = 0; i < 3; i++) {
			if (i === 2) { await session.stop(); await session.start(); }
			input();
			await vi.advanceTimersByTimeAsync(3000);
		}
		const names = fetch.mock.calls.map(([,opts]) => opts.body.get("file").name);
		expect(names[0]).toMatch(/^audio-[a-f0-9-]{36}\.wav$/);
		expect(names[0]).toBe(names[1]);
		expect(names[2]).not.toBe(names[1]);
		await session.stop();
	});

	it("aborts outstanding transcription without dispatching late input", async () => {
		const {session,input,fetch,stop,close}=setup();
		const result=vi.fn();
		session.onResult(result);
		let resolve!: (r:Response)=>void;
		fetch.mockReturnValueOnce(new Promise(fn=>{resolve=fn;}));
		await session.start();
		input();
		await vi.advanceTimersByTimeAsync(3000);
		await session.stop();
		expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
		expect(stop).toHaveBeenCalledTimes(1);
		expect(close).toHaveBeenCalledTimes(1);
		resolve(Response.json({text:"합성 늦은 응답"}));
		await vi.advanceTimersByTimeAsync(6000);
		expect(result).not.toHaveBeenCalled();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("keeps successful transcripts and HTTP error bodies out of console and IPC", async () => {
		const {session,input,fetch}=setup();
		const info=vi.spyOn(globalThis.console,"info").mockImplementation(()=>{});
		const warn=vi.spyOn(globalThis.console,"warn").mockImplementation(()=>{});
		const text="가상 발화 로그 제외 확인";
		const result=vi.fn();
		session.onResult(result);
		fetch.mockResolvedValueOnce(Response.json({text})).mockResolvedValueOnce(new Response(text,{status:503}));
		await session.start();
		for(let i=0;i<2;i++){
			input();
			await vi.advanceTimersByTimeAsync(3000);
		}
		expect(result).toHaveBeenCalledWith({transcript:text,isFinal:true});
		await session.stop();
		for(const sink of [info,warn,bridge]){
			expect(sink).toHaveBeenCalled();
			expect(JSON.stringify(sink.mock.calls)).not.toContain(text);
		}
	});
});
