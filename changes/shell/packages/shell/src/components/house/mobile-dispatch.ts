import { invoke } from "@tauri-apps/api/core";
import { active, type createBoard, type Job, workerChoice } from "./house-jobs";

export type Access = "ask" | "workspace" | "project";
type Settings = { choices: Record<string, string>; access: Access };
type Board = Pick<
	ReturnType<typeof createBoard>,
	"snapshot" | "stop" | "start"
>;
type Order = { id: string; who: string; task: string; mode: Access };
type Reply = { watch: string[]; stop: string[]; next?: Order };
const key = (id: string) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);

// Tauri deserializes strings as UTF-8. One half of an emoji in a streamed
// answer must not invalidate the heartbeat for every other ticket.
function wireText(text: string, cap: number) {
	return text.slice(0, cap)
		.replace(/[\uD800-\uDBFF]$/, "")
		.replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
}

export function dispatchClient(board: Board, settings: () => Settings) {
	const uuid = crypto.randomUUID();
	const rejected = new Map<
		string,
		{ state: "stopped" | "failed"; phase: string }
	>();
	let watch = new Set<string>();
	const reject = (
		id: string,
		phase: string,
		state: "stopped" | "failed" = "failed",
	) => {
		rejected.set(id, { state, phase });
		if (rejected.size > 64) rejected.delete([...rejected.keys()][0]);
	};
	function packet() {
		const rows = board.snapshot();
		const { choices, access } = settings();
		const counts: Record<string, { running: number; queued: number }> =
			Object.create(null);
		for (const j of rows) {
			if (!active(j)) continue;
			const n = (counts[j.who] ??= { running: 0, queued: 0 });
			if (j.state === "queued") n.queued++;
			else n.running++;
		}
		const models = Object.fromEntries(
			Object.entries(choices)
				.filter(([k, v]) => /^[a-zA-Z0-9_-]{1,48}$/.test(k) && workerChoice(v))
				.slice(0, 48),
		);
		// Normally at most 24 reports. During a re-pair up to 32 revoked
		// tickets may also need a final acknowledgement. Budget for JSON
		// control characters (six bytes each) within the 2 MB pipe limit.
		const finalCap = Math.min(12000, Math.floor(290000 / Math.max(1, watch.size)));
		const reports = [...watch].flatMap((id) => {
			const j = rows.find((j) => j.mobile === id);
			if (!j && !rejected.has(id)) return [];
			const cap = j && active(j) ? 320 : finalCap;
			const raw = j?.answer || "";
			const answer = wireText(raw, cap);
			return [
				{
					id,
					state: j?.state ?? rejected.get(id)?.state ?? "failed",
					phase: j?.approval
						? "PC 작업 내역에서 승인 필요"
						: wireText(j?.phase ?? rejected.get(id)?.phase ?? "", 120),
					start: j?.start,
					end: j?.end,
					model: j?.model,
					answer,
					partial: !!j?.truncated || raw.length > answer.length,
				},
			];
		});
		return { board: uuid, counts, models, access, reports };
	}
	async function apply(reply: Reply) {
		// The bridge may include 32 revoked tickets and 24 current requests.
		watch = new Set((reply.watch ?? []).filter(key).slice(0, 56));
		const rows = board.snapshot();
		for (const id of (reply.stop ?? []).filter(key)) {
			if (!watch.has(id)) continue;
			const j = rows.find((j) => j.mobile === id);
			if (!j) reject(id, "전달 취소", "stopped");
			if (j && active(j) && j.state !== "stopping") board.stop(j.id);
		}
		const n = reply.next;
		if (
			!n ||
			!key(n.id) ||
			!watch.has(n.id) ||
			rejected.has(n.id) ||
			rows.some((j: Job) => j.mobile === n.id)
		)
			return;
		const { access, choices } = settings();
		if (
			!/^[a-zA-Z0-9_-]{1,48}$/.test(n.who) ||
			typeof n.task !== "string" ||
			!n.task.trim() ||
			n.task.length > 6000 ||
			!(
				n.mode === "ask" ||
				(n.mode === "workspace" && access !== "ask") ||
				(n.mode === "project" && access === "project")
			)
		) {
			reject(n.id, "PC의 모바일 작업 범위와 지시 내용을 확인해 주세요.");
			return;
		}
		const choice = workerChoice(choices[n.who]) ? choices[n.who] : undefined;
		try {
			await board.start(
				[{ who: n.who, task: n.task, project: n.mode === "project", choice }],
				n.mode === "ask",
				n.id,
			);
		} catch (e) {
			const reason = e instanceof Error ? e.message : "";
			reject(
				n.id,
				/^(같은 아바타에게|대기열이|소스 작업에는|먼저 설정에서|연결을 확인할)/.test(
					reason,
				)
					? reason
					: "PC에서 지시를 받지 못했어요. 연결과 모델 설정을 확인하세요.",
			);
		}
	}
	return { packet, apply };
}

export function connectMobileDispatch(
	board: Board,
	adk: string,
	settings: () => Settings,
) {
	if (!adk || !("__TAURI_INTERNALS__" in window)) return () => {};
	const client = dispatchClient(board, settings);
	let closed = false;
	let timer: number;
	async function tick() {
		let delay = 4000;
		try {
			const reply = await invoke<Reply | null>("mobile_house_dispatch", {
				adk,
				packet: client.packet(),
			});
			if (!closed && reply) {
				await client.apply(reply);
				delay = reply.next ? 250 : 1800;
			}
		} catch {
			/* Companion can be off or restarting. Never create work on a network error. */
		}
		if (!closed) timer = window.setTimeout(tick, delay);
	}
	timer = window.setTimeout(tick, 800);
	return () => {
		closed = true;
		window.clearTimeout(timer);
	};
}
