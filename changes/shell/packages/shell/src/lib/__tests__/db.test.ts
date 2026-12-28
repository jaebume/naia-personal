// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock Tauri invoke
const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => mockInvoke(...args),
}));

describe("db (agent memory)", () => {
	beforeEach(() => {
		mockInvoke.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
		vi.resetModules();
	});

	it("getAllAgentFacts calls Tauri backend", async () => {
		const facts = [
			{
				id: "f1",
				content: "User prefers TypeScript",
				entities: ["TypeScript"],
				topics: ["preference"],
				createdAt: 1000,
				updatedAt: 1000,
				importance: 0.8,
				recallCount: 2,
				lastAccessed: 2000,
				strength: 0.7,
				sourceEpisodes: ["ep1"],
			},
		];
		mockInvoke.mockResolvedValueOnce(facts);

		const { getAllAgentFacts } = await import("../db");
		const result = await getAllAgentFacts("A");

		expect(mockInvoke).toHaveBeenCalledWith("memory_get_all_facts", { adkPath: "A" });
		expect(result).toEqual(facts);
	});

	it("deleteAgentFact calls Tauri with correct args", async () => {
		mockInvoke.mockResolvedValueOnce(true);

		const { deleteAgentFact } = await import("../db");
		const result = await deleteAgentFact("f1", "A");

		expect(mockInvoke).toHaveBeenCalledWith("memory_delete_fact", {
			factId: "f1",
			adkPath: "A",
		});
		expect(result).toBe(true);
	});

	it("drops previous workspace results, including a delayed return to the same path", async () => {
		const { watchAgentFacts } = await import("../db");
		const complete: ((value: unknown) => void)[] = [];
		mockInvoke.mockImplementation(() => new Promise(resolve => complete.push(resolve)));
		let path = "A";
		const render = vi.fn();
		const stop = watchAgentFacts(() => path, render, vi.fn());
		path = "B";
		window.dispatchEvent(new Event("naia-adk-path-changed"));
		expect(render).toHaveBeenLastCalledWith("B", []);
		path = "A";
		window.dispatchEvent(new Event("naia-adk-path-changed"));
		complete[2]([{ id: "same", content: "latest" }]);
		complete[1]([{ id: "same", content: "wrong workspace" }]);
		complete[0]([{ id: "same", content: "old" }]);
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(render).toHaveBeenCalledTimes(4);
		expect(render).toHaveBeenLastCalledWith("A", [{ id: "same", content: "latest" }]);
		stop();
		window.dispatchEvent(new Event("naia-adk-path-changed"));
		expect(mockInvoke).toHaveBeenCalledTimes(3);
	});
});
