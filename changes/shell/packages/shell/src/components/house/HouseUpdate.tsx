import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

const labels: Record<string, string> = {
	prepare: "소스와 권한 확인",
	types: "타입 검사",
	tests: "집과 대화 기능 테스트",
	web: "화면 빌드",
	desktop: "PC 앱 빌드",
	changed: "빌드 중 변경 확인",
	preflight: "배포 전 검사",
	restart: "백업 및 재시작",
	installed: "새 버전 적용 완료",
	unchanged: "변경 사항이 없어 기존 버전을 유지했어요",
	verified: "빌드 검증 완료",
};
type Progress = {
	phase: string;
	state: "running" | "failed" | "done";
	started: number;
	at: number;
};
export function HouseUpdate({ busy }: { busy: boolean }) {
	const [status, setStatus] = useState<Progress | null>(null);
	const [waiting, setWaiting] = useState(false);
	const [error, setError] = useState("");
	const [tick, setTick] = useState(0);
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		let stale = false,
			timer = 0;
		const read = async () => {
			try {
				const v = await invoke<Progress | null>("house_build_status");
				if (stale) return;
				setStatus(v || null);
				setNow(Date.now());
				if (v?.state === "running") timer = window.setTimeout(read, 2500);
			} catch {
				if (!stale) setError("이 PC의 소스 적용 설정을 확인해 주세요.");
			}
		};
		if (!waiting) void read();
		return () => {
			stale = true;
			window.clearTimeout(timer);
		};
	}, [waiting, tick]);
	const running = status?.state === "running";
	const elapsed = Math.max(
		0,
		Math.floor((now - (status?.started ?? now)) / 1000),
	);
	async function start() {
		if (waiting || running || busy) return;
		if (
			!window.dispatchEvent(
				new Event("naia-before-deploy", { cancelable: true }),
			)
		) {
			setError("작업을 마치고 작성 중인 내용을 저장한 뒤 다시 시도하세요.");
			return;
		}
		setWaiting(true);
		setError("");
		try {
			if (await invoke<boolean>("house_build_start")) {
				const previous = status?.started;
				for (let i = 0; i < 20; i++) {
					await new Promise((resolve) => setTimeout(resolve, 500));
					const v = await invoke<Progress | null>("house_build_status");
					if (v && (v.started !== previous || v.state === "running")) {
						setTick((n) => n + 1);
						return;
					}
				}
				setError(
					"실행을 확인하지 못했어요. 이 창을 다시 열어 상태를 확인하세요.",
				);
			}
		} catch {
			setError("빌드 도구를 시작하지 못했어요. PC 설정을 확인해 주세요.");
		} finally {
			setWaiting(false);
		}
	}
	return (
		<section className="house-update" aria-label="PC 소스 적용">
			<button
				type="button"
				data-usage-event="house-update.button-ui1.click"
				onClick={start}
				disabled={busy || waiting || running}
			>
				{waiting
					? "시작 확인 중…"
					: running
						? "적용 준비 중…"
						: "검증 후 적용하고 재시작"}
			</button>
			<div role="status">
				{error ||
					(busy ? (
						"작업과 초안 저장을 마치면 적용할 수 있어요."
					) : status ? (
						<>
							{labels[status.phase] || "상태 확인"}
							{running &&
								" · " +
									Math.floor(elapsed / 60) +
									"분 " +
									(elapsed % 60) +
									"초"}
							{status.state === "failed" &&
								" 단계에서 중단됐어요. PC의 house-update.log를 확인하세요."}
							{!running && " · " + new Date(status.at).toLocaleString("ko-KR")}
						</>
					) : (
						"검증을 통과하면 기존 버전과 기억을 백업하고 PC 앱만 다시 열어요."
					))}
			</div>
		</section>
	);
}
