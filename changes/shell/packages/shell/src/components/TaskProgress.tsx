import { useEffect, useState, useSyncExternalStore } from "react";
import {
	currentTask,
	dismissTask,
	refreshTask,
	restoreTask,
	subscribeTask,
	toggleTask,
} from "../lib/task-progress";
import "./task-progress.css";

const labels = {
	running: "진행 중",
	waiting: "대기",
	done: "완료",
	stopped: "중단",
	failed: "실패",
	unknown: "확인 필요",
};
const icons = {
	running: "↻",
	waiting: "◷",
	done: "✓",
	stopped: "■",
	failed: "!",
	unknown: "?",
};
function elapsed(t: number) {
	const n = Math.floor(Math.max(0, t) / 1000);
	return [Math.floor(n / 60), n % 60]
		.map((x) => String(x).padStart(2, "0"))
		.join(":");
}
export function TaskProgress({ stop }: { stop: (id: string) => void }) {
	const task = useSyncExternalStore(subscribeTask, currentTask);
	const [now, tick] = useState(Date.now);
	const [log, show] = useState(false);
	useEffect(() => restoreTask(), []);
	useEffect(() => {
		show(false);
		if (task?.state !== "running") return;
		tick(Date.now());
		const timer = setInterval(() => tick(Date.now()), 1000);
		const check = () => {
			if (!document.hidden) void refreshTask();
		};
		window.addEventListener("online", check);
		document.addEventListener("visibilitychange", check);
		return () => {
			clearInterval(timer);
			window.removeEventListener("online", check);
			document.removeEventListener("visibilitychange", check);
		};
	}, [task?.id, task?.state]);
	if (!task) return null;
	const active = task.state === "running";
	const time = (active ? now : task.at) - task.start;
	if (
		active &&
		time < 1600 &&
		!task.steps.length &&
		!task.note &&
		!task.restored
	)
		return null;
	const stages = [...task.steps].sort(
		(a, b) =>
			Number(b.state === "running") - Number(a.state === "running") ||
			b.at - a.at,
	);
	const list = log ? task.steps : stages.slice(0, 3);
	const done = task.steps.filter((s) => s.state === "done").length;
	return (
		<section className="naia-task" aria-label="작업 상태">
			<div className="task-line">
				<strong role="status" data-state={task.state}>
					{icons[task.state]} 작업 {labels[task.state]}
				</strong>
				<time>{elapsed(time)} 경과</time>
				{task.background ? (
					<button type="button" data-usage-event="task-progress.toggle-task-ui1.click" onClick={toggleTask}>
						펼치기
					</button>
				) : active ? (
					<button
						type="button"
						title="앱을 켜 둔 채 상태창을 접습니다"
						data-usage-event="task-progress.toggle-task-ui2.click"
						onClick={toggleTask}
					>
						백그라운드 실행
					</button>
				) : (
					<button type="button" data-usage-event="task-progress.dismiss-task-ui1.click" onClick={dismissTask}>
						닫기
					</button>
				)}
			</div>
			{!task.background && (
				<>
					{task.note && <p>{task.note}</p>}
					{active && !list.length && <p>응답 대기 중 · 30초마다 자동 확인</p>}
					{!active && task.steps.length > 0 && (
						<p>
							기록된 단계 {task.steps.length}개 중 {done}개 완료
							{task.state === "done" && !task.answer
								? " · 답변은 채팅창에 표시됩니다."
								: ""}
						</p>
					)}
					{task.answer && <p className="task-answer">{task.answer}</p>}
					{(active || log) && list.length > 0 && (
						<ol>
							{list.map((s) => (
								<li key={s.id} data-state={s.state}>
									{log && <time>{elapsed(s.at - task.start)} </time>}
									{icons[s.state]} {s.label} · {labels[s.state]}
								</li>
							))}
						</ol>
					)}
					{log && (
						<p>
							마지막 신호 {new Date(task.at).toLocaleTimeString()} · 최근
							48단계까지 표시
						</p>
					)}
					<div className="task-line">
						<button
							type="button"
							aria-expanded={log}
							data-usage-event="task-progress.button-ui1.click"
							onClick={() => show(!log)}
						>
							{log ? "로그 접기" : "상세 로그"}
						</button>
						{(active || task.state === "unknown") && (
							<button type="button" data-usage-event="task-progress.button-ui2.click" onClick={() => void refreshTask()}>
								상태 재조회
							</button>
						)}
						{active && (
							<button
								type="button"
								disabled={task.stopping}
								data-usage-event="task-progress.button-ui3.click"
								onClick={() => stop(task.id)}
							>
								작업 중단
							</button>
						)}
					</div>
				</>
			)}
		</section>
	);
}
