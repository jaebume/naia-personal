// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryWebFs, setWebFsForTests } from "../../../lib/web-runtime/web-fs";
import { AxVibeHost } from "../AxVibeHost";
import type { AxVibePreviewPanel } from "../AxVibePreviewPanel";
import { readAxDoc, writeAxDoc } from "../ax-store";

type Panel = Parameters<typeof AxVibePreviewPanel>[0];
let panel: Panel;
vi.mock("../AxVibePreviewPanel", () => ({
	AxVibePreviewPanel(props: Panel) {
		panel = props;
		return null;
	},
}));

const a = "work/vibe/a.html";
const b = "work/vibe/b.html";
const edit = "<h1>new</h1>";
let fs: ReturnType<typeof createMemoryWebFs>;

async function open(path: string) {
	await act(async () => { panel.onSelectFile(path); });
	expect(panel.selectedPath).toBe(path);
	expect(panel.contentOwnerPath).toBe(path);
	expect(panel.contentStatus).toBe("ready");
}

async function pendingSave(fail = false) {
	const write = fs.writeBytes.bind(fs);
	let release!: () => void;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	let markStarted!: () => void;
	const started = new Promise<void>((resolve) => { markStarted = resolve; });
	const writes = vi.spyOn(fs, "writeBytes").mockImplementationOnce(async (...args) => {
		markStarted();
		await gate;
		if (fail) throw new Error("disk unavailable");
		return write(...args);
	});
	let result!: Promise<void>;
	await act(async () => {
		result = panel.onSave();
		await started;
	});
	return {
		writes,
		async finish() {
			await act(async () => {
				release();
				await result;
			});
		},
	};
}

describe("AX preview save ownership", () => {
	beforeEach(async () => {
		vi.stubGlobal("BroadcastChannel", undefined);
		fs = createMemoryWebFs();
		setWebFsForTests(fs);
		await writeAxDoc(a, "first", fs);
		await writeAxDoc(b, "second", fs);
		await act(async () => {
			render(<AxVibeHost initialPath={a} onClose={() => {}} />);
		});
		expect(panel.contentOwnerPath).toBe(a);
		act(() => panel.onContentChange(edit));
	});
	afterEach(() => {
		cleanup();
		setWebFsForTests(null);
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each(["A→B", "A→B→A", "A→edit→same text"])(
		"preserves the new edit when the old save finishes after %s",
		async (route) => {
			const pending = await pendingSave();
			if (route === "A→edit→same text") {
				act(() => panel.onContentChange("another edit"));
			} else {
				await open(b);
				if (route === "A→B→A") await open(a);
			}
			act(() => panel.onContentChange(edit));
			await pending.finish();
			expect(panel.content).toBe(edit);
			expect(panel.contentOwnerPath).toBe(route === "A→B" ? b : a);
			expect(panel.dirty).toBe(true);
			expect(screen.queryByRole("status")).toBeNull();
			expect(await readAxDoc(a, fs)).toBe(edit);
			expect(await readAxDoc(b, fs)).toBe("second");
			await act(async () => { await panel.onSave(); });
			expect(panel.dirty).toBe(false);
			expect(await readAxDoc(panel.contentOwnerPath!, fs)).toBe(edit);
		},
	);

	it("does not present a delayed error for A as an error on B", async () => {
		const pending = await pendingSave(true);
		await open(b);
		act(() => panel.onContentChange("changed B"));
		await pending.finish();
		expect(screen.queryByRole("status")).toBeNull();
		expect(panel.dirty).toBe(true);
		expect(panel.content).toBe("changed B");
		expect(await readAxDoc(a, fs)).toBe("first");
	});

	it("coalesces repeat saves and allows retry after a failed write", async () => {
		const pending = await pendingSave(true);
		const repeated = panel.onSave();
		await pending.finish();
		await act(async () => { await repeated; });
		expect(pending.writes).toHaveBeenCalledTimes(1);
		expect(panel.dirty).toBe(true);
		expect(screen.getByRole("status").textContent).toContain("disk unavailable");
		await act(async () => { await panel.onSave(); });
		expect(panel.dirty).toBe(false);
		expect(screen.getByRole("status").textContent).toContain(a);
		expect(await readAxDoc(a, fs)).toBe(edit);
	});
});
