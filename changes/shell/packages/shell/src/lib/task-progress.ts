import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AgentResponseChunk } from "./types";

export type State =
	| "running"
	| "waiting"
	| "failed"
	| "stopped"
	| "done"
	| "unknown";
type Step = { id: string; label: string; state: State; at: number };
type Snapshot = {
	id: string;
	start: number;
	at: number;
	state: State;
	steps: Step[];
	answer?: string;
	truncated?: boolean;
};
type View = Snapshot & {
	background: boolean;
	note: string;
	restored: boolean;
	stopping: boolean;
	checked: number;
};
type Sink = (chunk: AgentResponseChunk) => void;
const storageKey = "naia-pending-turn-v1";
const valid = /^req-\d+-[a-f0-9-]{36}$/i;
const subscribers = new Set<() => void>();
let view: View | null = null;
let interval: ReturnType<typeof setInterval> | undefined;
let sink: Sink | undefined;
let output = "";
let busy = "";
let misses = 0;
export const currentTask = () => view;
export function subscribeTask(cb: () => void) {
	subscribers.add(cb);
	return () => {
		subscribers.delete(cb);
	};
}
function set(v: View | null) {
	view = v;
	for (const fn of subscribers) fn();
}
export function toggleTask() {
	if (view) set({ ...view, background: !view.background });
}
export function dismissTask() {
	if (view?.state !== "running") set(null);
}
export function stopping(id: string) {
	if (view?.id === id && view.state === "running")
		set({ ...view, stopping: true, note: "중단 요청 중" });
}
export function duplicateTurn(text: string, last: string, queue: string[]) {
	const norm = (s: string) => s.trim().replace(/\s+/g, " ");
	const build = (s: string) =>
		/빌드|컴파일|\b(?:build|compile)\b/i.test(s) &&
		!/상태|어디까지|어떻게|방법|[?？]$/.test(s);
	return [last, ...queue].some(
		(s) => s && (norm(s) === norm(text) || (build(s) && build(text))),
	);
}
export function taskQuery(id: string) {
	return taskControl<Snapshot>("naia.progress." + id, (s) =>
		s?.id === id && Array.isArray(s.steps) ? s : null);
}
export function houseCapacity() {
	return taskControl<{limit:number;active:number;available:number}>("naia.avatar.capacity", (s) =>
		s && Number.isInteger(s.limit) && s.limit >= 1 && s.limit <= 4 &&
		Number.isInteger(s.active) && s.active >= 0 && Number.isInteger(s.available) &&
		s.available >= 0 && s.available + s.active === s.limit ? s : null);
}
function taskControl<T>(toolName: string, validate: (value:T|null)=>T|null): Promise<T | null> {
	const requestId = "poll-" + crypto.randomUUID();
	return new Promise((resolve) => {
		let off: (() => void) | undefined;
		let ended = false;
		const end = (s: T | null) => {
			if (ended) return;
			ended = true;
			clearTimeout(timer);
			off?.();
			resolve(s);
		};
		const timer = setTimeout(() => end(null), 6000);
		listen<string>("agent_response", (ev) => {
			try {
				const c =
					typeof ev.payload === "string" ? JSON.parse(ev.payload) : ev.payload;
				if (c.requestId !== requestId) return;
				if (c.type === "log_entry" && c.level === "task") {
					const s = JSON.parse(c.message);
					end(validate(s));
				} else if (c.type === "error") end(null);
			} catch {
				/* Ignore unrelated malformed events. */
			}
		})
			.then((unlisten) => {
				if (ended) {
					unlisten();
					return;
				}
				off = unlisten;
				return invoke("send_to_agent_command", {
					message: JSON.stringify({
						type: "tool_request",
						requestId,
						toolName,
					}),
				});
			})
			.catch(() => end(null));
	});
}
function complete(state: State, note = "", answer?: string) {
	if (!view || view.state !== "running") return;
	clearInterval(interval);
	sink = undefined;
	output = "";
	busy = "";
	try {
		sessionStorage.removeItem(storageKey);
	} catch {}
	const at = Date.now();
	const id = view.id;
	const long =
		at - view.start >= 2500 ||
		view.background ||
		view.restored ||
		!!note ||
		state !== "done";
	const steps = view.steps.map((s) =>
		s.state === "running" || s.state === "waiting"
			? {
					...s,
					state:
						state === "stopped" ? ("stopped" as const) : ("unknown" as const),
				}
			: s,
	);
	set(
		long
			? {
					...view,
					steps,
					state,
					at,
					note,
					answer,
					stopping: false,
					background: false,
				}
			: null,
	);
	if (long && state === "done") {
		if (
			document.hidden &&
			typeof Notification !== "undefined" &&
			Notification.permission === "granted"
		) {
			try {
				new Notification("나이아 작업 완료", {
					body: "채팅창에서 결과를 확인하세요.",
					tag: id,
				});
			} catch {}
		}
		if (!answer && !note)
			setTimeout(() => {
				if (view?.id === id && view.state === "done") dismissTask();
			}, 30000);
	}
}
export async function refreshTask() {
	if (view?.state === "unknown") start(view.id, view.start);
	if (!view || view.state !== "running" || busy === view.id) return;
	const id = view.id;
	busy = id;
	const s = await taskQuery(id).catch(() => null);
	if (busy === id) busy = "";
	if (view?.id !== id || view.state !== "running") return;
	const now = Date.now();
	if (!s) {
		++misses;
		if (misses >= 4 && now - view.at >= 120000) {
			const deliver = sink;
			complete(
				"unknown",
				"상태를 확인할 수 없습니다. 재실행 전 기존 작업을 확인하세요.",
			);
			deliver?.({
				type: "error",
				requestId: id,
				message: "작업 상태를 확인하지 못했습니다. 자동 재전송하지 않았습니다.",
			});
		} else set({ ...view, note: "연결 확인 중 · 자동 재조회" });
		return;
	}
	misses = 0;
	const { answer, truncated, ...meta } = s;
	if (s.state === "running") {
		if (view.at > s.at && !view.restored) {
			set({ ...view, checked: now, note: "" });
			return;
		}
		set({
			...view,
			...meta,
			checked: now,
			stopping: false,
			note: now - s.at >= 120000 ? "실행 중 · 새 진행 신호 대기" : "",
		});
		return;
	}
	const deliver = sink;
	const rest = answer?.startsWith(output)
		? answer.slice(output.length)
		: undefined;
	set({ ...view, steps: s.steps, checked: now });
	complete(
		s.state,
		truncated
			? "결과 일부만 복구했습니다."
			: s.state === "done"
				? "결과를 다시 불러왔습니다."
				: "",
		!deliver || rest === undefined ? answer : undefined,
	);
	if (!deliver) return;
	if (s.state === "done") {
		if (rest) deliver({ type: "text", requestId: id, text: rest });
		deliver({ type: "finish", requestId: id });
	} else
		deliver({
			type: "error",
			requestId: id,
			message:
				s.state === "stopped"
					? "cancelled"
					: "작업 실패 · 실행 결과를 확인하세요.",
		});
}
function start(id: string, start: number, deliver?: Sink) {
	clearInterval(interval);
	output = "";
	busy = "";
	misses = 0;
	sink = deliver;
	set({
		id,
		start,
		at: start,
		checked: start,
		state: "running",
		steps: [],
		background: false,
		note: "",
		restored: !deliver,
		stopping: false,
	});
	try {
		sessionStorage.setItem(storageKey, JSON.stringify({ id, start }));
	} catch {}
	interval = setInterval(() => void refreshTask(), 30000);
}
export function restoreTask() {
	if (view) return;
	try {
		const p = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
		if (p && valid.test(p.id) && Number.isFinite(p.start)) {
			start(p.id, p.start);
			void refreshTask();
		}
	} catch {}
}
export function monitorTask(id: string, deliver: Sink) {
	if (!valid.test(id)) return null;
	start(id, Date.now(), deliver);
	return (c: AgentResponseChunk) => {
		if (!view || view.id !== id || view.state !== "running") return false;
		if (c.type === "error" && /^grpc chat:/.test(c.message)) {
			set({ ...view, note: "응답 연결 끊김 · 상태 재조회 중" });
			void refreshTask();
			return true;
		}
		if (c.type === "finish" || c.type === "error") {
			complete(
				c.type === "finish"
					? "done"
					: c.message === "cancelled"
						? "stopped"
						: "failed",
			);
			return false;
		}
		const at = Date.now();
		if (c.type === "text") output = (output + c.text).slice(0, 128000);
		if (c.type === "log_entry" && c.level === "task") {
			try {
				const s = JSON.parse(c.message);
				if (s.id && s.label) {
					const steps = [
						...view.steps.filter((step) => step.id !== s.id),
						{ ...s, at },
					].slice(-48);
					set({ ...view, at, note: "", steps });
				} else set({ ...view, at, note: "" });
			} catch {}
			return true;
		}
		if (at - view.at >= 1000) set({ ...view, at, note: "" });
		return false;
	};
}
