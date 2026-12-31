// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { describe, expect, it, vi } from "vitest";
import { Logger } from "../logger";

describe("Logger", () => {
	it("masks credentials in all parts of a diagnostic log", () => {
		const spy = vi
			.spyOn(globalThis.console, "warn")
			.mockImplementation(() => {});
		try {
			Logger.warn(
				"Auth?apiKey=privateComponent",
				"failed #refresh_token=privateURL&status=401",
				{
					headers: {
						"X-API-Key": "privateKey",
						"Proxy-Authorization": "privateAuth",
					},
					nested: [
						{
							botToken: "privateBot",
							client_secret: "privateSecret",
							idToken: "privateId",
						},
					],
					tokenCount: 42,
					detail: "?token=Bearer privateBearer",
					boundary: `${" ".repeat(1529)}sk-privateBoundaryValue`,
				},
			);
			const line = spy.mock.calls[0][0];
			expect(line).not.toContain("private");
			expect(line).toContain("status=401");
			expect(line).toContain('"tokenCount":42');
			expect(Logger.getRecentLogs(1)).toEqual([line]);
		} finally {
			spy.mockRestore();
		}
	});

	it("bounds diagnostic messages and stops traversing oversized arrays", () => {
		const spy = vi
			.spyOn(globalThis.console, "info")
			.mockImplementation(() => {});
		try {
			const items = new Array(10000).fill(0);
			const readTail = vi.fn(() => 1);
			Object.defineProperty(items, 9999, { get: readTail });
			Logger.info("Test", "a".repeat(100000), { items });
			expect(readTail).not.toHaveBeenCalled();
			expect(spy.mock.calls[0][0].length).toBeLessThan(9000);
			expect(spy.mock.calls[0][0]).toContain("[truncated]");
		} finally {
			spy.mockRestore();
		}
	});

	it("redacts nested content, auth headers and secrets before logging", () => {
		const spy = vi
			.spyOn(globalThis.console, "info")
			.mockImplementation(() => {});
		try {
			Logger.info("Chat", "call ?token=privateQuery", {
				text: "privateText",
				nested: {
					apiKey: "privateKey",
					message: "Bearer privateAuth",
					transcript: "privateTranscript",
				},
				count: 2,
			});
			expect(spy.mock.calls[0][0]).not.toContain("private");
			expect(spy.mock.calls[0][0]).toContain('"count":2');
			const loop: Record<string, unknown> = {};
			loop.loop = loop;
			expect(() => Logger.info("Chat", "test", loop)).not.toThrow();
		} finally {
			spy.mockRestore();
		}
	});
	it("formats debug messages with component name", () => {
		const spy = vi
			.spyOn(globalThis.console, "debug")
			.mockImplementation(() => {});
		Logger.debug("TestComp", "test message");
		expect(spy).toHaveBeenCalledOnce();
		const msg = spy.mock.calls[0][0];
		expect(msg).toContain("[DEBUG]");
		expect(msg).toContain("[TestComp]");
		expect(msg).toContain("test message");
		spy.mockRestore();
	});

	it("formats info messages with component name", () => {
		const spy = vi
			.spyOn(globalThis.console, "info")
			.mockImplementation(() => {});
		Logger.info("VRM", "model loaded");
		expect(spy).toHaveBeenCalledOnce();
		const msg = spy.mock.calls[0][0];
		expect(msg).toContain("[INFO]");
		expect(msg).toContain("[VRM]");
		spy.mockRestore();
	});

	it("formats warn messages", () => {
		const spy = vi
			.spyOn(globalThis.console, "warn")
			.mockImplementation(() => {});
		Logger.warn("Avatar", "fallback used");
		expect(spy).toHaveBeenCalledOnce();
		const msg = spy.mock.calls[0][0];
		expect(msg).toContain("[WARN]");
		spy.mockRestore();
	});

	it("formats error messages", () => {
		const spy = vi
			.spyOn(globalThis.console, "error")
			.mockImplementation(() => {});
		Logger.error("Canvas", "render failed");
		expect(spy).toHaveBeenCalledOnce();
		const msg = spy.mock.calls[0][0];
		expect(msg).toContain("[ERROR]");
		spy.mockRestore();
	});

	it("includes data as JSON when provided", () => {
		const spy = vi
			.spyOn(globalThis.console, "info")
			.mockImplementation(() => {});
		Logger.info("Test", "with data", { key: "value" });
		const msg = spy.mock.calls[0][0];
		expect(msg).toContain('{"key":"value"}');
		spy.mockRestore();
	});

	it("includes ISO timestamp", () => {
		const spy = vi
			.spyOn(globalThis.console, "info")
			.mockImplementation(() => {});
		Logger.info("Test", "timestamp check");
		const msg = spy.mock.calls[0][0];
		expect(msg).toMatch(/\[\d{4}-\d{2}-\d{2}T/);
		spy.mockRestore();
	});
});
