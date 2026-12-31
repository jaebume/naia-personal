// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBoard } from "../house-jobs";
import type { AgentResponseChunk } from "../../../lib/types";
type Request = {
	sessionId: string;
	requestId: string;
	message: string;
	history: unknown[];
	onChunk: (chunk: AgentResponseChunk) => void;
};
const stub = vi.hoisted(() => ({
	send: vi.fn(async (_req: Request) => {}),
	cancel: vi.fn(),
	free: 4,
}));
vi.mock("../../../lib/adk-store", () => ({ getAdkPath: () => "test" }));
vi.mock("../../../lib/config", () => ({ loadConfig: () => ({}) }));
vi.mock("../../../lib/slots/model", () => ({
	effectiveMainRole: () => ({ provider: "codex", model: "test" }),
}));
vi.mock("../../../lib/chat-service", () => ({
	sendChatMessage: stub.send,
	cancelChat: stub.cancel,
	sendApprovalResponse: vi.fn(),
}));
vi.mock("../../../lib/task-progress", () => ({
	houseCapacity: async () => ({
		limit: 4,
		active: 4 - stub.free,
		available: stub.free,
	}),
	taskQuery: vi.fn(),
}));
let board: ReturnType<typeof createBoard>;
const give = (task: string, who = "A", mobile?: string) =>
	board.start([{ who, task }], false, mobile);
const req = (index: number) => stub.send.mock.calls[index][0];
function finish(index: number) {
	const { requestId, onChunk } = req(index);
	onChunk({ type: "text", requestId, text: "result " + index });
	onChunk({ type: "finish", requestId });
}
beforeEach(() => {
	vi.useFakeTimers();
	stub.free = 4;
	board = createBoard("test", () => {});
});
afterEach(() => {
	board.dispose();
	vi.useRealTimers();
	vi.clearAllMocks();
});
it("drains a full mixed queue once without overtaking or reusing a running session", async () => {
	stub.free = 0;
	const tasks = Array.from({ length: 24 }, (_, i) => ({
		who: i % 5 === 0 ? "B" : "A", task: "check " + i,
	}));
	await Promise.all(tasks.map(({who, task}, i) =>
		give(task, who, i % 2 ? i.toString(16).padStart(32, "0") : undefined)));
	await expect(give("overflow", "C")).rejects.toThrow(/가득/);
	expect(stub.send).not.toHaveBeenCalled();
	const cancelled = board.snapshot().find(j => j.task === "check 2")!;
	board.stop(cancelled.id);
	stub.free = 4;
	await vi.advanceTimersByTimeAsync(5100);
	expect(stub.send).toHaveBeenCalledTimes(4);
	const finished = new Set<number>();
	for (let cycle = 0; cycle < tasks.length - 1; cycle++) {
		const running = board.snapshot().filter(j => j.state === "running");
		expect(running.length).toBeLessThanOrEqual(4);
		for (const who of ["A", "B"])
			expect(running.filter(j => j.who === who).length).toBeLessThanOrEqual(3);
		const indexes = stub.send.mock.calls.map((_, i) => i).filter(i => !finished.has(i));
		expect(indexes).toHaveLength(running.length);
		expect(new Set(indexes.map(i => req(i).sessionId)).size).toBe(indexes.length);
		const target = indexes[(cycle * 7 + 1) % indexes.length];
		finish(target);
		finish(target); // duplicated terminal packet must not release another slot
		finished.add(target);
		await vi.advanceTimersByTimeAsync(10);
	}
	expect(board.snapshot().filter(j => j.state === "done")).toHaveLength(23);
	expect(stub.send).toHaveBeenCalledTimes(23);
	for (const who of ["A", "B"]) {
		const expected = tasks.filter(t => t.who === who && t.task !== cancelled.task).map(t => t.task);
		expect(stub.send.mock.calls.map(([r]) => r.message).filter(t => expected.includes(t))).toEqual(expected);
	}
});

it("keeps long instructions responsive and serializes equivalent file spelling across avatars", async () => {
	await give("가".repeat(6000));
	await give("Review 문서.MD", "B");
	await give("문서.md".normalize("NFD") + "를 수정", "C");
	await give("Read .env", "D");
	await give("Update .env", "A");
	expect(stub.send).toHaveBeenCalledTimes(3);
	expect(board.snapshot().filter(j => j.phase === "같은 파일 또는 빌드 대기")).toHaveLength(2);
	finish(1);
	finish(2);
	await vi.advanceTimersByTimeAsync(5);
	expect(stub.send).toHaveBeenCalledTimes(5);
});

it("isolates three simultaneous streams, launches the oldest waiter on any completion and keeps mobile history separate", async () => {
	await Promise.all(
		["one", "two", "three", "four", "five"].map((task, i) =>
			give(task, "A", i === 3 ? "mobile" : undefined),
		),
	);
	expect(stub.send).toHaveBeenCalledTimes(3);
	expect(new Set([req(0), req(1), req(2)].map((r) => r.sessionId)).size).toBe(
		3,
	);
	expect(board.snapshot().filter((j) => j.state === "queued")).toHaveLength(2);
	finish(1);
	await vi.advanceTimersByTimeAsync(5);
	expect(req(3)).toMatchObject({ message: "four", history: [] });
	expect(board.snapshot().find((j) => j.task === "two")?.answer).toBe(
		"result 1",
	);
	expect(board.snapshot().find((j) => j.task === "one")?.answer).toBe("");
	finish(3);
	await vi.advanceTimersByTimeAsync(5);
	expect(req(4).message).toBe("five");
	expect(JSON.stringify(req(4).history)).not.toContain("result 3");
});
it("keeps a fourth slot for another avatar and never sends a cancelled queue item", async () => {
	for (const t of ["a", "b", "c", "d"]) await give(t);
	await give("new", "B");
	await give("team full", "C");
	expect(req(3).message).toBe("new");
	expect(stub.send).toHaveBeenCalledTimes(4);
	board.stop(board.snapshot().find((j) => j.task === "d")!.id);
	expect(stub.cancel).not.toHaveBeenCalled();
	finish(0);
	await vi.advanceTimersByTimeAsync(5);
	expect(req(4).message).toBe("team full");
	expect(board.snapshot().find((j) => j.task === "d")?.state).toBe("stopped");
});
it("waits for external capacity and rejects duplicate text even while waiting", async () => {
	stub.free = 0;
	await give("한 번");
	await expect(give("한   번")).rejects.toThrow(/이미/);
	expect(stub.send).not.toHaveBeenCalled();
	stub.free = 1;
	await vi.advanceTimersByTimeAsync(5100);
	expect(stub.send).toHaveBeenCalledTimes(1);
});
it("defers shared builds and named file conflicts while unrelated people continue", async () => {
	await give("a.ts 편집");
	await give("A.TS 변경", "B");
	await give("앱 빌드", "C");
	await give("PC 빌드", "D");
	expect(stub.send).toHaveBeenCalledTimes(2);
	finish(0);
	finish(1);
	await vi.advanceTimersByTimeAsync(10);
	expect(stub.send).toHaveBeenCalledTimes(4);
});
it("removes queued phone writes on downgrade without stopping PC tasks or questions", async () => {
	board.dispose();
	let canWrite = true;
	board = createBoard(
		"test",
		() => {},
		undefined,
		undefined,
		(j) => !!j.askOnly || canWrite,
	);
	stub.free = 0;
	await give("on PC");
	await give("write", "A", "ticket");
	await board.start([{ task: "question", who: "A" }], true, "ask");
	const queued = board.snapshot();
	expect(queued.find((j) => j.task === "question")?.phase).toContain("3번째");
	canWrite = false;
	board.recheckAccess();
	canWrite = true;
	stub.free = 4;
	await vi.advanceTimersByTimeAsync(50);
	expect(stub.send.mock.calls.map(([r]) => r.message)).toEqual([
		"on PC",
		"question",
	]);
	expect(board.snapshot().find((j) => j.task === "write")).toMatchObject({
		state: "stopped",
		phase: "모바일 작업 범위 변경으로 취소",
	});
	expect(queued.every((j) => j.state === "queued")).toBe(true);
});
it("checks a changed grant even when a delayed capacity read resolves after revocation", async () => {
	board.dispose();
	let canWrite = true;
	board = createBoard(
		"test",
		() => {},
		undefined,
		undefined,
		() => canWrite,
	);
	stub.free = 0;
	await give("delayed", "A", "ticket");
	canWrite = false;
	stub.free = 1;
	await vi.advanceTimersByTimeAsync(5100);
	expect(stub.send).not.toHaveBeenCalled();
	expect(board.snapshot()[0].state).toBe("stopped");
});

it("keeps four people's work independent across 144 mixed requests, retries and history rollover", async () => {
	const owners = ["A", "B", "C", "D"];
	const finished = new Set<string>();
	const cancelled = new Set<string>();
	const routed = new Map<string, string>();
	// Pick different completion orders without randomness in release builds.
	let seed = 8241;
	const pick = (n: number) => {
		seed = (1664525 * seed + 1013904223) >>> 0;
		return seed % n;
	};
	for (let round = 0; round < 6; round++) {
		stub.free = 0;
		const entries = Array.from({ length: 24 }, (_, i) => {
			const ordinal = round * 24 + i;
			return {
				task: "별도 지시 " + ordinal,
				who: i < 8 ? owners[round % owners.length] : owners[pick(owners.length)],
				mobile: i % 3 === 0 ? String(ordinal).padStart(32, "0") : undefined,
			};
		});
		await Promise.all(entries.map(({ task, who, mobile }) => give(task, who, mobile)));
		for (const row of board.snapshot().filter(j => j.state === "queued")) {
			routed.set(row.id, row.task);
			if (pick(7) === 0) {
				board.stop(row.id);
				cancelled.add(row.task);
			}
		}
		stub.free = 4;
		await vi.advanceTimersByTimeAsync(5010);
		for (let step = 0; step < entries.length; step++) {
			const rows = board.snapshot();
			const live = rows.filter(j => j.state === "running");
			if (!live.length) break;
			expect(live.length).toBeLessThanOrEqual(4);
			const activeRequests = stub.send.mock.calls
				.map(([r]) => r)
				.filter(r => live.some(j => j.id === r.requestId));
			expect(new Set(activeRequests.map(r => r.sessionId)).size).toBe(live.length);
			for (const owner of owners) {
				expect(live.filter(j => j.who === owner).length).toBeLessThanOrEqual(3);
			}
			const r = activeRequests[pick(live.length)];
			expect(r.message).toBe(routed.get(r.requestId));
			expect(finished.has(r.message) || cancelled.has(r.message)).toBe(false);
			finished.add(r.message);
			const delivery = { requestId: r.requestId, type: "finish" as const };
			r.onChunk({ type: "text", requestId: r.requestId, text: "처리 " + r.message });
			r.onChunk(delivery);
			r.onChunk(delivery);
			await vi.advanceTimersByTimeAsync(5);
		}
		const rows = board.snapshot();
		expect(rows.every(j => j.state === "done" || j.state === "stopped")).toBe(true);
		expect(rows.every(j => j.state === "stopped" || j.answer === "처리 " + j.task)).toBe(true);
		expect(finished.size + cancelled.size).toBe(24 * (round + 1));
		expect(stub.send.mock.calls.length).toBe(finished.size);
	}
	expect(board.snapshot()).toHaveLength(120);
});
