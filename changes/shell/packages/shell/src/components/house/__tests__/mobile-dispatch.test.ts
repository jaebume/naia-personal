// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { dispatchClient, type Access } from "../mobile-dispatch";
import type { Job } from "../house-jobs";
function fixture() {
	const rows: Job[] = [
		{
			who: "A",
			task: "PC private",
			answer: "local only",
			state: "running",
			id: "PC",
		} as Job,
	];
	const board = {
		snapshot: () => rows,
		stop: vi.fn(),
		start: vi.fn(async (_a: unknown, _q: boolean, id?: string) => {
			rows.push({
				who: "B",
				mobile: id,
				id: "phone1",
				state: "running",
				phase: "실행",
				answer: "mobile result",
			} as Job);
			return ["phone1"];
		}),
	};
	const config = {
		access: "ask" as Access,
		choices: { B: "codex:gpt-6-luna" },
	};
	const client = dispatchClient(board, () => config);
	const id = "a".repeat(32);
	const next = { id, who: "B", task: "한 번만", mode: "ask" as Access };
	const reply = { watch: [id], stop: [] as string[], next };
	return { client, board, config, reply, id };
}
it("keeps all reports valid across split emoji, re-pair and maximum escaped payloads", async () => {
	const { client, board, reply } = fixture();
	await client.apply(reply);
	const row = board.snapshot()[1];
	row.answer = "가".repeat(319) + "🌙";
	row.phase = "대기\uD83D";
	expect(client.packet().reports[0]).toMatchObject({
		answer: "가".repeat(319), partial: true, phase: "대기",
	});
	row.state = "done";
	expect(client.packet().reports[0].answer).toBe(row.answer);
	row.answer = "나".repeat(11999) + "🌠";
	expect(client.packet().reports[0].answer).toBe("나".repeat(11999));
	const watch = Array.from({ length: 56 }, (_, i) => i.toString(16).padStart(32, "0"));
	for (const id of watch) board.snapshot().push({ ...row, mobile: id, answer: "\0".repeat(12000) });
	await client.apply({ watch, stop: [] });
	const packet = client.packet();
	expect(packet.reports).toHaveLength(56);
	expect(new TextEncoder().encode(JSON.stringify(packet)).length).toBeLessThan(2000000);
});

it("routes a phone-only visitor once and never exposes PC transcript or stops PC work", async () => {
	const { client, board, reply, id } = fixture();
	await client.apply(reply);
	await client.apply(reply);
	expect(board.start).toHaveBeenCalledTimes(1);
	expect(board.start).toHaveBeenCalledWith(
		[{ who: "B", task: "한 번만", choice: "codex:gpt-6-luna", project: false }],
		true,
		id,
	);
	await client.apply({ ...reply, stop: ["PC", id] });
	expect(board.stop).toHaveBeenCalledExactlyOnceWith("phone1");
	const packet = JSON.stringify(client.packet());
	expect(packet).not.toMatch(/private|local only/);
	expect(packet).toContain("mobile result");
});
it("rejects a project task when the PC grant was reduced, without implicit retry", async () => {
	const { client, board, reply, config } = fixture();
	reply.next.mode = "project";
	await client.apply(reply);
	config.access = "project";
	await client.apply(reply);
	expect(board.start).not.toHaveBeenCalled();
	expect(client.packet().reports[0].state).toBe("failed");
});
it("routes explicitly enabled source work to the same board", async () => {
	const { client, board, reply, config, id } = fixture();
	config.access = reply.next.mode = "project";
	await client.apply(reply);
	expect(board.start).toHaveBeenCalledWith(
		[expect.objectContaining({ who: "B", project: true })],
		false,
		id,
	);
});
it("remembers a cancellation until the outbox acknowledges it, even if the original order was lost", async () => {
	const { client, board, reply, id } = fixture();
	await client.apply({ watch: [id], stop: [id] });
	await client.apply(reply);
	expect(board.start).not.toHaveBeenCalled();
	expect(client.packet().reports).toMatchObject([{ id, state: "stopped" }]);
});
it("can cancel all old tickets while accepting a request in a new registration", async () => {
	const { client, board, reply, id } = fixture();
	const stop = Array.from({ length: 32 }, (_, i) =>
		i.toString(16).padStart(32, "0"),
	);
	await client.apply({ ...reply, watch: [...stop, id], stop });
	expect(board.start).toHaveBeenCalledTimes(1);
	expect(board.stop).not.toHaveBeenCalled();
	expect(
		client.packet().reports.filter((r) => r.state === "stopped"),
	).toHaveLength(32);
	expect(client.packet().reports.at(-1)?.id).toBe(id);
});
