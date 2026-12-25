// Naia Personal · Modified 2026-12-26 from Nextain naia-shell at ebbcc67bebbec949851de6be52f9e31377b19d04 · Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { formatStructuredAgentChunk } from "../chat-presentation";
import { fitChat, adjustChat, parseChat } from "../floating-geometry";

describe("UC-FLOAT", () => {
	const box = { x: 100, y: 150, w: 500, h: 350 };
	it("drops malformed or incomplete preferences", () => {
		for (const value of ["{", "null", "{}", '{"x":0,"y":0,"w":20,"h":-1}'])
			expect(parseChat(value)).toBeNull();
		expect(parseChat(JSON.stringify(box))).toEqual(box);
	});
	it("keeps a window visible after shrink", () => {
		expect(fitChat(box, 300, 240)).toEqual({ x: 4, y: 76, w: 292, h: 160 });
	});
	it("anchors opposite edges while resizing", () => {
		const b = adjustChat(box, "nw", 800, 800, 1200, 800);
		expect(b.x + b.w).toBe(600);
		expect(b.y + b.h).toBe(500);
		expect(b.w).toBe(320);
		expect(b.h).toBe(240);
	});
});

describe("formatStructuredAgentChunk", () => {
	it("formats grounding sources without losing provenance", () => {
		expect(
			formatStructuredAgentChunk({
				type: "grounding",
				requestId: "request-1",
				status: "grounded",
				sources: [
					{
						title: "Naia docs",
						sourceUris: ["https://naia.nextain.io/docs"],
					},
				],
			}),
		).toBe(
			"\n\n[Grounding: grounded] Naia docs (https://naia.nextain.io/docs)",
		);
	});

	it("formats artifact metadata", () => {
		expect(
			formatStructuredAgentChunk({
				type: "artifact",
				requestId: "request-1",
				artifact: {
					id: "artifact-1",
					kind: "image",
					name: "report.md",
					localRef: "/tmp/report.md",
					mimeType: "text/markdown",
					sizeBytes: 42,
				},
			}),
		).toContain("[Artifact: image report.md] id=artifact-1");
	});

	it("formats provider session and processing disclosure state", () => {
		expect(
			formatStructuredAgentChunk({
				type: "provider_session",
				requestId: "request-1",
				state: "started",
				sessionId: "session-1",
				providerSessionRef: "provider-1",
			}),
		).toContain("[Provider session: started]");

		expect(
			formatStructuredAgentChunk({
				type: "processing_disclosure",
				requestId: "request-1",
				workload: "main_llm",
				destination: "external_cloud",
				decision: "allowed",
				processingProfileRef: "profile-1",
				provider: "openai",
				model: "gpt-5",
			}),
		).toContain("openai/gpt-5");
	});
});
