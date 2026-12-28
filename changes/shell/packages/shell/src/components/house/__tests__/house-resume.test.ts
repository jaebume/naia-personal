// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentResponseChunk } from "../../../lib/types";
import { type Job, createBoard } from "../house-jobs";

const mock = vi.hoisted(() => ({
	send: vi.fn(
		async (_input: {
			requestId: string;
			onChunk: (e: AgentResponseChunk) => void;
		}) => {},
	),
	cancel: vi.fn(async (_id: string) => {}),
	approval: vi.fn(),
	query: vi.fn(),
}));
vi.mock("../../../lib/adk-store", () => ({ getAdkPath: () => "test" }));
vi.mock("../../../lib/config", () => ({ loadConfig: () => ({}) }));
vi.mock("../../../lib/slots/model", () => ({
	effectiveMainRole: () => ({ provider: "local", model: "test" }),
}));
vi.mock("../../../lib/chat-service", () => ({
	sendChatMessage: mock.send,
	cancelChat: mock.cancel,
	sendApprovalResponse: mock.approval,
}));
vi.mock("../../../lib/task-progress", () => ({
	houseCapacity: async () => ({ limit: 4, active: 0, available: 4 }),
	taskQuery: mock.query,
}));

let board: ReturnType<typeof createBoard>;
let rows: Job[] = [];
let updates = 0;
const epoch = 1_800_000_000_000;
const settle = async () => {
	await vi.advanceTimersByTimeAsync(0);
};
const wake = () => {
	document.dispatchEvent(new Event("visibilitychange"));
	window.dispatchEvent(new Event("online"));
	window.dispatchEvent(new Event("pageshow"));
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(epoch);
	rows = [];
	updates = 0;
	board = createBoard("test", (list) => {
		updates++;
		rows = list;
	});
});
afterEach(() => {
	board.dispose();
	vi.useRealTimers();
	vi.resetAllMocks();
});

const ask = (requestId: string, toolCallId: string): AgentResponseChunk => ({
	type: "approval_request",
	requestId,
	toolCallId,
	toolName: "fixture",
	tier: 2,
	args: {},
	description: "모의 승인 요청",
});
const expire = (requestId: string, toolCallId: string): AgentResponseChunk => ({
	type: "tool_result",
	requestId,
	toolCallId,
	toolName: "fixture",
	success: false,
	output: "승인 시간이 만료되어 도구를 실행하지 않았습니다.",
});

it("retires only the matching approval as soon as its tool result arrives", async () => {
	await board.start(["A", "B"].map((who) => ({ who, task: who })));
	await settle();
	const [a, b] = mock.send.mock.calls.map(([input]) => input);
	for (const src of [a, b]) src.onChunk(ask(src.requestId, "shared"));
	a.onChunk(expire(a.requestId, "previous"));
	expect(rows[0].approval?.id).toBe("shared");
	a.onChunk(expire(a.requestId, "shared"));
	expect(rows[0].approval).toBeUndefined();
	expect(rows[0]).toMatchObject({ state: "running", phase: "승인 시간 만료" });
	expect(rows[1].approval?.id).toBe("shared");
	expect(rows[1].phase).toBe("승인 대기");
	expect(mock.approval).not.toHaveBeenCalled();
});

it.each([true, false])(
	"clears an answered prompt without showing tool output (success %s)",
	async (success) => {
		await board.start([{ who: "A", task: "A" }]);
		await settle();
		const [{ requestId, onChunk }] = mock.send.mock.calls[0];
		onChunk(ask(requestId, "one"));
		const original = rows[0];
		onChunk({
			type: "tool_result",
			requestId,
			toolName: "fixture",
			toolCallId: "one",
			success,
			output: "not-for-display",
		});
		expect(rows[0].approval).toBeUndefined();
		expect(rows[0].phase).toBe(success ? "결과 확인 중" : "도구 응답 확인 중");
		board.approve(original, true);
		expect(mock.approval).not.toHaveBeenCalled();
	},
);

it("does not reopen a decision when a late request arrives after stop", async () => {
	await board.start([{ who: "A", task: "A" }]);
	await settle();
	const [{ requestId, onChunk }] = mock.send.mock.calls[0];
	board.stop(requestId);
	onChunk(ask(requestId, "late"));
	expect(rows[0].approval).toBeUndefined();
	onChunk(expire(requestId, "late"));
	expect(rows[0]).toMatchObject({ state: "stopping", phase: "중단 요청 중" });
	expect(mock.approval).not.toHaveBeenCalled();
});

it("binds each decision to its displayed request even across rapid replacements", async () => {
	await board.start([{ who: "A", task: "A" }]);
	await settle();
	const [{ requestId, onChunk }] = mock.send.mock.calls[0];
	onChunk(ask(requestId, "one"));
	const old = rows[0];
	onChunk(expire(requestId, "one"));
	onChunk(ask(requestId, "two"));
	board.approve(old, true);
	expect(mock.approval).not.toHaveBeenCalled();
	const current = rows[0];
	onChunk({
		type: "usage",
		requestId,
		model: "updated",
		inputTokens: 1,
		outputTokens: 1,
		cost: 0,
	});
	board.approve(current, false);
	board.approve(current, true);
	expect(mock.approval.mock.calls).toEqual([[requestId, "two", "reject"]]);
	expect(rows[0].approval).toBeUndefined();
	onChunk(ask(requestId, "three"));
	const next = rows[0];
	board.approve(next, true);
	board.approve(next, true);
	expect(mock.approval.mock.calls).toEqual([
		[requestId, "two", "reject"],
		[requestId, "three", "once"],
	]);
	expect(rows[0].approval).toBeUndefined();
});

it("shares a bounded display refresh across three independent streams", async () => {
	const names = ["A", "B", "C"];
	await board.start(
		names.map((who) => ({ who, task: who })),
		true,
	);
	await settle();
	const sources = mock.send.mock.calls.map(([input]) => input);
	const before = updates;
	for (let n = 0; n < 300; n++) {
		for (const { requestId, onChunk } of sources) {
			onChunk({ type: "thinking", requestId, text: "연결 확인" });
		}
	}
	expect(rows.every((r) => r.phase === "생각 중")).toBe(true);
	const afterThinking = updates;
	for (let n = 0; n < 300; n++) {
		for (const [i, { requestId, onChunk }] of sources.entries()) {
			onChunk({ type: "text", requestId, text: `${names[i]}${n}🌙` });
		}
		if (!n) expect(rows.map((r) => r.answer)).toEqual(["A0🌙", "B0🌙", "C0🌙"]);
	}
	await vi.advanceTimersByTimeAsync(60);
	console.log(
		"board updates for 900 thinking and 900 text events",
		afterThinking - before,
		updates - afterThinking,
	);
	for (const [i, row] of rows.entries()) {
		expect(row.answer).toBe(
			Array.from({ length: 300 }, (_, n) => `${names[i]}${n}🌙`).join(""),
		);
	}
	expect(afterThinking - before).toBe(3);
	expect(updates - afterThinking).toBe(4);
	expect(mock.send).toHaveBeenCalledTimes(3);
});

it("flushes pending text with model, approval, stop and terminal events", async () => {
	await board.start(["A", "B"].map((who) => ({ who, task: who })));
	await settle();
	const [a, b] = mock.send.mock.calls.map(([input]) => input);
	const text = (value: string) =>
		a.onChunk({ type: "text", requestId: a.requestId, text: value });
	text("가");
	text("나");
	const model: AgentResponseChunk = {
		type: "log_entry",
		requestId: b.requestId,
		timestamp: "",
		level: "avatar",
		message: JSON.stringify({
			source: "reported",
			model: "test\u001f-model\u0085-B",
		}),
	};
	b.onChunk(model);
	expect(rows[0].answer).toBe("가나");
	expect(rows[1].model).toBe("test-model-B");
	const count = updates;
	b.onChunk(model);
	b.onChunk({ ...model, level: "other" });
	expect(updates).toBe(count);
	text("다");
	b.onChunk({
		type: "approval_request",
		requestId: b.requestId,
		toolCallId: "one",
		toolName: "test",
		tier: 2,
		args: {},
		description: "승인",
	});
	expect(rows[0].answer).toBe("가나다");
	expect(rows[1].approval?.id).toBe("one");
	text("라");
	board.stop(b.requestId);
	expect(rows[1].state).toBe("stopping");
	expect(rows[0].answer).toBe("가나다라");
	text("마");
	b.onChunk({ type: "error", requestId: b.requestId, message: "cancelled" });
	expect(rows[1].state).toBe("stopped");
	expect(rows[0].answer).toBe("가나다라마");
	text("바");
	a.onChunk({ type: "finish", requestId: a.requestId });
	const terminal = rows.find((row) => row.id === a.requestId);
	expect(terminal).toMatchObject({ state: "done", answer: "가나다라마바" });
	const end = updates;
	text("late");
	await vi.advanceTimersByTimeAsync(100);
	expect(updates).toBe(end);
	expect(mock.cancel).toHaveBeenCalledTimes(1);
});

it("updates during a continuous stream and releases its queued display on dispose", async () => {
	await board.start([{ who: "A", task: "A" }]);
	await settle();
	const { requestId, onChunk } = mock.send.mock.calls[0][0];
	const before = updates;
	for (let n = 0; n < 30; n++) {
		onChunk({ type: "text", requestId, text: "가" });
		await vi.advanceTimersByTimeAsync(5);
	}
	expect(rows[0].answer.length).toBeGreaterThanOrEqual(20);
	expect(updates - before).toBeLessThanOrEqual(5);
	onChunk({ type: "text", requestId, text: "끝" });
	wake();
	expect(rows[0].answer.endsWith("끝")).toBe(true);
	const count = updates;
	onChunk({ type: "text", requestId, text: "대기" });
	board.dispose();
	await vi.advanceTimersByTimeAsync(100);
	expect(updates).toBe(count);
});

it("keeps published snapshots immutable and the heartbeat fresh even on identical phases", async () => {
	await board.start([{ who: "A", task: "A" }]);
	await settle();
	const { requestId, onChunk } = mock.send.mock.calls[0][0];
	onChunk({ type: "text", requestId, text: "처음" });
	const snapshot = rows;
	onChunk({ type: "text", requestId, text: " 둘" });
	onChunk({ type: "text", requestId, text: " 셋" });
	await vi.advanceTimersByTimeAsync(60);
	expect(snapshot[0].answer).toBe("처음");
	expect(rows[0].answer).toBe("처음 둘 셋");
	onChunk({ type: "thinking", requestId, text: "" });
	const after = updates;
	for (let i = 0; i < 5; i++) {
		await vi.advanceTimersByTimeAsync(14000);
		onChunk({ type: "thinking", requestId, text: "" });
	}
	expect(updates).toBe(after);
	expect(mock.query).not.toHaveBeenCalled();
	expect(mock.cancel).not.toHaveBeenCalled();
});

it("uses each terminal timestamp, without counting a sleeping PC as work", async () => {
	expect(rows).toEqual([]);
	await board.start(
		["A", "B", "C"].map((who) => ({ who, task: who })),
		true,
	);
	const responses = new Map(
		rows.map((j, i) => [
			j.id,
			{
				id: j.id,
				state: ["done", "failed", "stopped"][i],
				at: epoch + (i + 1) * 1000,
				steps: [],
				answer: "A답변",
			},
		]),
	);
	mock.query.mockImplementation(async (id: string) => responses.get(id));
	vi.setSystemTime(epoch + 400000);
	await vi.advanceTimersByTimeAsync(15000);
	expect(rows.map((j) => [j.who, j.state, j.end! - j.start, j.answer])).toEqual(
		[
			["C", "stopped", 3000, ""],
			["B", "failed", 2000, ""],
			["A", "done", 1000, "A답변"],
		],
	);
	wake();
	await vi.advanceTimersByTimeAsync(30000);
	expect(mock.query).toHaveBeenCalledTimes(3);
	expect(mock.send).toHaveBeenCalledTimes(3);
});

it("coalesces resume signals, throttles missed probes and releases the listeners", async () => {
	const remove = vi.spyOn(document, "removeEventListener");
	await board.start([{ who: "A", task: "A" }], true);
	mock.query.mockResolvedValue(null);
	wake();
	await settle();
	expect(mock.query).not.toHaveBeenCalled();
	vi.setSystemTime(epoch + 40000);
	for (let i = 0; i < 5; i++) {
		wake();
		await settle();
	}
	expect(mock.query).toHaveBeenCalledTimes(1);
	expect(rows[0].state).toBe("running");
	expect(rows[0].phase).toBe("연결 확인 중");
	expect(mock.cancel).not.toHaveBeenCalled();
	board.dispose();
	expect(remove).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
	remove.mockRestore();
	vi.setSystemTime(epoch + 80000);
	wake();
	await settle();
	expect(mock.query).toHaveBeenCalledTimes(1);
});

it("retains the agent's partial flag even when the recovered text is short", async () => {
	await board.start(
		[
			{ who: "A", task: "A" },
			{ who: "B", task: "B" },
		],
		true,
	);
	mock.query
		.mockResolvedValueOnce({
			state: "done",
			at: epoch + 5000,
			answer: "일부",
			truncated: true,
			steps: [],
		})
		.mockResolvedValueOnce({
			state: "done",
			at: epoch + 2000,
			answer: `${"답".repeat(127999)}🌙`,
			steps: [],
		});
	vi.setSystemTime(epoch + 35000);
	wake();
	await settle();
	expect(rows[0]).toMatchObject({
		answer: "일부",
		state: "done",
		truncated: true,
	});
	expect(rows[1].answer.length).toBe(127999);
	expect(rows[1].truncated).toBe(true);
	expect(mock.send).toHaveBeenCalledTimes(2);
});

it("does not lose a new stream event when the wall clock rolls back", async () => {
	await board.start([{ who: "A", task: "A" }], true);
	const { requestId, onChunk } = mock.send.mock.calls[0][0];
	let resolve!: (v: unknown) => void;
	mock.query.mockImplementation(
		() =>
			new Promise((r) => {
				resolve = r;
			}),
	);
	await vi.advanceTimersByTimeAsync(30000);
	expect(mock.query).toHaveBeenCalledTimes(1);
	vi.setSystemTime(epoch);
	onChunk({ type: "text", text: "새 답변", requestId });
	resolve({
		id: requestId,
		state: "running",
		steps: [{ label: "오래된 단계" }],
	});
	await settle();
	expect(rows[0]).toMatchObject({ phase: "답변 작성 중", answer: "새 답변" });
});

it("does not let an in-flight running snapshot reopen a stop button", async () => {
	await board.start([{ who: "A", task: "A" }], true);
	let resolve!: (v: unknown) => void;
	mock.query.mockImplementation(
		() =>
			new Promise((r) => {
				resolve = r;
			}),
	);
	await vi.advanceTimersByTimeAsync(30000);
	expect(mock.query).toHaveBeenCalledTimes(1);
	board.stop(rows[0].id);
	resolve({ state: "running", steps: [{ label: "응답 대기" }] });
	await settle();
	expect(rows[0]).toMatchObject({ state: "stopping", phase: "중단 요청 중" });
	expect(mock.cancel).toHaveBeenCalledTimes(1);
	expect(mock.send).toHaveBeenCalledTimes(1);
});

it("recovers a transport break observed before send acknowledgment without resending", async () => {
	mock.send.mockImplementationOnce(async ({ requestId, onChunk }) => {
		onChunk({ type: "error", requestId, message: "grpc chat: interrupted" });
	});
	mock.query.mockResolvedValue({
		at: epoch,
		state: "done",
		steps: [],
		answer: "복구",
	});
	await board.start([{ who: "A", task: "A" }], true);
	await settle();
	expect(rows[0]).toMatchObject({ answer: "복구", state: "done", end: epoch });
	expect(mock.query).toHaveBeenCalledTimes(1);
	expect(mock.send).toHaveBeenCalledTimes(1);
});

it("discards impossible end times and never lets a late snapshot replace a finished stream", async () => {
	await board.start(
		["A", "B", "C", "D"].map((who) => ({ who, task: who })),
		true,
	);
	const stamps: unknown[] = [epoch - 1, epoch + 999999, "invalid"];
	let resolve!: (v: unknown) => void;
	mock.query.mockImplementation(async () => {
		if (stamps.length) return { state: "done", at: stamps.shift(), steps: [] };
		return new Promise((r) => {
			resolve = r;
		});
	});
	vi.setSystemTime(epoch + 35000);
	wake();
	await settle();
	const { requestId, onChunk } = mock.send.mock.calls[3][0];
	onChunk({ type: "text", requestId, text: "최종" });
	onChunk({ type: "finish", requestId });
	resolve({ state: "done", at: epoch + 8000, answer: "이전", steps: [] });
	await settle();
	expect(rows).toHaveLength(4);
	expect(rows.every((row) => row.end === epoch + 35000)).toBe(true);
	expect(rows.find((row) => row.who === "D")?.answer).toBe("최종");
	expect(mock.query).toHaveBeenCalledTimes(4);
	expect(mock.send).toHaveBeenCalledTimes(4);
});
