// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type AppContext,
	NoopContextBridge,
} from "../../../lib/app-registry";
import { createMemoryWebFs, setWebFsForTests } from "../../../lib/web-runtime/web-fs";
import type { AxDashboardAdapter } from "@naia-adk/dashboard/embed";

let capturedAdapter: AxDashboardAdapter | null = null;
let capturedInitialTabs: string[] = [];

vi.mock("@naia-adk/dashboard/embed", () => ({
	AxDashboardEmbed: ({
		adapter,
		initialTab,
	}: {
		adapter: AxDashboardAdapter;
		initialTab?: string;
	}) => {
		capturedAdapter = adapter;
		capturedInitialTabs.push(initialTab ?? "docs");
		return <div data-testid="mock-ax-embed" data-initial-tab={initialTab ?? "docs"} />;
	},
}));

vi.mock("virtual:ax-embed-css", () => ({ default: "" }));

import AxDashboardApp from "../AxDashboardApp";
import { writeAxDoc } from "../ax-store";

class SpyBridge extends NoopContextBridge {
	contexts: AppContext[] = [];
	override pushContext(ctx: AppContext): void {
		this.contexts.push(ctx);
	}
}

describe("AxDashboardApp live context tracking (activeTab + activeDocPath)", () => {
	let fs: ReturnType<typeof createMemoryWebFs>;

	beforeEach(async () => {
		vi.stubGlobal("BroadcastChannel", undefined);
		capturedAdapter = null;
		capturedInitialTabs = [];
		fs = createMemoryWebFs();
		setWebFsForTests(fs);
		await writeAxDoc("work/docs/welcome.md", "# Welcome", fs);
	});

	afterEach(() => {
		cleanup();
		setWebFsForTests(null);
		vi.unstubAllGlobals();
	});

	it("defaults to schedule tab and updates activeTab on tab switch without leaking activeDocPath", async () => {
		const bridge = new SpyBridge();
		render(<AxDashboardApp naia={bridge} />);
		expect(capturedAdapter).not.toBeNull();

		// Default activeTab is schedule (docs tab removed in Wave 4.19)
		const initial = bridge.contexts[bridge.contexts.length - 1];
		expect(initial).toEqual({
			type: "ax-dashboard",
			data: { activeTab: "schedule" },
		});

		// Lazy fetches must NOT overwrite activeTab
		await act(async () => {
			await capturedAdapter!.work.loadLedger();
			await capturedAdapter!.schedule.loadSchedule();
			await capturedAdapter!.decisions.loadDecisions();
		});
		const afterLazyFetches = bridge.contexts[bridge.contexts.length - 1];
		expect(afterLazyFetches).toEqual({
			type: "ax-dashboard",
			data: { activeTab: "schedule" },
		});

		// Explicit tab switch via onActiveDocChange updates activeTab and clears activeDocPath
		await act(async () => {
			capturedAdapter!.onActiveDocChange?.({ tab: "work", docPath: null });
		});
		const afterSwitch = bridge.contexts[bridge.contexts.length - 1];
		expect(afterSwitch).toEqual({
			type: "ax-dashboard",
			data: { activeTab: "work" },
		});
		expect(afterSwitch?.data.activeDocPath).toBeUndefined();
	});

	it("ignores background reads and unsafe paths when reporting the current document", async () => {
		const bridge = new SpyBridge();
		render(<AxDashboardApp naia={bridge} />);
		await act(async () => {
			await Promise.resolve();
		});
		const adapter = capturedAdapter!;
		act(() => adapter.onActiveDocChange?.({ tab: "docs", docPath: "work/docs/plan.md" }));
		await act(async () => {
			await adapter.docs.readDoc("work/docs/welcome.md");
		});
		expect(bridge.contexts[bridge.contexts.length - 1]?.data).toEqual({ activeTab: "docs", activeDocPath: "work/docs/plan.md" });
		act(() => adapter.onActiveDocChange?.({ tab: "docs", docPath: "../private.txt" }));
		expect(bridge.contexts[bridge.contexts.length - 1]?.data).toEqual({ activeTab: "schedule" });
		act(() => adapter.onActiveDocChange?.({ tab: "decisions", docPath: "work/docs/welcome.md" }));
		expect(bridge.contexts[bridge.contexts.length - 1]?.data).toEqual({ activeTab: "decisions" });
	});

	it("keeps initialTab stable as schedule within the same rev even after lazy loadLedger or tab change re-render", async () => {
		const bridge = new SpyBridge();
		const { rerender } = render(<AxDashboardApp naia={bridge} />);
		await act(async () => {
			await Promise.resolve();
		});
		expect(capturedAdapter).not.toBeNull();

		// Trigger lazy work.loadLedger() while on schedule tab, then re-render within same rev
		capturedInitialTabs = [];
		await act(async () => {
			await capturedAdapter!.work.loadLedger();
		});
		rerender(<AxDashboardApp naia={bridge} />);
		expect(capturedInitialTabs).toEqual(["schedule"]);

		// Even after explicit onActiveDocChange switches to work, initialTab stays pinned to the current rev snapshot
		capturedInitialTabs = [];
		await act(async () => {
			capturedAdapter!.onActiveDocChange?.({ tab: "work", docPath: null });
		});
		rerender(<AxDashboardApp naia={bridge} />);
		expect(capturedInitialTabs).toEqual(["schedule"]);
	});
});
