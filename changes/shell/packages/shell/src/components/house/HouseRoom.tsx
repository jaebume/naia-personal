import {
	memo,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { connectMobileDispatch, type Access } from "./mobile-dispatch";
import { getAdkPath, listNaiaAssets } from "../../lib/adk-store";
import { houseCapacity } from "../../lib/task-progress";
import { VideoAvatarCanvas } from "../VideoAvatarCanvas";
import { HistoryReader, type ReadingMark } from "./HistoryReader";
import { HouseIdeas } from "./HouseIdeas";
import { HouseInterior, type PendingDecor } from "./HouseInterior";
import { useRoomSpace } from "./room-space";
import { useHouseVisit, VisitProps } from "./HouseVisit";
import { HouseUpdate } from "./HouseUpdate";
import { useHouseBackground } from "./scene";
import {
	type Job,
	active,
	badge,
	badgeExpiry,
	createBoard,
	elapsed,
	workerChoice,
	workerModels,
	workStatus,
} from "./house-jobs";
import "./house-room.css";

const Interior = memo(HouseInterior);
const RoomAvatar = memo(VideoAvatarCanvas);

type Mode = "visit" | "edit" | "closed" | "team" | "invite";
type Props = {
	mode: Mode;
	setMode: (mode: Mode) => void;
	nvaModel: string;
	onWorking: (count: number) => void;
	onHistoryIssue?: (active: boolean) => void;
	onDecorIssue?: (active: boolean) => void;
};
const labels: Record<string, string> = {
	Moonbrush: "월필",
	Moonwhite: "월백",
	PlumBlossom: "화연",
	Starfall: "성야",
	LunarCards: "달의 점술가",
	RoseArc: "장미낫",
	ScarletReaper: "홍련",
	SnowDrum: "설고",
	naia: "나이아",
	jina: "지나",
	minho: "민호",
};
const name = (id: string) =>
	(labels[id.replace(/3D$/, "")] ?? id) + (id.endsWith("3D") ? " 3D" : "");
const file = (s: string) => s.split(/[/\\]/).filter(Boolean).at(-1) ?? "";
const modelLabel = (job: Job) =>
	([job.provider, job.model].filter(Boolean).join(" · ") || "모델 확인 중") +
	(job.reported ? "" : " (설정)") +
	(job.reported &&
	job.requested &&
	job.requested !== job.provider + ":" + job.model
		? " · 요청 " + job.requested
		: "");
type Routes = {
	access: Access;
	choices: Record<string, string>;
	project: boolean;
};
function readRoutes(key: string): Routes {
	try {
		const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
		const choices = Object.fromEntries(
			Object.entries<string>(saved.choices ?? {}).filter(
				([, v]) => !!workerChoice(v),
			),
		);
		return {
			access:
				saved.access === undefined || saved.access === "project"
					? "project"
					: saved.access === "workspace"
						? "workspace"
						: "ask",
			choices,
			project: saved.project === true,
		};
	} catch {
		return { access: "ask", choices: {}, project: false };
	}
}
const limitLabel = (job: Job) =>
	job.truncated === "unknown" ? "저장 한도" : "답변 일부";
type Drafts = Record<string, string>;
const keyFor = (adk: string) => "naia.house.guests.v1/" + adk;
function previous(adk: string): string[] {
	try {
		const data = JSON.parse(localStorage.getItem(keyFor(adk)) ?? "[]");
		if (Array.isArray(data))
			return data.filter((x) => typeof x === "string").slice(0, 4);
	} catch {}
	return [];
}
// A hidden tooltip (display:none) and a scrolled-out history entry need no
// ticks. Keep the second hand local so a long history is not reconciled on
// every tick. Always derive the value from the job's original start.
const RunningTime = memo(function RunningTime({ start }: { start: number }) {
	const target = useRef<HTMLSpanElement>(null);
	const [text, setText] = useState(() => elapsed(Date.now() - start));
	useEffect(() => {
		const node = target.current;
		if (!node) return;
		let disposed = false;
		let timer: number | undefined;
		let inView = typeof IntersectionObserver === "undefined";
		function sync() {
			window.clearTimeout(timer);
			if (disposed || document.hidden) return;
			const ms = Math.max(0, Date.now() - start);
			setText(elapsed(ms));
			if (inView) timer = window.setTimeout(sync, 1000 - (ms % 1000));
		}
		const observer = inView
			? null
			: new IntersectionObserver((entries) => {
					const entry = entries.at(-1);
					if (!entry || disposed) return;
					inView = entry.isIntersecting && entry.boundingClientRect.width > 0;
					if (inView) sync();
					else window.clearTimeout(timer);
				});
		observer?.observe(node);
		if (inView) sync();
		// Refresh the accessible description as soon as the actor gets focus,
		// before the observer reports the newly displayed tooltip.
		const actor = node.closest(".house-actor");
		actor?.addEventListener("focus", sync);
		actor?.addEventListener("pointerenter", sync);
		document.addEventListener("visibilitychange", sync);
		window.addEventListener("pageshow", sync);
		return () => {
			disposed = true;
			window.clearTimeout(timer);
			observer?.disconnect();
			actor?.removeEventListener("focus", sync);
			actor?.removeEventListener("pointerenter", sync);
			document.removeEventListener("visibilitychange", sync);
			window.removeEventListener("pageshow", sync);
		};
	}, [start]);
	return <span ref={target}>{text}</span>;
});

function duration(job: Job) {
	// Do not schedule a timer with a NaN delay for an incomplete snapshot.
	if (!Number.isFinite(job.start)) return "--:--";
	return job.end === undefined ? (
		<RunningTime key={job.id} start={job.start} />
	) : (
		elapsed(job.end - job.start)
	);
}

function Status({ job, others }: { job: Job; others: Job[] }) {
	const waiting = others.filter((j) => j.state === "queued").length;
	return (
		<span className={"house-status is-" + job.state} role="status">
			<b>
				{job.approval
					? "승인 대기"
					: others.length > 1
						? [
								others.length - waiting
									? "진행 " + (others.length - waiting)
									: "",
								waiting ? "대기 " + waiting : "",
							]
								.filter(Boolean)
								.join(" · ")
						: workStatus(job)}
			</b>
			{active(job) && (
				<span>{job.model || job.provider || "모델 확인 중"}</span>
			)}
			{job.truncated && job.state === "done" && <span>{limitLabel(job)}</span>}
		</span>
	);
}
function Hover({ j, id, others }: { j: Job; id: string; others: Job[] }) {
	return (
		<span className="house-tip-slot">
			<span className="house-hover" role="tooltip" id={id}>
				<strong>{modelLabel(j)}</strong>
				<span className="house-summary">{j.task}</span>
				<small>
					<span>
						{name(j.who)} · {j.truncated ? limitLabel(j) + " · " : ""}
						{j.phase}
					</span>
					<b>
						{duration(j)} {active(j) ? "경과" : "소요"}
					</b>
				</small>
				{others
					.filter((x) => x !== j && x.state !== "queued")
					.map((x) => (
						<small key={x.id}>
							<span className="house-summary">
								{x.model} · {x.task}
							</span>
							<b>{duration(x)}</b>
						</small>
					))}
				{others.some((x) => x.state === "queued") && (
					<span>
						대기 {others.filter((x) => x.state === "queued").length}건 ·
						클릭해서 내역 보기
					</span>
				)}
			</span>
		</span>
	);
}
export default function HouseRoom(props: Props) {
	const [adk, setAdk] = useState(() => getAdkPath() || "");
	const pending = useRef(new Map<string, Job[]>());
	const decor: PendingDecor = useRef(null);
	useEffect(() => {
		const refresh = () => setAdk(getAdkPath() || "");
		refresh();
		window.addEventListener("naia-adk-path-changed", refresh);
		return () => window.removeEventListener("naia-adk-path-changed", refresh);
	}, []);
	return (
		<Room
			key={adk}
			adk={adk}
			pending={pending.current}
			decor={decor}
			{...props}
		/>
	);
}

function Room({
	mode,
	setMode,
	nvaModel,
	onWorking,
	onHistoryIssue,
	onDecorIssue,
	adk,
	pending,
	decor,
}: Props & { adk: string; pending: Map<string, Job[]>; decor: PendingDecor }) {
	const [catalog, setCatalog] = useState<string[]>([]);
	const [lead, setLead] = useState("");
	const [members, setMembers] = useState<string[]>([]);
	const [individual, setIndividual] = useState<string[]>([]);
	const [group, setGroup] = useState<string[]>([]);
	const [limit, setLimit] = useState(0);
	const [loading, setLoading] = useState(false);
	const [reload, refresh] = useState(0);
	const [panel, setPanel] = useState<"invite" | "history" | "models" | "">("");
	const panelTitle =
		panel === "models"
			? "작업 모델과 폴더"
			: panel === "invite"
				? "아바타 초대"
				: "작업 내역";
	const routeKey = "naia.house.routes.v1/" + adk;
	const [routes, setRoutes] = useState(() => readRoutes(routeKey));
	const currentRoutes = useRef(routes);
	const [saveIssue, setSaveIssue] = useState(false);
	function changeRoutes(next: Routes) {
		currentRoutes.current = next;
		setRoutes(next);
		board.current?.recheckAccess();
		try {
			localStorage.setItem(routeKey, JSON.stringify(next));
			setSaveIssue(false);
		} catch {
			setSaveIssue(true);
		}
	}
	const [focus, setFocus] = useState("");
	const reading = useRef(new Map<string, ReadingMark>());
	const [drafts, write] = useState<Drafts>({});
	const [shared, setShared] = useState(false);
	const question = !!drafts["*"]?.trim();
	const selected = shared ? group : individual;
	const select = shared ? setGroup : setIndividual;
	const fields = useRef<HTMLDivElement>(null);
	const focusDraft = useRef<string | null>(null);
	const [jobs, update] = useState<Job[]>([]);
	const [talker, speak] = useState("");
	const [petFriend, smile] = useState("");
	// Measure once on interaction. A busy or speaking seat always keeps its
	// existing expression, even when the task starts in the middle of a visit.
	const onPet = useCallback((source: HTMLElement | null) => {
		const room = source?.closest(".house-room");
		if (!source || !room) {
			smile("");
			return;
		}
		const bounds = source.getBoundingClientRect();
		const x = bounds.left + bounds.width / 2;
		let chosen = "",
			distance = Number.POSITIVE_INFINITY;
		for (const seat of room.querySelectorAll<HTMLElement>(
			".house-seat[data-resting]",
		)) {
			const rect = seat.getBoundingClientRect();
			const d = Math.abs(rect.left + rect.width / 2 - x);
			if (rect.width && d < distance) {
				chosen = seat.dataset.resting ?? "";
				distance = d;
			}
		}
		smile(chosen);
	}, []);
	const [now, setNow] = useState(Date.now);
	const [notice, setNotice] = useState("");
	const [storageIssue, setStorageIssue] = useState("");
	const [decorIssue, setDecorIssue] = useState(() => !!decor.current);
	const [missingArt, setMissingArt] = useState<string[]>([]);
	const [artVersion, setArtVersion] = useState(() => new Map<string, number>());
	const reportArt = useCallback((model: string, failed: boolean) => {
		setMissingArt((prev) => {
			if (failed === prev.includes(model)) return prev;
			return failed ? [...prev, model] : prev.filter((id) => id !== model);
		});
	}, []);
	const [posting, post] = useState(false);
	const board = useRef<ReturnType<typeof createBoard> | null>(null);
	const tipPrefix = useId();
	const opener = useRef<HTMLButtonElement>(null);
	const editButton = useRef<HTMLButtonElement>(null);
	// The editor replaces the menu. Its trigger is a new element on return.
	const returnTarget = useRef<HTMLButtonElement | "edit" | null>(null);
	const closePanel = useRef<HTMLButtonElement>(null);
	const activeTab = useRef<HTMLButtonElement>(null);
	const visible = mode !== "closed",
		editing = mode === "edit";
	const pinned = useHouseBackground();
	const atHome = pinned || mode === "visit" || editing;
	const space = useRoomSpace();
	useEffect(() => {
		if (mode === "invite") {
			setPanel("invite");
			setMode("team");
		}
	}, [mode, setMode]);
	const count = jobs.filter(active).length;
	const queued = jobs.filter((j) => j.state === "queued").length;
	const home = file(nvaModel || "");
	const current = (id: string) =>
		jobs.find((j) => j.who === id && j.approval) ??
		jobs.find((j) => j.who === id);
	const dirty = Object.values(drafts).some((value) => value.trim());
	const otherUnsaved = [...pending.keys()].some((id) => id !== adk);
	const historyIssue = !!storageIssue || otherUnsaved;
	function retryArt() {
		// Replace the selected canvas only. Keep its task, history and draft.
		activeTab.current?.focus({ preventScroll: true });
		reportArt(focus, false);
		setArtVersion((prev) =>
			new Map(prev).set(focus, (prev.get(focus) ?? 0) + 1),
		);
	}
	const finishEditing = useCallback(() => setMode("visit"), [setMode]);
	const reportDecor = useCallback(
		(failed: boolean) => {
			setDecorIssue(failed);
			onDecorIssue?.(failed);
		},
		[onDecorIssue],
	);
	useEffect(() => {
		onHistoryIssue?.(historyIssue);
		return () => onHistoryIssue?.(false);
	}, [historyIssue, onHistoryIssue]);

	useEffect(() => {
		const ctrl = createBoard(adk, update, setStorageIssue, pending, (job) => {
			const access = currentRoutes.current.access;
			return (
				job.askOnly ||
				access === "project" ||
				(!job.project && access === "workspace")
			);
		});
		board.current = ctrl;
		const detach = connectMobileDispatch(
			ctrl,
			adk,
			() => currentRoutes.current,
		);
		return () => {
			detach();
			ctrl.dispose();
			board.current = null;
			onWorking(0);
		};
	}, [adk, onWorking, pending]);
	useEffect(() => onWorking(count), [count, onWorking]);
	useEffect(() => {
		function guard(e: Event) {
			if ((e.type === "naia-before-deploy" && pending.size) || decor.current)
				e.preventDefault();
			if (board.current?.busy || dirty || posting || count) e.preventDefault();
		}
		window.addEventListener("naia-before-deploy", guard);
		window.addEventListener("naia-house-busy", guard);
		return () => {
			window.removeEventListener("naia-before-deploy", guard);
			window.removeEventListener("naia-house-busy", guard);
		};
	}, [dirty, posting, count, pending, decor]);
	// The display clock is independent of the board's recovery and history.
	// A completed badge needs only a single repaint when its time is up.
	const expiry = members.reduce((first, id) => {
		const end = badgeExpiry(current(id));
		return end > now ? Math.min(first, end) : first;
	}, Number.POSITIVE_INFINITY);
	useEffect(() => {
		if (!visible || editing || !Number.isFinite(expiry)) return;
		let clock: number | undefined;
		const sync = () => {
			window.clearTimeout(clock);
			if (document.hidden) return;
			const time = Date.now();
			if (time >= expiry) setNow(time);
			else clock = window.setTimeout(sync, Math.min(180000, expiry - time));
		};
		sync();
		document.addEventListener("visibilitychange", sync);
		window.addEventListener("focus", sync);
		window.addEventListener("pageshow", sync);
		return () => {
			document.removeEventListener("visibilitychange", sync);
			window.removeEventListener("focus", sync);
			window.removeEventListener("pageshow", sync);
			window.clearTimeout(clock);
		};
	}, [visible, editing, expiry]);
	useEffect(() => {
		if (!visible) return;
		let valid = true;
		setLoading(true);
		Promise.all([listNaiaAssets("nva-files"), houseCapacity()])
			.then(([paths, cap]) => {
				if (!valid || getAdkPath() !== adk) return;
				const ids = [...new Set(paths.map(file))].filter(
					(x) => x && x !== "." && x !== ".." && !(x in Object.prototype),
				);
				setLimit(cap?.limit ?? 0);
				setCatalog(ids);
				setLead(
					ids.includes(home)
						? home
						: ids.includes("Moonwhite")
							? "Moonwhite"
							: ids[0] || "",
				);
				setLoading(false);
			})
			.catch(() => {
				if (valid) {
					setLimit(0);
					setLoading(false);
				}
			});
		return () => {
			valid = false;
		};
	}, [visible, reload, home, adk]);
	// A phone selection can arrive while the roster is loading or a draft is
	// open. Apply the latest roster only after the whole exchange is finished.
	useEffect(() => {
		if (
			!visible ||
			loading ||
			dirty ||
			posting ||
			(count && members.length) ||
			!limit
		)
			return;
		setMembers((prev) => {
			const keep = prev.length ? prev : previous(adk);
			const next = [...new Set([lead, ...keep])]
				.filter((x) => catalog.includes(x))
				.slice(0, limit);
			return next.length === prev.length &&
				next.every((id, i) => id === prev[i])
				? prev
				: next;
		});
	}, [
		visible,
		loading,
		dirty,
		posting,
		count,
		members.length,
		limit,
		catalog,
		lead,
		adk,
	]);
	useEffect(() => {
		if (!members.length) return;
		if (limit)
			try {
				localStorage.setItem(keyFor(adk), JSON.stringify(members));
				window.dispatchEvent(new Event("naia-house-saved"));
			} catch {}
		const keep = (prev: string[]) => {
			const kept = prev.filter((id) => members.includes(id));
			return kept.length || dirty ? kept : [members[0]];
		};
		setIndividual(keep);
		setGroup(keep);
	}, [adk, members, limit, dirty]);
	useEffect(() => {
		if (!visible) {
			returnTarget.current = null;
			setPanel("");
			return;
		}
		if (panel) closePanel.current?.focus();
		else if (!editing) {
			const target = returnTarget.current;
			returnTarget.current = null;
			if (target === "edit") editButton.current?.focus({ preventScroll: true });
			else if (target?.isConnected && !target.disabled) target.focus();
			else opener.current?.focus();
		}
	}, [panel, visible, editing]);
	useEffect(() => {
		if (panel === "history" && visible && !editing)
			activeTab.current?.scrollIntoView?.({
				block: "nearest",
				inline: "nearest",
			});
	}, [panel, visible, editing, focus]);
	useEffect(() => {
		if (panel || editing || !visible || focusDraft.current === null) return;
		const first = fields.current?.querySelector("textarea");
		if (first && first.dataset.owner === focusDraft.current) first.focus();
		focusDraft.current = null;
	}, [panel, visible, editing, selected, shared]);
	function close() {
		if (panel) setPanel("");
		else setMode(editing ? "visit" : "closed");
	}
	function history(id: string, trigger?: HTMLButtonElement) {
		returnTarget.current = trigger ?? null;
		setPanel("history");
		setFocus(id);
	}
	const selectionLocked = (_id: string) => posting;
	function toggle(id: string) {
		if (selectionLocked(id)) return;
		select((prev) =>
			prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
		);
		setNotice("");
	}
	// Keep each input under its seat regardless of the order of selection.
	const recipients = members.filter((id) => selected.includes(id));
	const inputKeys =
		shared && (recipients.length || question) ? ["*"] : recipients;
	const hiddenDrafts = Object.keys(drafts).filter(
		(id) => drafts[id].trim() && !inputKeys.includes(id),
	);
	const sending = recipients.filter((id) => drafts[shared ? "*" : id]?.trim());
	function showDraft(id: string) {
		focusDraft.current = id;
		setShared(id === "*");
		if (id !== "*") setIndividual([id]);
		setNotice("");
	}
	function recovery(j: Job) {
		if (j.state !== "failed" && j.state !== "stopped") return null;
		const id = j.askOnly === false ? j.who : "*";
		const blocked = !members.includes(j.who)
			? "먼저 이 아바타를 초대해 주세요."
			: posting
				? "전송이 끝난 뒤 복원할 수 있어요."
				: drafts[id]?.trim()
					? id === "*"
						? "공통 질문을 작성 중이에요."
						: "개별 지시를 작성 중이에요."
					: !j.task.trim() || j.task.length > 6000
						? "입력 가능한 길이를 확인해 주세요."
						: "";
		return (
			<div className="house-recover">
				<button
					type="button"
					disabled={!!blocked}
					data-usage-event="house-room.set-group-ui1.click"
					onClick={() => {
						if (blocked) return;
						write((prev) => ({ ...prev, [id]: j.task }));
						if (id === "*") setGroup([j.who]);
						showDraft(id);
						close();
					}}
				>
					입력창에 복원
				</button>
				<span>
					{blocked ||
						(id === "*"
							? "공통 질문 · 이 아바타만 선택 · 도구 사용 안 함"
							: "이 아바타의 개별 지시로 열어요.")}
				</span>
			</div>
		);
	}
	async function run() {
		const ctrl = board.current;
		if (!ctrl || posting || !sending.length || !limit) return;
		const batch = sending.map((who) => ({
			who,
			choice: routes.choices[who],
			project: !shared && routes.project,
			task: drafts[shared ? "*" : who],
		}));
		if (
			!shared &&
			new Set(batch.map((b) => b.task.trim().replace(/\s+/g, " "))).size !==
				batch.length
		) {
			setNotice("같은 지시는 ‘공통 질문’으로 한 번만 작성해 주세요.");
			return;
		}
		post(true);
		setNotice("");
		try {
			await ctrl.start(batch, shared);
			if (board.current !== ctrl) return;
			// A pending common draft may be hidden behind individual mode.
			if (!shared && question)
				setGroup((prev) => prev.filter((id) => !sending.includes(id)));
			write((prev) => {
				const next = { ...prev };
				for (const b of batch) {
					const k = shared ? "*" : b.who;
					if (prev[k] === b.task) delete next[k];
				}
				return next;
			});
			setNow(Date.now());
		} catch (err) {
			setNotice(
				err instanceof Error ? err.message : "요청을 전송하지 못했습니다.",
			);
		} finally {
			post(false);
		}
	}
	const items = useMemo(
		() => (panel === "history" ? jobs.filter((j) => j.who === focus) : []),
		[panel, jobs, focus],
	);
	const visitRoom = useHouseVisit(
		members,
		atHome &&
			visible &&
			!editing &&
			!panel &&
			!loading &&
			!posting &&
			members.some((id) => !active(current(id))) &&
			!dirty &&
			!petFriend,
	);
	if (!visible) return null;
	const choices = [...new Set([...members, ...jobs.map((j) => j.who)])];
	const historyAlert = storageIssue ? (
		<div role="alert" className="house-note house-storage">
			<span>{storageIssue}</span>
			<button type="button" data-usage-event="house-room.button-ui1.click" onClick={() => board.current?.retryStorage()}>
				{pending.has(adk) ? "저장 다시 시도" : "내역 다시 읽기"}
			</button>
		</div>
	) : otherUnsaved ? (
		<div role="status" className="house-note house-storage">
			다른 작업공간에 미저장 내역이 있어요. 원래 작업공간에서 집을 다시 열어
			주세요.
		</div>
	) : null;
	return (
		<div
			ref={visitRoom}
			className={
				"house-room" +
				(editing ? " is-editing" : "") +
				(atHome ? "" : " on-current-scene")
			}
			role="region"
			aria-label={atHome ? "나이아의 집" : "함께 작업"}
			onKeyDown={(e) => {
				if (e.key === "Escape" && !e.nativeEvent.isComposing) {
					e.preventDefault();
					e.stopPropagation();
					close();
				}
			}}
		>
			{atHome && (
				<Interior
					editing={editing}
					onClose={finishEditing}
					pending={decor}
					onSaveIssue={reportDecor}
					onPet={onPet}
				/>
			)}
			{!editing && (
				<div className="house-top">
					<button
						type="button"
						ref={opener}
						data-usage-event="house-room.set-mode-ui1.click"
						onClick={() => setMode("closed")}
						className="house-return"
						title="기존 배경과 일반 대화로 돌아가기"
					>
						<svg
							aria-hidden="true"
							width="14"
							height="14"
							viewBox="0 0 16 16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.8"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M10 3 5 8l5 5" />
						</svg>
						대화로
					</button>
					<div className="house-location">
						<b>
							{atHome
								? space === "office"
									? "현대식 사무실"
									: "나이아의 집"
								: "함께 작업"}
						</b>
						<small>
							{count
								? [
										count - queued ? "진행 " + (count - queued) + "건" : "",
										queued ? "대기 " + queued + "건" : "",
									]
										.filter(Boolean)
										.join(" · ")
								: limit
									? members.length + " / " + limit + "명"
									: "연결 확인 중"}
						</small>
					</div>
					<nav aria-label="집 메뉴">
						<button
							type="button"
							data-usage-event="house-room.set-panel-ui1.click"
							onClick={(e) => {
								returnTarget.current = e.currentTarget;
								setPanel("invite");
								refresh((n) => n + 1);
							}}
						>
							＋ 초대
						</button>
						{atHome && (
							<button
								type="button"
								ref={editButton}
								data-usage-event="house-room.set-panel-ui2.click"
								onClick={() => {
									returnTarget.current = "edit";
									setPanel("");
									setMode("edit");
								}}
							>
								집 꾸미기
							</button>
						)}
						<HouseIdeas
							space={adk}
							jobs={jobs}
							members={members}
							available={
								!panel &&
								!count &&
								!posting &&
								!dirty &&
								!loading &&
								!!limit &&
								!decorIssue &&
								!historyIssue
							}
							onHistory={(who, jobId) => {
								if (current(who)?.id !== jobId) return;
								// The suggestion always targets the latest result. An ordinary
								// avatar click still restores the last read position.
								reading.current.delete(who);
								history(who);
							}}
							onSpeak={speak}
							display={name}
						/>
						<button
							type="button"
							data-usage-event="house-room.button-ui2.click"
							onClick={(e) =>
								history(
									selected[0] || members[0] || jobs[0]?.who || "",
									e.currentTarget,
								)
							}
						>
							내역
						</button>
					</nav>
				</div>
			)}
			<div
				className="house-stage"
				data-count={members.length}
				ref={(el) => {
					if (el) el.inert = editing || !!panel;
				}}
			>
				{members.map((id, i) => {
					const others = jobs.filter((j) => j.who === id && active(j));
					const j = current(id),
						tipId = tipPrefix + "-" + i,
						work = active(j),
						show = badge(j, now),
						resting = !editing && !panel && !show && talker !== id,
						greeting = resting && petFriend === id,
						checked = selected.includes(id);
					return (
						<div
							key={id}
							data-resting={resting ? id : undefined}
							data-pet-smile={greeting || undefined}
							className={
								"house-seat" +
								(checked ? " checked" : "") +
								(work ? " busy" : "")
							}
							style={{ "--seat": i } as React.CSSProperties}
						>
							<button
								type="button"
								className="house-actor"
								data-usage-event="house-room.house-actor-ui1.click"
								onClick={(e) => history(id, e.currentTarget)}
								aria-label={name(id) + " 작업 내역"}
								aria-describedby={!editing && show ? tipId : undefined}
								title={show ? undefined : "클릭해서 작업 내역 보기"}
							>
								{!editing && show && j && <Status job={j} others={others} />}
								<span className="house-character">
									<RoomAvatar
										key={artVersion.get(id) ?? 0}
										nvaModel={id}
										onRoomIssue={reportArt}
										roomEditing={editing}
										roomTalking={talker === id && !editing}
										roomMood={
											work
												? "think"
												: greeting || (show && j?.state === "done")
													? "happy"
													: show && j?.state === "failed"
														? "sad"
														: "neutral"
										}
									/>
								</span>
								{work && (
									<span className="house-sparks" aria-hidden="true">
										✦<i>✧</i>
									</span>
								)}
								{!editing && show && j && (
									<Hover j={j} id={tipId} others={others} />
								)}
							</button>
							{!editing && (
								<button
									type="button"
									className="house-name"
									aria-label={name(id) + " 선택"}
									aria-pressed={checked}
									disabled={selectionLocked(id)}
									data-usage-event="house-room.house-name-ui1.click"
									onClick={() => toggle(id)}
								>
									{checked ? "✓ " : ""}
									{name(id)}
								</button>
							)}
						</div>
					);
				})}
			</div>
			{atHome && !editing && <VisitProps />}
			{!editing && (
				<div
					className="house-dock"
					ref={(el) => {
						if (el) el.inert = !!panel;
					}}
				>
					{!panel && historyAlert}
					{(!limit || !members.length) && (
						<div className="house-note" role="status">
							{loading
								? "아바타와 실행 한도를 확인하고 있어요."
								: !limit
									? dirty
										? "연결이 끊겼어요. 초안은 유지돼요."
										: "에이전트에 연결할 수 없습니다."
									: "설정에서 동영상 아바타를 추가해 주세요."}
							{!loading && (
								<button type="button" data-usage-event="house-room.button-ui3.click" onClick={() => refresh((n) => n + 1)}>
									다시 확인
								</button>
							)}
						</div>
					)}
					{!!members.length && (
						<>
							{notice && (
								<div className="house-note" role="alert">
									{notice}
									<button type="button" data-usage-event="house-room.set-notice-ui1.click" onClick={() => setNotice("")}>
										닫기
									</button>
								</div>
							)}
							{!!hiddenDrafts.length && (
								<div className="house-drafts">
									<span>작성 중</span>
									{hiddenDrafts.map((id) => {
										const label = id === "*" ? "공통 질문" : name(id);
										const busy = id !== "*" && active(current(id));
										return (
											<button
												key={id}
												type="button"
												aria-label={label + " 초안 열기"}
												disabled={posting}
												data-usage-event="house-room.show-draft-ui1.click"
												onClick={() => showDraft(id)}
											>
												{label}
												{busy ? " · 작업 중" : ""}
											</button>
										);
									})}
								</div>
							)}
							<div className="house-actions">
								<div>
									<button
										type="button"
										aria-pressed={!shared}
										disabled={posting}
										data-usage-event="house-room.set-shared-ui1.click"
										onClick={() => {
											setShared(false);
											setNotice("");
										}}
									>
										개별 지시
									</button>
									<button
										type="button"
										aria-pressed={shared}
										disabled={posting}
										data-usage-event="house-room.set-group-ui2.click"
										onClick={() => {
											if (!shared && !question) setGroup(recipients);
											setShared(true);
											setNotice("");
										}}
									>
										공통 질문
									</button>
									<button
										type="button"
										disabled={posting}
										aria-haspopup="dialog"
										data-usage-event="house-room.set-panel-ui3.click"
										onClick={(e) => {
											returnTarget.current = e.currentTarget;
											setPanel("models");
										}}
									>
										{routes.project && !shared
											? "모델 · 나이아 소스"
											: "모델·폴더"}
									</button>
								</div>
								<span>
									{shared
										? "모두에게 같은 질문 · 도구 사용 안 함"
										: routes.project
											? "한 명당 3건 · 소스 작업은 파일을 나눠 주세요"
											: "한 명당 동시 3건 · 초과 시 자동 대기"}
								</span>
								<button
									type="button"
									disabled={posting}
									data-usage-event="house-room.set-notice-ui2.click"
									onClick={() => {
										select(members);
										setNotice("");
									}}
								>
									모두 선택
								</button>
							</div>
							<div className="house-send">
								<div ref={fields} className="house-fields">
									{inputKeys.map((id) => (
										<label key={id}>
											<span>
												{id === "*"
													? recipients.map(name).join(", ") || "받는 사람 선택"
													: [name(id), workerChoice(routes.choices[id])?.[2]]
															.filter(Boolean)
															.join(" · ")}
											</span>
											<textarea
												data-owner={id}
												rows={1}
												value={drafts[id] || ""}
												maxLength={6000}
												disabled={posting}
												placeholder={
													shared
														? "질문 입력"
														: active(current(id))
															? "추가 작업 입력"
															: "할 일 입력"
												}
												onChange={(e) => {
													const v = e.target.value;
													// Freeze the visible recipients when typing starts.
													if (id === "*" && !drafts[id]?.trim() && v.trim())
														setGroup(recipients);
													write((prev) => ({ ...prev, [id]: v }));
												}}
												onKeyDown={(e) => {
													if (
														e.key === "Enter" &&
														!e.nativeEvent.isComposing &&
														!e.shiftKey &&
														(inputKeys.length === 1 || e.ctrlKey || e.metaKey)
													) {
														e.preventDefault();
														void run();
													}
												}}
											/>
										</label>
									))}
									{!inputKeys.length && (
										<span className="house-empty">
											일을 맡길 아바타의 이름을 선택하세요.
										</span>
									)}
								</div>
								<button
									type="button"
									disabled={!limit || !sending.length || posting}
									data-usage-event="house-room.house-primary-ui1.click"
									onClick={() => void run()}
									className="house-primary"
								>
									{posting
										? "준비 중"
										: sending.length
											? sending.length + "명에게 보내기"
											: "보내기"}{" "}
									↑
								</button>
							</div>
						</>
					)}
				</div>
			)}
			{panel && !editing && (
				<>
					<button
						type="button"
						className="house-shade"
						tabIndex={-1}
						data-usage-event="house-room.house-shade-ui1.click"
						onClick={close}
						aria-label="바깥쪽 닫기"
					/>
					<aside
						className={
							"house-side" + (panel === "history" ? " house-history" : "")
						}
						role="dialog"
						aria-modal="true"
						aria-label={panelTitle}
						onKeyDown={(e) => {
							if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
							const controls = e.currentTarget.querySelectorAll<HTMLElement>(
								'button:enabled, select:enabled, [tabindex="0"]',
							);
							const first = controls[0],
								last = controls[controls.length - 1];
							if (first && last && e.target === (e.shiftKey ? first : last)) {
								e.preventDefault();
								(e.shiftKey ? last : first).focus();
							}
						}}
					>
						<header>
							<h2>
								{panelTitle}
								{panel === "history" && <small>{items.length}건</small>}
							</h2>
							<button ref={closePanel} type="button" data-usage-event="house-room.button-ui4.click" onClick={close}>
								닫기 ×
							</button>
						</header>
						{panel === "models" ? (
							<div className="house-models">
								<p>
									다음 지시부터 선택한 모델을 사용해요. Fable은 추가 크레딧이
									필요할 수 있어요.
								</p>
								{members.map((id) => (
									<label key={id}>
										{name(id)}
										<select
											aria-label={name(id) + " 작업 모델"}
											disabled={posting}
											value={routes.choices[id] ?? ""}
											data-usage-event="house-room.select-ui1.select"
											onChange={(e) =>
												changeRoutes({
													...routes,
													choices: {
														...routes.choices,
														[id]: e.target.value,
													},
												})
											}
										>
											<option value="">메인 모델 사용</option>
											{["codex", "claude-code-cli"].map((p) => (
												<optgroup
													key={p}
													label={p === "codex" ? "Codex 구독" : "Claude 구독"}
												>
													{workerModels
														.filter(([provider]) => p === provider)
														.map(([, m, title]) => (
															<option key={m} value={p + ":" + m}>
																{title}
															</option>
														))}
												</optgroup>
											))}
										</select>
									</label>
								))}
								<label>
									등록한 휴대폰의 작업 범위
									<select
										aria-label="모바일 작업 범위"
										value={routes.access}
										data-usage-event="house-room.select-ui2.select"
										onChange={(e) =>
											changeRoutes({
												...routes,
												access: e.target.value as Access,
											})
										}
									>
										<option value="ask">질문만 · 도구 끔</option>
										<option value="workspace">질문과 기본 작업공간</option>
										<option value="project">
											질문과 기본 작업공간, 나이아 소스
										</option>
									</select>
								</label>
								<p>
									휴대폰에서 맡긴 작업도 이 PC의 모델과 권한을 사용해요. 변경한
									범위는 다음 지시부터 적용돼요.
								</p>
								<label>
									개별 지시를 실행할 폴더
									<select
										aria-label="작업 폴더"
										value={routes.project ? "project" : "workspace"}
										data-usage-event="house-room.select-ui3.select"
										onChange={(e) =>
											changeRoutes({
												...routes,
												project: e.target.value === "project",
											})
										}
									>
										<option value="workspace">기본 작업공간</option>
										<option value="project">나이아 소스</option>
									</select>
								</label>
								<p>
									{routes.project
										? "PC 앱의 소스를 직접 수정할 수 있어요. 동시에 작업할 때는 담당 파일을 나눠 주세요. 변경 내용은 빌드와 배포 후에 반영됩니다."
										: "나이아 자체를 개발할 때는 나이아 소스를 선택하세요."}
								</p>
								{routes.project && (
									<HouseUpdate
										busy={
											!!count ||
											dirty ||
											posting ||
											!!historyIssue ||
											!!decorIssue
										}
									/>
								)}
								<p>
									Claude는 파일 읽기와 편집을 지원해요. 공통 질문은 도구를
									사용하지 않아요.
								</p>
								{saveIssue && (
									<p role="alert">이 창을 닫을 때까지만 설정이 유지됩니다.</p>
								)}
							</div>
						) : panel === "invite" ? (
							<>
								<p>
									{limit
										? "기본 아바타 포함 " +
											members.length +
											" / " +
											limit +
											(drafts["*"]?.trim()
												? "명 · 공통 질문에 추가하려면 이름을 선택하세요."
												: "명 · 초대하면 함께 선택됩니다.")
										: loading
											? "실행 한도 확인 중"
											: "연결 확인이 필요합니다."}
								</p>
								<div className="house-guests">
									{catalog.map((id) => {
										const here = members.includes(id),
											leader = id === members[0],
											work = active(current(id));
										const blocked =
											posting ||
											(here
												? leader ||
													work ||
													!!drafts[id]?.trim() ||
													(question && group.includes(id))
												: members.length >= limit);
										return (
											<button
												type="button"
												key={id}
												disabled={blocked || loading}
												aria-pressed={here}
												data-usage-event="house-room.set-members-ui1.click"
												onClick={() => {
													if (here) {
														setMembers((prev) => prev.filter((i) => i !== id));
														return;
													}
													setMembers((prev) => [...prev, id]);
													if (!question || !shared)
														select((prev) => [...prev, id]);
												}}
											>
												<b>{name(id)}</b>
												<span>
													{leader
														? "기본"
														: work
															? "작업 중"
															: here &&
																	(drafts[id]?.trim() ||
																		(question && group.includes(id)))
																? "작성 중"
																: here
																	? "내보내기"
																	: blocked
																		? "정원 마감"
																		: "＋ 초대"}
												</span>
											</button>
										);
									})}
								</div>
								{!loading && !catalog.length && (
									<p>설치된 동영상 아바타가 없습니다.</p>
								)}
								<button type="button" className="house-primary" data-usage-event="house-room.house-primary-ui2.click" onClick={close}>
									{atHome ? "집으로 돌아가기" : "작업으로 돌아가기"}
								</button>
							</>
						) : (
							<>
								{historyAlert}
								<div
									className="house-tabs"
									role="group"
									aria-label="아바타별 내역"
								>
									{choices.map((id, i) => (
										<button
											type="button"
											key={id}
											title={name(id)}
											ref={focus === id ? activeTab : undefined}
											aria-pressed={focus === id}
											data-usage-event="house-room.set-focus-ui1.click"
											onClick={() => setFocus(id)}
											onKeyDown={(e) => {
												if (e.altKey || e.ctrlKey || e.metaKey) return;
												const n = choices.length;
												const next =
													e.key === "ArrowLeft"
														? (i + n - 1) % n
														: e.key === "ArrowRight"
															? (i + 1) % n
															: e.key === "Home"
																? 0
																: e.key === "End"
																	? n - 1
																	: -1;
												if (next < 0) return;
												e.preventDefault();
												setFocus(choices[next]);
												e.currentTarget.parentElement
													?.querySelectorAll("button")
													[next]?.focus();
											}}
										>
											{name(id)}
											{active(current(id)) ? " •" : ""}
										</button>
									))}
								</div>
								{members.includes(focus) && missingArt.includes(focus) && (
									<div className="house-note house-storage">
										<span>아바타를 표시할 수 없어요.</span>
										<button type="button" data-usage-event="house-room.button-ui5.click" onClick={retryArt}>
											아바타 다시 불러오기
										</button>
									</div>
								)}
								<HistoryReader
									key={focus}
									owner={focus}
									label={name(focus)}
									memory={reading.current}
									items={items}
									action={
										members.includes(focus) && (
											<button
												type="button"
												className="house-primary"
												disabled={selectionLocked(focus)}
												data-usage-event="house-room.house-primary-ui3.click"
												onClick={() => {
													toggle(focus);
													close();
												}}
											>
												{selected.includes(focus)
													? "선택 해제"
													: "작업 담당으로 선택"}
											</button>
										)
									}
								>
									{!items.length && (
										<p>
											아직 맡긴 작업이 없어요. 이름을 선택하고 할 일을 입력해
											주세요.
										</p>
									)}
									{items.map((j) => (
										<article key={j.id} data-entry={j.id}>
											<small>
												{new Date(j.start).toLocaleString("ko-KR")} ·{" "}
												{duration(j)}
											</small>
											<h3>{j.task}</h3>
											<div className="house-meta">
												<b>{workStatus(j)}</b> · {modelLabel(j)}
												{j.project && " · 나이아 소스"}
												{j.mobile && " · 모바일"}
											</div>
											{j.phase !== workStatus(j) && <p>{j.phase}</p>}
											{j === items[0] && j.project && j.state === "done" && (
												<HouseUpdate
													busy={
														!!count ||
														dirty ||
														posting ||
														!!historyIssue ||
														!!decorIssue
													}
												/>
											)}
											{j.approval && (
												<section
													key={j.approval.id}
													className="house-approval"
													tabIndex={-1}
													aria-label="승인 요청 내용"
												>
													<b>{j.approval.name}</b>
													<p>{j.approval.description}</p>
													<button
														type="button"
														data-usage-event="house-room.button-ui6.click"
														onClick={() => board.current?.approve(j, false)}
													>
														거절
													</button>
													<button
														type="button"
														data-usage-event="house-room.button-ui7.click"
														onClick={() => board.current?.approve(j, true)}
													>
														이번 한 번 승인
													</button>
												</section>
											)}
											{active(j) && (
												<button
													type="button"
													disabled={j.state === "stopping"}
													data-usage-event="house-room.button-ui8.click"
													onClick={() => board.current?.stop(j.id)}
												>
													{j.state === "queued" ? "대기 취소" : "작업 중단"}
												</button>
											)}
											{j.truncated && (
												<div className="house-partial" role="note">
													{j.truncated === "unknown"
														? "예전 기록이 저장 한도에 닿아 답변 끝부분이 빠졌을 수 있어요."
														: "답변이 길어 앞부분만 보관했어요."}
												</div>
											)}
											{j.answer && (
												<div className="house-answer">{j.answer}</div>
											)}
											{recovery(j)}
										</article>
									))}
								</HistoryReader>
							</>
						)}
					</aside>
				</>
			)}
		</div>
	);
}
