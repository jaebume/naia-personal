import { useEffect, useRef, useState } from "react";
import { idlePrompts, houseQuietMs as quiet } from "../../lib/checkin";
import { loadConfig } from "../../lib/config";
import { isLocalPulip } from "../../lib/tts/text-filter";
import { useAppStore } from "../../stores/app";
import { useAvatarStore } from "../../stores/avatar";
import { useChatStore } from "../../stores/chat";
import type { Job } from "./house-jobs";

type Idea = { who: string; end: number; line: string; id: string; reply: string };
type Preference = "off" | "text" | "voice";
function read(key: string) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function remember(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {}
}
function blocked() {
	return (
		document.hidden ||
		!document.hasFocus() ||
		useChatStore.getState().isStreaming ||
		useAvatarStore.getState().isSpeaking ||
		!window.dispatchEvent(
			new Event("naia-house-may-speak", { cancelable: true }),
		)
	);
}
// Only fixed, locally authored lines reach the local voice. No task, answer
// or topic label is copied into the prompt history.
const topics: [RegExp, string, string, string][] = [
	[
		/백업|데이터 복원|파일 복원/,
		"백업한 자료가 잘 열리는지 별도 폴더에서 복원해 볼까요?",
		"가장 최근에 저장한 내용도 백업에 들어갔는지 볼까요?",
		"좋아요. 원본과 파일 수도 맞춰 봐요.",
	],
	[
		/음성|발음|녹음|\b(?:tts|stt)\b/i,
		"날짜와 시간이 들어간 문장으로 발음을 들어 볼까요?",
		"짧은 문장을 말해 보고 받아쓴 내용과 비교해 볼까요?",
		"숫자와 단위도 함께 읽어 봐요.",
	],
	[
		/모바일|휴대폰|스마트폰|작은 화면/,
		"휴대폰에서 키보드를 열면 마지막 답변이 잘 보일까요?",
		"휴대폰을 가로로 돌려도 읽던 줄이 그대로 보일까요?",
		"글씨를 키운 상태에서도 봐요.",
	],
	[
		/배포|설치|업데이트/,
		"다시 열었을 때 이전 설정이 그대로 남아 있는지 살펴볼까요?",
		"이전 버전으로 돌아가는 방법도 확인해 둘까요?",
		"새로 설치한 경우도 비교해 봐요.",
	],
	[
		/아바타|표정|캐릭터|모델링/,
		"말할 때와 쉴 때 아바타의 표정이 어떻게 달라지는지 볼까요?",
		"긴 대사를 읽을 때 입 모양이 목소리와 잘 맞는지 볼까요?",
		"말이 끝날 때 표정도 살펴봐요.",
	],
	[
		/(?:^|\s)집(?:에|을|의|에서|\s|$)|가구|조명|집꾸미기|서재/,
		"우리 집을 달밤으로 바꾸면 글씨가 잘 보일까요?",
		"창을 줄여도 소품이 아바타 얼굴을 가리지 않는지 볼까요?",
		"낮과 밤을 번갈아 보면 좋겠어요.",
	],
	[
		/병렬|동시|작업 내역/,
		"여러 작업이 동시에 끝나도 각자 내역에 남는지 확인해 볼까요?",
		"한 작업이 멈춰도 다른 작업이 계속되는지 확인해 볼까요?",
		"끝나는 순서도 바꿔 봐요.",
	],
	[
		/코드|빌드|분석|검토|테스트|버그|오류/,
		"지난번과 순서를 바꿔 시험해 보면 놓친 부분을 찾을 수 있을까요?",
		"빈 값이나 긴 문장을 넣었을 때도 잘 되는지 살펴볼까요?",
		"수정 전후에 같은 예시를 써 봐요.",
	],
];
const general = [
	"이 작업의 결과를 보고 다음에 할 일을 골라 볼까요?",
	"지난 결과에서 더 다듬고 싶은 부분이 있을까요?",
];
function topic(job: Job) {
	return topics.find(([pattern]) => pattern.test(job.task));
}
export function conversationPartner(members: string[], who: string) {
	const seat = members.indexOf(who);
	if (seat < 0) return;
	return members.slice(seat + 1).concat(members.slice(0, seat)).find(id => id !== who);
}
export function suggestion(
	job: Job,
	jobs: Job[] = [],
	seen?: ReadonlySet<string>,
): string {
	if (job.state !== "done")
		return "지난 작업이 끝나지 않았어요. 다시 실행하기 전에 어디까지 됐는지 살펴볼까요?";
	const match = topic(job);
	// Everyone in a shared question has the same start. Count it once even
	// across a restart, using the opaque IDs already recorded for the group.
	const starts = new Set<number>();
	if (seen?.size) {
		for (const prior of jobs) {
			if (seen.has(prior.id) && topic(prior) === match) starts.add(prior.start);
		}
	}
	const alternate = starts.size % 2;
	return match ? (alternate ? match[2] : match[1]) : general[alternate];
}

function superseded(job: Job, jobs: Job[], seen: ReadonlySet<string>) {
	const subject = topic(job);
	return jobs.some((other) => {
		if (other.start < job.start || other.id === job.id) return false;
		if (other.start === job.start && !seen.has(other.id)) return false;
		// Generic follow-ups have no specific reason to revisit an older job.
		return !subject || topic(other) === subject;
	});
}
// A common question has a separate result per seat but only merits one
// follow-up. Match within the batch in memory and persist only opaque IDs.
function related(job: Job, jobs: Job[]) {
	return job.askOnly
		? jobs.filter(
				(j) => j.askOnly && j.start === job.start && j.task === job.task,
			)
		: [job];
}
export function nextIdea(
	jobs: Job[],
	ids: string[],
	now: number,
	seen: Set<string>,
) {
	const latest = ids
		.map((who) => jobs.find((j) => j.who === who))
		.filter(
			(j): j is Job & { end: number } =>
				!!j &&
				j.state === "done" &&
				!j.truncated &&
				!!j.task.trim() &&
				!!j.answer.trim() &&
				!!j.end &&
				j.start <= j.end &&
				now - j.end >= quiet &&
				now - j.end < 7 * 86400000 &&
				!related(j, jobs).some((result) => seen.has(result.id)) &&
				!superseded(j, jobs, seen),
		);
	return latest.sort((a, b) => b.end - a.end)[0];
}
export function HouseIdeas({
	space,
	jobs,
	members,
	available,
	onHistory,
	onSpeak,
	display,
}: {
	space: string;
	jobs: Job[];
	members: string[];
	available: boolean;
	onHistory: (who: string, jobId: string) => void;
	onSpeak: (id: string) => void;
	display: (id: string) => string;
}) {
	const key = `naia.house.ideas/${space}`;
	const [pref, setPref] = useState<Preference>(() => {
		const p = read(key);
		if (p === "off" || p === "voice" || p === "text") return p;
		return "voice";
	});
	const [idea, show] = useState<Idea | null>(null);
	const [open, toggle] = useState(false);
	const [greet, setGreet] = useState(false);
	const friend = conversationPartner(members, members[0]);
	const peer = idea && conversationPartner(members, idea.who);
	const trigger = useRef<HTMLButtonElement>(null);
	const card = useRef<HTMLDivElement>(null);
	const settings = useRef<HTMLDivElement>(null);
	const seen = useRef(new Set<string>());
	const last = useRef(Date.now());
	useEffect(() => {
		try {
			const ids = JSON.parse(read(`${key}/seen`) || "[]");
			if (Array.isArray(ids)) seen.current = new Set(ids.slice(-120));
		} catch {}
	}, [key]);
	useEffect(() => {
		if (!idea && !open) return;
		const outside = (event: PointerEvent | FocusEvent) => {
			if (
				open &&
				event.target instanceof Node &&
				!trigger.current?.contains(event.target) &&
				!settings.current?.contains(event.target)
			)
				toggle(false);
		};
		const onEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.isComposing || event.defaultPrevented)
				return;
			event.preventDefault();
			event.stopPropagation();
			show(null);
			toggle(false);
			trigger.current?.focus({ preventScroll: true });
		};
		document.addEventListener("keydown", onEscape, true);
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("focusin", outside, true);
		return () => {
			document.removeEventListener("keydown", onEscape, true);
			document.removeEventListener("pointerdown", outside, true);
			document.removeEventListener("focusin", outside, true);
		};
	}, [idea, open]);
	useEffect(() => {
		if (!available || open || pref === "off") {
			show(null);
			return;
		}
		last.current = Date.now();
		const active = (event?: Event) => {
			last.current = Date.now();
			if (
				event?.target instanceof Node &&
				!card.current?.contains(event.target) &&
				!(
					event instanceof KeyboardEvent &&
					(event.key === "Tab" || event.key === "Escape")
				)
			)
				show(null);
		};
		const hide = () => {
			active();
			show(null);
		};
		document.addEventListener("pointerdown", active, true);
		document.addEventListener("keydown", active, true);
		document.addEventListener("wheel", active, {
			capture: true,
			passive: true,
		});
		document.addEventListener("visibilitychange", hide);
		window.addEventListener("blur", hide);
		const prompts = idlePrompts(space);
		const offer = () => {
			const now = Date.now();
			if (now - last.current < quiet || !prompts.maySuggest(now) || blocked())
				return false;
			const job = nextIdea(jobs, members, now, seen.current);
			if (!job) return false;
			const line = suggestion(job, jobs, seen.current);
			for (const result of related(job, jobs)) seen.current.add(result.id);
			seen.current = new Set([...seen.current].slice(-120));
			remember(`${key}/seen`, JSON.stringify([...seen.current]));
			prompts.recordIdea(now);
			const reply = topic(job)?.[3] ?? "가장 중요한 결과부터 같이 봐요.";
			show({ who: job.who, id: job.id, end: job.end, line, reply });
			return true;
		};
		const unregister = prompts.register(offer);
		const tick = window.setInterval(offer, 10000);
		return () => {
			unregister();
			clearInterval(tick);
			document.removeEventListener("pointerdown", active, true);
			document.removeEventListener("keydown", active, true);
			document.removeEventListener("wheel", active, true);
			document.removeEventListener("visibilitychange", hide);
			window.removeEventListener("blur", hide);
		};
	}, [jobs, key, space, available, open, pref, members]);
	useEffect(() => {
		if (!idea || !available) return;
		const dismiss = setTimeout(() => {
			if (card.current?.contains(document.activeElement))
				trigger.current?.focus({ preventScroll: true });
			show(null);
		}, 26000);
		const audio = new Audio();
		const ac = new AbortController();
		const prompts = idlePrompts(space);
		let url = "";
		const canSpeak = () => {
			const hour = new Date().getHours();
			const cfg = loadConfig();
			return (
				hour >= 8 &&
				hour < 22 &&
				pref === "voice" &&
				prompts.mayVoiceIdea(Date.now()) &&
				!!cfg?.ttsEnabled &&
				isLocalPulip({
					ttsProvider: cfg.ttsProvider,
					vllmHost: cfg.vllmTtsHost || cfg.vllmHost,
				}) &&
				useAppStore.getState().ttsEnabled &&
				!blocked()
			);
		};
		let interrupt = 0;
		const stop = () => {
			audio.pause();
			onSpeak("");
			window.clearInterval(interrupt);
		};
		if (canSpeak()) {
			const timeout = setTimeout(() => ac.abort(), 10000);
			void fetch("http://127.0.0.1:18243/v1/audio/speech", {
				method: "POST",
				redirect: "error",
				credentials: "omit",
				headers: { "Content-Type": "application/json" },
				signal: ac.signal,
				body: JSON.stringify({
					model: "tts",
					input: idea.line,
					voice: "default",
					response_format: "wav",
				}),
			})
				.then(async (r) => {
					if (!r.ok) return;
					const data = await r.blob();
					if (ac.signal.aborted || !canSpeak()) return;
					url = URL.createObjectURL(data);
					audio.src = url;
					audio.onplaying = () => {
						if (ac.signal.aborted || !canSpeak()) return stop();
						onSpeak(idea.who);
					};
					audio.onended = stop;
					audio.onerror = stop;
					interrupt = window.setInterval(() => {
						if (!canSpeak()) stop();
					}, 600);
					await audio.play();
				})
				.catch(stop)
				.finally(() => clearTimeout(timeout));
		}
		return () => {
			clearTimeout(dismiss);
			ac.abort();
			stop();
			if (url) URL.revokeObjectURL(url);
		};
	}, [idea, available, pref, onSpeak, space]);
	return (
		<>
			<button
				type="button"
				ref={trigger}
				aria-expanded={open}
				data-track-id="house.ideas.settings"
				data-usage-event="house-ideas.set-greet-ui1.click"
				onClick={() => {
					setGreet(false);
					toggle(!open);
				}}
				title="쉴 때 건네는 제안 설정"
			>
				휴식 제안
			</button>
			{open && (
				<section
					className="house-options"
					aria-label="휴식 제안 설정"
					ref={settings}
				>
					<strong>쉬는 동안 다음 할 일 제안</strong>
					<p>
						3분 이상 쉬면 지난 일주일 동안 완료한 작업 중 같은 주제의 최신
						작업만 골라요. 제안은 30분에 한 번까지, 공통 질문은 한 번만 다뤄요.
						둘 이상이면 옆 친구가 글로 의견을 보태요. 휴대폰을 쓸 때는 기다려요.
					</p>
					{(["off", "text", "voice"] as const).map((p, i) => (
						<button
							key={p}
							type="button"
							aria-pressed={pref === p}
							data-usage-event="house-ideas.set-pref-ui1.click"
							onClick={() => {
								setPref(p);
								remember(key, p);
								toggle(false);
								trigger.current?.focus({ preventScroll: true });
							}}
						>
							{["끄기", "말풍선", "말풍선과 음성"][i]}
						</button>
					))}
					<p>
						이 집에서만 오전 8시부터 밤 10시까지 로컬 풀잎 음성을 사용해요. 음성
						출력이 꺼져 있으면 글로만 보여요.
					</p>
					{available && friend && (
						<>
							<button
								type="button"
								data-track-id="house.ideas.greet"
								aria-expanded={greet}
								data-usage-event="house-ideas.set-greet-ui2.click"
								onClick={() => setGreet(!greet)}
							>
								{greet ? "인사 접기" : "서로 인사하기"}
							</button>
							<div role="status">
								{greet && (
									<>
										<p><b>{display(members[0])}</b> 안녕하세요, {display(friend)}!</p>
										<p><b>{display(friend)}</b> 반가워요! 오늘도 잘 부탁해요.</p>
									</>
								)}
							</div>
						</>
					)}
				</section>
			)}
			{idea && available && (
				<div
					className="house-idea"
					aria-live="polite"
					aria-atomic="true"
					ref={card}
				>
					<strong>{display(idea.who)}의 제안</strong>
					<time dateTime={new Date(idea.end).toISOString()}>
						{new Date(idea.end).toLocaleString("ko-KR", {
							month: "numeric",
							day: "numeric",
							hour: "2-digit",
							minute: "2-digit",
							hour12: false,
						})}{" "}
						완료
					</time>
					<button
						type="button"
						data-usage-event="house-ideas.on-history-ui1.click"
						onClick={() => {
							onHistory(idea.who, idea.id);
							show(null);
						}}
					>
						작업 보기
					</button>
					<button
						type="button"
						aria-label="제안 닫기"
						data-usage-event="house-ideas.button-ui1.click"
						onClick={() => {
							show(null);
							trigger.current?.focus({ preventScroll: true });
						}}
					>
						닫기
					</button>
					<p>{idea.line}</p>
					{peer && <p className="house-peer"><b>{display(peer)}</b> {idea.reply}</p>}
				</div>
			)}
		</>
	);
}
