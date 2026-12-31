// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getNaiaKey, getNaiaKeySecure, hasApiKeySecure, hasNaiaKeySecure,
	loadConfig, loadConfigWithSecrets, saveConfig, saveConfigSecure,
} from "../lib/config";
import { deleteSecretKey } from "../lib/secure-store";

const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("@tauri-apps/api/core", () => ({
	invoke: async (command: string, args: {expectedStorePath: string; name: string; value: string}) => {
		const key = JSON.stringify([args.expectedStorePath, args.name]);
		if (command === "secure_store_set") secrets.set(key, args.value);
		else if (command === "secure_store_delete") secrets.delete(key);
		else if (command === "secure_store_get") return secrets.get(key) ?? null;
		else throw Error(command);
	},
}));

describe("Lab Auth (config integration)", () => {
	const base = { provider: "gemini" as const, model: "gemini-2.5-flash", apiKey: "" };
	beforeEach(() => {
		localStorage.clear();
		localStorage.setItem("naia-adk-path", "/test-a");
		secrets.clear();
	});
	afterEach(() => {
		localStorage.clear();
		secrets.clear();
	});
	it("starts without credentials", async () => {
		expect(await hasNaiaKeySecure()).toBe(false);
		expect(await hasApiKeySecure()).toBe(false);
	});
	it("a public save cannot put a key into the config cache", async () => {
		saveConfig({...base, naiaKey:"mock-naia-key", apiKey:"mock-direct-key"});
		expect(getNaiaKey()).toBeUndefined();
		expect(localStorage.getItem("naia-config")).not.toContain("mock-");
		expect(await hasApiKeySecure()).toBe(false);
	});
	it("returns the stored key only for the selected workspace", async () => {
		await saveConfigSecure({...base, naiaKey:"my-lab-key", naiaUserId:"user-123"});
		expect(await hasNaiaKeySecure()).toBe(true);
		expect(await getNaiaKeySecure()).toBe("my-lab-key");
		expect(await hasApiKeySecure()).toBe(true);
		expect((await loadConfigWithSecrets())?.naiaKey).toBe("my-lab-key");
		expect(loadConfig()?.naiaKey).toBeUndefined();
		expect(loadConfig()?.naiaUserId).toBe("user-123");
		expect(localStorage.getItem("naia-config")).not.toContain("my-lab-key");
		localStorage.setItem("naia-adk-path", "/test-b");
		expect(await getNaiaKeySecure()).toBeUndefined();
		expect(await hasApiKeySecure()).toBe(false);
	});
	it("supports direct-only login without a Lab credential", async () => {
		await saveConfigSecure({...base, apiKey:"direct-key"});
		expect(await hasApiKeySecure()).toBe(true);
		expect(await getNaiaKeySecure()).toBeUndefined();
		expect((await loadConfigWithSecrets())?.apiKey).toBe("direct-key");
	});
	it("retains a provider key across switches and removes it on explicit sign-out", async () => {
		await saveConfigSecure({...base, naiaKey:"key-abc"});
		await saveConfigSecure({...base, apiKey:"new-direct-key"});
		expect(await hasNaiaKeySecure()).toBe(true);
		await deleteSecretKey("naiaKey");
		expect(await hasNaiaKeySecure()).toBe(false);
		expect(await hasApiKeySecure()).toBe(true);
		expect(loadConfig()?.naiaKey).toBeUndefined();
	});
});

describe("Lab Auth (deep link URL parsing)", () => {
	// Test the URL parsing logic that runs in Rust (lib.rs)
	// We test the same logic in TypeScript to validate format expectations

	function parseLabDeepLink(
		urlStr: string,
	): { naiaKey: string; naiaUserId?: string; state?: string } | null {
		try {
			const url = new URL(urlStr);
			const isAuth =
				url.hostname === "auth" ||
				url.pathname === "/auth" ||
				url.pathname === "auth";
			if (!isAuth) return null;

			const key = url.searchParams.get("key");
			const code = url.searchParams.get("code");
			const resolved = key ?? (code?.startsWith("gw-") ? code : null);
			if (!resolved) return null;
			if (!resolved.startsWith("gw-")) return null;

			return {
				naiaKey: resolved,
				naiaUserId: url.searchParams.get("user_id") ?? undefined,
				state: url.searchParams.get("state") ?? undefined,
			};
		} catch {
			return null;
		}
	}

	it("parses nanos://auth?key=xxx", () => {
		const result = parseLabDeepLink("nanos://auth?key=gw-test_key-123");
		expect(result).toEqual({
			naiaKey: "gw-test_key-123",
			naiaUserId: undefined,
		});
	});

	it("returns null for nanos://auth?code=xxx when code is not gw key", () => {
		const result = parseLabDeepLink("nanos://auth?code=def456");
		expect(result).toBeNull();
	});

	it("parses nanos://auth?code=xxx when code is gw key", () => {
		const result = parseLabDeepLink("nanos://auth?code=gw-from-code_456");
		expect(result).toEqual({
			naiaKey: "gw-from-code_456",
			naiaUserId: undefined,
		});
	});

	it("parses nanos://auth?key=xxx&user_id=yyy", () => {
		const result = parseLabDeepLink(
			"nanos://auth?key=gw-abc123&user_id=user-42",
		);
		expect(result).toEqual({ naiaKey: "gw-abc123", naiaUserId: "user-42" });
	});

	it("returns null for non-auth paths", () => {
		const result = parseLabDeepLink("nanos://settings?key=abc");
		expect(result).toBeNull();
	});

	it("returns null for missing key", () => {
		const result = parseLabDeepLink("nanos://auth?foo=bar");
		expect(result).toBeNull();
	});

	it("returns null for invalid URLs", () => {
		const result = parseLabDeepLink("not-a-url");
		expect(result).toBeNull();
	});

	it("parses state parameter from deep link", () => {
		const result = parseLabDeepLink(
			"nanos://auth?key=gw-abc123&state=random-state-token",
		);
		expect(result).toEqual({
			naiaKey: "gw-abc123",
			naiaUserId: undefined,
			state: "random-state-token",
		});
	});

	it("state is undefined when not present", () => {
		const result = parseLabDeepLink("nanos://auth?key=gw-abc123");
		expect(result?.state).toBeUndefined();
	});

});
