import { getAdkPath } from "../../lib/adk-store";
import { CLAUDE_CODE_MODELS, CODEX_WORKER_MODELS } from "../../lib/llm/model-defaults";
import {
	cancelChat,
	sendApprovalResponse,
	sendChatMessage,
} from "../../lib/chat-service";
import { loadConfig } from "../../lib/config";
import { effectiveMainRole } from "../../lib/slots/model";
import { houseCapacity, taskQuery } from "../../lib/task-progress";
import type { AgentResponseChunk } from "../../lib/types";

export type Status =
	| "queued"
	| "running"
	| "stopping"
	| "done"
	| "failed"
	| "stopped";
type Approval = { id: string; name: string; description: string };
export type Job = {
	mobile?: string;
	id: string;
	who: string;
	task: string;
	answer: string;
	// Older records at the exact limit have no way to prove a complete reply.
	truncated?: boolean | "unknown";
	start: number;
	end?: number;
	state: Status;
	model: string;
	provider: string;
	phase: string;
	hidden?: boolean;
	askOnly?: boolean;
	approval?: Approval;
	reported?: boolean;
	requested?: string;
	project?: boolean;
	evidence?: "answer" | "read" | "run" | "edit" | "mixed" | "error";
};
// Only subscription identifiers are accepted. Unknown persisted choices
// are never sent to a different provider as a fallback.
export const workerModels = [
	...CODEX_WORKER_MODELS,
	...CLAUDE_CODE_MODELS.map(
		({ id, label }) => ["claude-code-cli", id, label] as const,
	),
] as const;
export type Assignment = {
	who: string;
	task: string;
	choice?: string;
	project?: boolean;
};
export const workerChoice = (key?: string) =>
	workerModels.find(([p, m]) => key === p + ":" + m);
export function workStatus(j: Job) {
	if (j.state !== "done" || !j.evidence) return statusText[j.state];
	return {
		answer: "답변 완료",
		read: "조회 완료",
		run: "실행 확인",
		edit: "파일 수정",
		mixed: "파일 수정 · 일부 오류",
		error: "실행 오류",
	}[j.evidence];
}
function observe(job: Job, step: { label?: string; state?: string }): Job {
	const text = step.label || "";
	if (
		![
			"소스 분석",
			"명령 실행",
			"테스트",
			"빌드",
			"파일 수정",
			"Windows 작업 연결 실패",
		].includes(text)
	)
		return job;
	// A later retry can succeed, and a test after an edit can fail. Keep
	// both facts irrespective of ordering or duplicate progress snapshots.
	if (job.evidence === "mixed") return job;
	if (step.state === "failed")
		return { ...job, evidence: job.evidence === "edit" ? "mixed" : "error" };
	if (step.state !== "done") return job;
	if (text === "파일 수정")
		return { ...job, evidence: job.evidence === "error" ? "mixed" : "edit" };
	if (job.evidence === "edit" || job.evidence === "error") return job;
	if (text === "소스 분석")
		return job.evidence && job.evidence !== "answer"
			? job
			: { ...job, evidence: "read" };
	return { ...job, evidence: "run" };
}
export const perAvatar = 3;
const priority = (j: Job) =>
	j.approval ? 0 : j.state === "queued" ? 2 : active(j) ? 1 : 3;
// Only explicit file references can be compared before tool execution.
// The agent remains the final arbiter of duplicate build requests.
function resourceConflict(a: Job, b: Job) {
	if (a.askOnly || b.askOnly) return false;
	const build = /(?:빌드|컴파일|\bbuild\b|\bcompile\b)/i;
	if (build.test(a.task) && build.test(b.task)) return true;
	if (!!a.project !== !!b.project) return false;
	// Anchor each run to its beginning. Retrying from every character of
	// an unbroken 6,000-character message stalls the UI during queue scans.
	const names = (s: string) =>
		s
			.normalize("NFC")
			.toLowerCase()
			.match(
				/(?<![\p{L}\d_.-])(?:[\p{L}\d_.-]+\.(?:tsx?|jsx?|mjs|cjs|go|rs|py|css|html|json|toml|ya?ml|md|txt|sql|ps1|csv|xlsx?|docx?|pptx?|java|cs|cpp|vue|svelte|sh|xml|ini|cfg|env|log|pdf|png|jpe?g|webp)|\.env)(?![a-z\d])/gu,
			) ?? [];
	const files = new Set(names(a.task));
	return files.size > 0 && names(b.task).some((n) => files.has(n));
}
export const active = (j?: Job) =>
	j?.state === "queued" || j?.state === "running" || j?.state === "stopping";
export const badgeExpiry = (j?: Job) =>
	j && !j.hidden && j.end !== undefined ? j.end + 180000 : 0;
export const badge = (j: Job | undefined, now: number) =>
	!!j && (active(j) || now < badgeExpiry(j));
export const statusText: Record<Status, string> = {
	queued: "대기 중",
	running: "작업 중",
	stopping: "중단 요청 중",
	done: "작업 완료",
	failed: "작업 실패",
	stopped: "작업 중단",
};
export function elapsed(ms: number) {
	const s = Math.max(0, Math.floor(ms / 1000));
	const n = (v: number) => String(v).padStart(2, "0");
	const hours = s >= 3600 ? `${n(Math.floor(s / 3600))}:` : "";
	return `${hours}${n(Math.floor(s / 60) % 60)}:${n(s % 60)}`;
}
export function hideFinished(list: Job[]) {
	if (
		!list.some((j) => !active(j) && !j.hidden) ||
		list.filter(active).length < 3
	)
		return list;
	return list.map((j) => (active(j) || j.hidden ? j : { ...j, hidden: true }));
}
// Order by completion time so a long-running request never loses its result
// when many short requests finish before it.
export function retainJobs(list: Job[]) {
	const past = list.filter((j) => !active(j));
	past.sort((a, b) => (b.end ?? 0) - (a.end ?? 0));
	return [...list.filter(active), ...past.slice(0, 120)];
}
const label = (s: unknown) =>
	typeof s === "string"
		? s
				.replace(/\p{Cc}/gu, "")
				.trim()
				.slice(0, 96)
		: "";
const answerLimit = 128000;
function answerPart(
	text: string,
	prefix = "",
	limited: Job["truncated"] = false,
) {
	const remaining = answerLimit - prefix.length;
	const truncated = text.length > remaining || limited;
	let answer = prefix + text.slice(0, remaining);
	// The limit uses the same UTF-16 units as the agent. A cut must not
	// leave half an emoji, even if the halves arrived in separate packets.
	if (truncated && /[\uD800-\uDBFF]$/.test(answer))
		answer = answer.slice(0, -1);
	return { answer, truncated };
}
function historyPart(text: string, flag: unknown) {
	const uncertain =
		flag === "unknown" ||
		(typeof flag !== "boolean" && text.length === answerLimit);
	return answerPart(text, "", uncertain ? "unknown" : flag === true);
}
function withPhase(job: Job, phase: string): Job {
	return phase === job.phase ? job : { ...job, phase };
}
export function receive(job: Job, c: AgentResponseChunk, now: number): Job {
	if (!active(job) || !("requestId" in c) || job.id !== c.requestId) return job;
	const end = (state: Status, phase: string) => ({
		...job,
		state,
		phase,
		end: now,
		approval: undefined,
	});
	switch (c.type) {
		case "log_entry":
			try {
				const v = JSON.parse(c.message);
				if (
					c.level === "avatar" &&
					(!job.reported || v.source === "reported")
				) {
					const provider = label(v.provider) || job.provider;
					const model = label(v.model) || job.model;
					const reported = v.source === "reported";
					const phase =
						job.phase === "요청 전송 중" ? "모델 응답 대기" : job.phase;
					if (
						provider === job.provider &&
						model === job.model &&
						reported === job.reported &&
						phase === job.phase
					)
						return job;
					return { ...job, provider, model, reported, phase };
				}
				if (c.level === "task")
					return withPhase(observe(job, v), label(v.label) || job.phase);
			} catch {}
			break;
		case "usage": {
			const model = label(c.model);
			return job.reported || !model || job.model === model
				? job
				: { ...job, model };
		}
		case "text":
			if (job.truncated || !c.text) return job;
			return {
				...job,
				...answerPart(c.text, job.answer),
				phase: "답변 작성 중",
			};
		case "thinking":
			return withPhase(job, "생각 중");
		case "tool_use":
			if (job.state === "stopping" || job.approval) return job;
			return withPhase(job, `${label(c.toolName)} 실행 중`);
		case "tool_result": {
			if (job.state === "stopping") return job;
			const phase = c.success ? "결과 확인 중" : "도구 응답 확인 중";
			if (!job.approval) return withPhase(job, phase);
			// Expiry or failed delivery closes one decision, not the whole turn.
			if (job.approval.id !== c.toolCallId) return job;
			const expired =
				!c.success &&
				c.output === "승인 시간이 만료되어 도구를 실행하지 않았습니다.";
			return {
				...job,
				approval: undefined,
				phase: expired ? "승인 시간 만료" : phase,
			};
		}
		case "approval_request":
			if (job.state === "stopping") return job;
			return {
				...job,
				approval: {
					id: c.toolCallId,
					name: c.toolName,
					description: c.description,
				},
				phase: "승인 대기",
			};
		case "finish":
			if (job.evidence === "error")
				return end("failed", "실행 오류 · 작업 내역과 연결을 확인하세요.");
			return end("done", workStatus({ ...job, state: "done" }));
		case "error":
			return c.message === "cancelled"
				? end("stopped", "작업 중단")
				: end("failed", label(c.message) || "작업이 중단됐습니다.");
	}
	return job;
}

type Running = {
	sessionId?: string;
	abort: AbortController;
	sent: boolean;
	last: number;
	revision: number;
	lastProbe?: number;
	misses: number;
	checking: boolean;
};
// Open a fresh transaction after an interruption. Read and merge under the
// same write lock so a late completion cannot erase a previously saved row.
export function mergeHistory(current: Job[], stored: unknown): Job[] {
	const seen = new Set(current.map((j) => j.id));
	const combined = current.slice();
	if (Array.isArray(stored)) {
		for (const j of stored) {
			if (
				!j ||
				typeof j.id !== "string" ||
				seen.has(j.id) ||
				typeof j.who !== "string" ||
				typeof j.task !== "string" ||
				typeof j.answer !== "string" ||
				!Number.isFinite(j.start) ||
				!Number.isFinite(j.end) ||
				!["done", "failed", "stopped"].includes(j.state)
			)
				continue;
			seen.add(j.id);
			combined.push({
				id: j.id,
				who: j.who,
				task: j.task,
				...historyPart(j.answer, j.truncated),
				state: j.state,
				start: j.start,
				end: j.end,
				provider: label(j.provider),
				model: label(j.model),
				phase: label(j.phase),
				hidden: j.hidden === true,
				// Older records have no tool-policy marker. Reopen as a question.
				askOnly: j.askOnly !== false,
				reported: j.reported === true,
				requested: label(j.requested),
				project: j.project === true,
				evidence: ["answer", "read", "run", "edit", "mixed", "error"].includes(
					j.evidence ?? "",
				)
					? j.evidence
					: undefined,
			});
		}
	}
	return retainJobs(combined);
}

function syncHistory(workspace: string, snapshot?: Job[]): Promise<Job[]> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open("naia-house-history", 1);
		let db: IDBDatabase | undefined;
		let tx: IDBTransaction | undefined;
		let finished = false;
		const fail = () => {
			if (finished) return;
			finished = true;
			clearTimeout(deadline);
			try {
				tx?.abort();
			} catch {
				/* Already closed. */
			}
			db?.close();
			reject(new Error("History unavailable"));
		};
		const deadline = setTimeout(fail, 15000);
		request.onerror = request.onblocked = fail;
		request.onupgradeneeded = () =>
			request.result.createObjectStore("completed");
		request.onsuccess = () => {
			db = request.result;
			if (finished) {
				db.close();
				return;
			}
			try {
				db.onversionchange = db.onclose = fail;
				tx = db.transaction("completed", snapshot ? "readwrite" : "readonly");
				const store = tx.objectStore("completed");
				const read = store.get(workspace);
				let result: Job[] = [];
				read.onsuccess = () => {
					if (finished) return;
					try {
						result = mergeHistory(snapshot ?? [], read.result);
						if (snapshot) store.put(result, workspace);
					} catch {
						fail();
					}
				};
				tx.onabort = fail;
				tx.oncomplete = () => {
					if (finished) return;
					finished = true;
					clearTimeout(deadline);
					db?.close();
					resolve(result);
				};
			} catch {
				fail();
			}
		};
	});
}

export function createBoard(
	workspace: string,
	change: (jobs: Job[]) => void,
	warn: (message: string) => void = () => {},
	pending: Map<string, Job[]> = new Map(),
	allowMobile: (job: Job) => boolean = () => true,
) {
	const openedAt = Date.now();
	let list: Job[] = pending.get(workspace) ?? [];
	const sessions = new Map<string, string>();
	const live = new Map<string, Running>();
	let monitor: ReturnType<typeof setInterval> | undefined;
	let disposed = false;
	let saving = false;
	let failures = 0;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let textTimer: ReturnType<typeof setTimeout> | undefined;
	const valid = () => !disposed && getAdkPath() === workspace;
	const publish = () => {
		clearTimeout(textTimer);
		textTimer = undefined;
		list = hideFinished(list);
		if (valid()) change(list);
	};

	// Only terminal jobs enter the in-memory outbox. Keep it in the parent
	// view while switching workspaces, never in localStorage or the model.
	async function save() {
		if (!workspace || !valid() || saving || retryTimer !== undefined) return;
		const batch = pending.get(workspace);
		saving = true;
		try {
			const stored = await syncHistory(workspace, batch);
			// Clear only the committed snapshot, even after a workspace switch.
			// Never update the new board or discard a newer completion.
			if (batch && pending.get(workspace) === batch) pending.delete(workspace);
			if (!valid()) return;
			list = mergeHistory(list, stored);
			failures = 0;
			warn("");
			publish();
		} catch {
			if (!valid()) return;
			const delay = [1000, 4000][failures++];
			const message = pending.has(workspace)
				? "내역이 저장되지 않았어요."
				: "이전 내역을 열 수 없어요.";
			warn(
				message +
					(delay
						? " 잠시 후 다시 시도해요."
						: pending.has(workspace)
							? " 종료 전에 필요한 답변을 복사해 주세요."
							: ""),
			);
			if (delay)
				retryTimer = setTimeout(() => {
					retryTimer = undefined;
					void save();
				}, delay);
			return;
		} finally {
			saving = false;
		}
		if (pending.has(workspace)) void save();
	}
	function retryStorage() {
		if (saving || !valid()) return;
		clearTimeout(retryTimer);
		retryTimer = undefined;
		failures = 0;
		void save();
	}
	if (list.length) publish();
	void save();
	function deliver(
		id: string,
		packet: AgentResponseChunk,
		terminalAt?: number,
	) {
		let c = packet;
		const slot = live.get(id);
		if (!valid() || !slot || !("requestId" in c) || c.requestId !== id) return;
		slot.last = Date.now();
		slot.revision++;
		slot.misses = 0;
		if (c.type === "error" && /^grpc chat:/.test(c.message)) {
			slot.last = 0;
			void check(id);
			return;
		}
		if (c.type === "gateway_approval_request" || c.type === "app_tool_call") {
			void cancelChat(id);
			c = {
				type: "error",
				requestId: id,
				message: "이 도구는 기본 대화창에서 확인해 주세요.",
			};
		}
		const index = list.findIndex((j) => j.id === id);
		if (index < 0) return;
		const previous = list[index];
		// Recovery reports the agent's finish time even if the PC was asleep.
		const at =
			typeof terminalAt === "number" &&
			Number.isSafeInteger(terminalAt) &&
			terminalAt >= previous.start &&
			terminalAt <= slot.last
				? terminalAt
				: slot.last;
		const next = receive(previous, c, at);
		if (next === previous) return;
		// A published array belongs to React. Until the next publication we
		// can keep replacing entries in this board's private copy.
		if (textTimer === undefined) list = list.slice();
		list[index] = next;
		// Consume every packet immediately. Only consecutive text updates
		// share a display timer, with a fixed deadline across all avatars.
		if (
			c.type === "text" &&
			previous.answer &&
			next.phase === previous.phase &&
			!next.truncated
		) {
			textTimer ??= setTimeout(publish, 50);
			return;
		}
		if (c.type === "error" || c.type === "finish") {
			slot.abort.abort();
			live.delete(id);
			if (!live.size) stopMonitor();
			list = retainJobs(list);
			pending.set(
				workspace,
				hideFinished(list).filter((j) => !active(j)),
			);
		}
		publish();
		if (!live.has(id)) {
			void save();
			schedule();
		}
	}
	function phase(id: string, text: string) {
		const target = list.find((j) => j.id === id);
		if (!target || target.phase === text) return;
		list = list.map((j) => (j === target ? withPhase(j, text) : j));
		publish();
	}
	async function check(id: string) {
		const slot = live.get(id);
		if (!slot || slot.checking || !slot.sent || !valid()) return;
		if (list.some((j) => j.id === id && j.state === "stopping")) return;
		slot.checking = true;
		slot.lastProbe = Date.now();
		const revision = slot.revision;
		const result = await taskQuery(id).catch(() => null);
		slot.checking = false;
		if (!valid() || live.get(id) !== slot || slot.revision !== revision) return;
		if (result?.state === "done") {
			if (result.steps?.length)
				list = list.map((j) =>
					j.id === id ? result.steps.reduce<Job>(observe, j) : j,
				);
			const answer = typeof result.answer === "string" ? result.answer : "";
			if (answer || result.truncated === true)
				list = list.map((j) =>
					j.id !== id
						? j
						: {
								...j,
								...answerPart(
									answer || j.answer,
									"",
									result.truncated === true || j.truncated === true,
								),
							},
				);
			deliver(id, { type: "finish", requestId: id }, result.at);
		} else if (result?.state === "stopped" || result?.state === "failed") {
			deliver(
				id,
				{
					type: "error",
					requestId: id,
					message:
						result.state === "stopped" ? "cancelled" : "작업에 실패했습니다.",
				},
				result.at,
			);
		} else if (list.some((j) => j.id === id && j.state === "stopping")) {
			// The user stopped this task during the query. Only an actual
			// terminal result can supersede the pending cancellation.
			return;
		} else if (result?.state !== "running" && result?.state !== "waiting") {
			if (++slot.misses >= 4) {
				void cancelChat(id);
				deliver(id, {
					type: "error",
					requestId: id,
					message:
						"연결이 끊겨 결과를 확인하지 못했습니다. 다시 보내기 전에 실행 여부를 확인하세요.",
				});
			} else phase(id, "연결 확인 중");
		} else {
			slot.last = Date.now();
			slot.misses = 0;
			phase(id, label(result.steps.at(-1)?.label) || "작업 진행 중");
		}
	}
	function checkProgress() {
		const now = Date.now();
		for (const [id, slot] of live) {
			if (now >= slot.last && now - slot.last < 30000) continue;
			// A wake can generate several events and a delayed interval tick.
			// Count at most one missing probe per 15-second recovery period.
			if (
				slot.lastProbe !== undefined &&
				now >= slot.lastProbe &&
				now - slot.lastProbe < 15000
			)
				continue;
			void check(id);
		}
	}
	function onResume() {
		if (document.hidden) return;
		if (textTimer !== undefined) publish();
		checkProgress();
	}
	function startMonitor() {
		if (monitor !== undefined) return;
		monitor = setInterval(checkProgress, 15000);
		document.addEventListener("visibilitychange", onResume);
		window.addEventListener("pageshow", onResume);
		window.addEventListener("online", onResume);
	}
	function stopMonitor() {
		if (monitor === undefined) return;
		clearInterval(monitor);
		monitor = undefined;
		document.removeEventListener("visibilitychange", onResume);
		window.removeEventListener("pageshow", onResume);
		window.removeEventListener("online", onResume);
	}
	function stop(id: string, queuedReason = "대기 취소") {
		if (waiting.delete(id)) {
			list = retainJobs(
				list.map((j) =>
					j.id === id
						? {
								...j,
								state: "stopped" as const,
								phase: queuedReason,
								end: Date.now(),
							}
						: j,
				),
			);
			pending.set(
				workspace,
				hideFinished(list).filter((j) => !active(j)),
			);
			publish();
			void save();
			schedule();
			return;
		}
		const slot = live.get(id);
		if (!slot) return;
		if (!slot.sent) {
			slot.abort.abort();
			void cancelChat(id);
			deliver(id, { type: "error", requestId: id, message: "cancelled" });
			return;
		}
		list = list.map((j) =>
			j.id === id
				? {
						...j,
						state: "stopping",
						approval: undefined,
						phase: "중단 요청 중",
					}
				: j,
		);
		publish();
		void cancelChat(id);
		setTimeout(() => {
			if (
				valid() &&
				live.has(id) &&
				list.some((j) => j.id === id && j.state === "stopping")
			) {
				list = list.map((j) =>
					j.id === id
						? {
								...j,
								state: "running",
								phase: "중단 확인 지연 · 다시 요청할 수 있어요",
							}
						: j,
				);
				publish();
				void check(id);
			}
		}, 10000);
	}
	// One FIFO shared by both clients. Waiting entries have no stream, timer
	// or model session until their turn. Parallel streams use distinct slots.
	type StartContext = {
		explicit: boolean;
		enableTools: boolean;
		disabledSkills: string[];
		enabledClis: NonNullable<ReturnType<typeof loadConfig>>["enabledClis"];
	};
	const waiting = new Map<string, StartContext>();
	let pumpTimer: ReturnType<typeof setTimeout> | undefined;
	let preparing = 0;
	let tail = Promise.resolve();
	function serialized<T>(action: () => Promise<T>) {
		preparing++;
		const result = tail.then(action).finally(() => {
			preparing--;
		});
		tail = result.then(
			() => {},
			() => {},
		);
		return result;
	}
	function schedule(delay = 0) {
		if (!valid() || !waiting.size) return;
		clearTimeout(pumpTimer);
		pumpTimer = setTimeout(() => {
			pumpTimer = undefined;
			void serialized(async () => {
				if (!valid() || !waiting.size) return;
				const cap = await houseCapacity().catch(() => null);
				if (!valid()) return;
				if (cap) dispatch(cap);
				else schedule(5000);
			});
		}, delay);
	}
	function recheckAccess() {
		if (!valid() || !waiting.size) return;
		const cfg = loadConfig();
		for (const [id, context] of waiting) {
			const job = list.find((j) => j.id === id);
			if (job?.mobile && !allowMobile(job)) {
				stop(id, "모바일 작업 범위 변경으로 취소");
			} else if (
				context.enableTools &&
				(!cfg?.enableTools ||
					cfg.disabledSkills?.some(
						(s) => !context.disabledSkills.includes(s),
					) ||
					context.enabledClis?.some((cli) => !cfg.enabledClis?.includes(cli)))
			) {
				stop(id, "도구 권한 변경으로 취소");
			}
		}
	}
	function dispatch(cap: { limit: number; available: number }) {
		recheckAccess();
		clearTimeout(pumpTimer);
		const before = list;
		let free = Math.min(cap.available, cap.limit - live.size);
		const blocked = new Map<string, number>();
		let retryCapacity = false;
		for (const [id, context] of waiting) {
			const job = list.find((j) => j.id === id);
			if (!job) continue;
			const ahead = blocked.get(job.who) ?? 0;
			const running = list.filter((j) => live.has(j.id));
			const own = running.filter((j) => j.who === job.who);
			const reason = ahead
				? "앞선 작업 대기 · " + (ahead + 1) + "번째"
				: own.length >= perAvatar
					? "담당자 작업 대기"
					: running.some((other) => resourceConflict(job, other))
						? "같은 파일 또는 빌드 대기"
						: free <= 0
							? "전체 실행 자리 대기"
							: "";
			if (reason) {
				blocked.set(job.who, ahead + 1);
				if (!ahead && free <= 0 && live.size < cap.limit) retryCapacity = true;
				if (job.phase !== reason)
					list = list.map((j) => (j === job ? withPhase(j, reason) : j));
				continue;
			}
			waiting.delete(id);
			const next: Job = {
				...job,
				start: Date.now(),
				state: "running",
				phase: "요청 전송 중",
			};
			list = list.map((j) => (j === job ? next : j));
			launch(next, context);
			free--;
		}
		// Running jobs first, so a waiting entry can't cover an approval.
		if (
			list !== before ||
			list.some((j, i) => i && priority(j) < priority(list[i - 1]))
		) {
			list = list.slice().sort((a, b) => priority(a) - priority(b));
			publish();
		}
		// Completion or cancellation wakes local waiters. Poll only for
		// capacity held outside the board, e.g. the regular chat.
		if (retryCapacity) schedule(5000);
	}
	function launch(j: Job, context: StartContext) {
		const askOnly = j.askOnly;
		const abort = new AbortController();
		const slot = {
			abort,
			sent: false,
			last: j.start,
			revision: 0,
			misses: 0,
			checking: false,
		};
		live.set(j.id, slot);
		startMonitor();
		const sessionKey = JSON.stringify([j.who, j.requested, j.project, askOnly]);
		if (!sessions.has(sessionKey))
			sessions.set(sessionKey, `avatar-${crypto.randomUUID()}`);
		const primary = sessions.get(sessionKey)!;
		const sessionId =
			j.mobile || [...live.values()].some((s) => s.sessionId === primary)
				? "avatar-" + crypto.randomUUID()
				: primary;
		live.get(j.id)!.sessionId = sessionId;
		const history = list
			.filter(
				(h) =>
					!j.mobile &&
					!h.mobile &&
					h.who === j.who &&
					h.requested === j.requested &&
					h.askOnly === askOnly &&
					!!h.project === !!j.project &&
					h.state === "done" &&
					!h.truncated &&
					h.answer &&
					h.start >= openedAt,
			)
			.slice(0, 3)
			.reverse()
			.flatMap((h) => [
				{ role: "user" as const, content: h.task.slice(0, 2000) },
				{ role: "assistant" as const, content: h.answer.slice(0, 4000) },
			]);
		void sendChatMessage({
			requestId: j.id,
			sessionId,
			signal: abort.signal,
			message: j.task,
			provider: { provider: j.provider, model: j.model, apiKey: "" },
			...(context.explicit || j.project
				? {
						avatarRoute: (j.project ? "project:" : "workspace:") + j.requested,
					}
				: {}),
			history,
			enableTools: context.enableTools,
			disabledSkills: context.disabledSkills,
			enabledClis: context.enabledClis,
			onChunk: (c) => deliver(j.id, c),
		})
			.then(() => {
				slot.sent = true;
				// The transport may have closed before the send was acknowledged.
				if (slot.last === 0) void check(j.id);
			})
			.catch(() =>
				deliver(j.id, {
					type: "error",
					requestId: j.id,
					message: "에이전트에 요청을 보내지 못했습니다.",
				}),
			);
	}
	return {
		get busy() {
			return (
				preparing > 0 ||
				waiting.size > 0 ||
				live.size > 0 ||
				pending.has(workspace)
			);
		},
		snapshot: () => list,
		recheckAccess,
		retryStorage,
		stop,
		approve(displayed: Job, ok: boolean) {
			const id = displayed.id;
			const job = list.find((j) => j.id === id);
			// A click from an older render must never act on a newer request.
			if (
				job?.state !== "running" ||
				!job.approval ||
				job.approval !== displayed.approval ||
				!valid() ||
				!live.has(id)
			)
				return;
			void sendApprovalResponse(id, job.approval.id, ok ? "once" : "reject");
			list = list.map((j) =>
				j.id === id
					? {
							...j,
							approval: undefined,
							phase: ok ? "작업 진행 중" : "승인 거절",
						}
					: j,
			);
			publish();
		},
		start(batch: Assignment[], askOnly = false, mobile?: string) {
			return serialized(async () => {
				if (!valid() || !workspace)
					throw Error("작업공간 연결을 확인해 주세요.");
				if (
					!batch.length ||
					batch.length > 4 ||
					batch.some((b) => !b.task.trim() || b.task.length > 6000) ||
					new Set(batch.map((b) => b.who)).size !== batch.length
				)
					throw Error("담당자와 작업을 확인해 주세요.");
				const clean = (t: string) => t.trim().replace(/\s+/g, " ");
				if (
					batch.some((b) =>
						list.some(
							(j) =>
								active(j) && j.who === b.who && clean(j.task) === clean(b.task),
						),
					)
				)
					throw Error(
						"같은 아바타에게 이미 맡긴 작업이에요. 내역을 확인해 주세요.",
					);
				if (waiting.size + batch.length > 24)
					throw Error("대기열이 가득 찼어요. 기존 작업을 확인해 주세요.");
				const cap = await houseCapacity();
				if (!cap)
					throw Error(
						"연결을 확인할 수 없어 보내지 않았어요. 초안은 그대로예요.",
					);
				const cfg = loadConfig();
				const role = cfg && effectiveMainRole(cfg);
				if (!cfg || !role?.provider)
					throw Error("먼저 설정에서 두뇌를 연결해 주세요.");
				const boundary =
					!askOnly && cfg.enableTools === true
						? await (await import("../ChatArea")).modelToolBoundary.resolve()
						: null;
				if (!valid()) throw Error("작업공간이 바뀌었어요.");
				const start = Date.now();
				const jobs = batch.map(({ who, task, choice, project }): Job => {
					const target = workerChoice(choice);
					if (choice && !target)
						throw Error("사용할 모델을 다시 선택해 주세요.");
					const provider = target?.[0] ?? role.provider!;
					const model = target?.[1] ?? (role.model || cfg.model || "");
					if (
						project &&
						!askOnly &&
						(!boundary?.toolsAllowed ||
							!["codex", "claude-code-cli"].includes(provider))
					)
						throw Error(
							"소스 작업에는 도구 허용과 Codex 또는 Claude 구독이 필요해요.",
						);
					return {
						id: `req-${start}-${crypto.randomUUID()}`,
						start,
						who,
						task: task.trim(),
						state: "queued",
						mobile,
						askOnly,
						provider,
						model,
						requested: provider + ":" + model,
						project: !askOnly && !!project,
						evidence: "answer",
						phase: "요청 전송 중",
						answer: "",
					};
				});
				const disabledSkills = [
					...new Set([
						...(cfg.disabledSkills ?? []),
						...(boundary?.disabledSkills ?? []),
					]),
				];
				jobs.forEach((j, i) =>
					waiting.set(j.id, {
						explicit: !!batch[i].choice,
						enableTools: !!boundary?.toolsAllowed,
						enabledClis: boundary?.toolsAllowed
							? [...(cfg.enabledClis ?? [])]
							: [],
						disabledSkills,
					}),
				);
				list = [...jobs, ...list];
				dispatch(cap);
				return jobs.map((j) => j.id);
			});
		},
		dispose() {
			disposed = true;
			waiting.clear();
			clearTimeout(pumpTimer);
			clearTimeout(textTimer);
			textTimer = undefined;
			stopMonitor();
			for (const [id, s] of live) {
				s.abort.abort();
				void cancelChat(id);
			}
			live.clear();
			clearTimeout(retryTimer);
		},
	};
}
