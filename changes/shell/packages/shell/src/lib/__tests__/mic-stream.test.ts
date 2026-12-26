import { afterEach, expect, it, vi } from "vitest";
import { createMicStream } from "../mic-stream";

vi.mock("../logger", () => ({ Logger: { info: vi.fn() } }));

afterEach(() => { vi.unstubAllGlobals(); });

it.each(["setup", "connect", "disconnect", "normal"])(
	"releases the microphone exactly once on %s",
	async (phase) => {
		const stop = vi.fn();
		const close = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", {
			mediaDevices: {
				getUserMedia: async () => ({ getTracks: () => [{ stop }] }),
			},
		});
		vi.stubGlobal("AudioContext", class {
			close = close;
			createMediaStreamSource() {
				if (phase === "setup") throw Error("setup");
				return { connect: vi.fn(), disconnect: vi.fn() };
			}
			createScriptProcessor() {
				return {
					connect() { if (phase === "connect") throw Error("connect"); },
					disconnect() { if (phase === "disconnect") throw Error("disconnect"); },
				};
			}
		});
		const stream = createMicStream({ onChunk: vi.fn() });
		if (phase === "setup") {
			await expect(stream).rejects.toThrow("setup");
		} else {
			const mic = await stream;
			if (phase === "connect") {
				expect(mic.start).toThrow("connect");
				expect(stop).toHaveBeenCalledOnce();
			} else mic.start();
			mic.stop();
			mic.stop();
		}
		expect(stop).toHaveBeenCalledOnce();
		expect(close).toHaveBeenCalledOnce();
	},
);
