// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at ebbcc67bebbec949851de6be52f9e31377b19d04 · Apache-2.0
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";

interface TitleBarProps {
	appVisible: boolean;
	onToggleApp: () => void;
	title?: string;
	onHouse?: () => void;
	houseOpen?: boolean;
	houseBusy?: number;
	houseHistoryIssue?: boolean;
	houseDecorIssue?: boolean;
}

export function TitleBar({
	appVisible,
	onToggleApp,
	title = "Naia",
	onHouse,
	houseOpen = false,
	houseBusy = 0,
	houseHistoryIssue = false,
	houseDecorIssue = false,
}: TitleBarProps) {
	const appWindow = getCurrentWindow();
	const houseButton = useRef<HTMLButtonElement>(null);
	const wasOpen = useRef(houseOpen);
	useEffect(() => {
		// The focused element disappears with the room. Respect a deliberate
		// focus change in the chat or another panel during the transition.
		if (
			wasOpen.current &&
			!houseOpen &&
			document.activeElement === document.body
		)
			houseButton.current?.focus({ preventScroll: true });
		wasOpen.current = houseOpen;
	}, [houseOpen]);

	function handleDragStart(e: React.MouseEvent) {
		if ((e.target as HTMLElement).closest(".titlebar-buttons")) return;
		// Double-click: toggle maximize/restore (same as OS native titlebar)
		if (e.detail === 2) {
			appWindow.isMaximized().then((maximized) => {
				maximized ? appWindow.unmaximize() : appWindow.maximize();
			});
			return;
		}
		e.preventDefault();
		appWindow.startDragging();
	}

	return (
		<div className="titlebar" onMouseDown={handleDragStart}>
			<div
				className="titlebar-brand"
				aria-label={`Naia - ${title.trim() || "Naia"}`}
			>
				<img className="titlebar-logo" src="/brand/naia-logo.png" alt="" />
				<span className="titlebar-label">{title.trim() || "Naia"}</span>
			</div>
			<div className="titlebar-buttons">
				{onHouse && (
					<button
						type="button"
						className="titlebar-btn"
						style={{
							width: "auto",
							padding: "0 10px",
							gap: 5,
							color: "var(--cream, #f6e5C2)",
						}}
						ref={houseButton}
						aria-expanded={houseOpen}
						title={houseOpen ? "나이아의 집 닫기" : "나이아의 집 열기"}
						onClick={onHouse}
					>
						<svg
							width="15"
							height="15"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.7"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							<path d="M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9" />
						</svg>
						{houseBusy ? `집 · ${houseBusy}명 작업 중` : "나이아의 집"}
						{houseHistoryIssue && (
							<output style={{ color: "#ffd38a" }}>· 내역 확인</output>
						)}
						{houseDecorIssue && (
							<output style={{ color: "#ffd38a" }}>· 배치 미저장</output>
						)}
					</button>
				)}
				<button
					type="button"
					className="titlebar-btn"
					onClick={onToggleApp}
					title={appVisible ? "채팅 숨기기 (Ctrl+B)" : "채팅 보이기 (Ctrl+B)"}
				>
					<svg
						aria-hidden="true"
						width="14"
						height="14"
						viewBox="0 0 14 14"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
					>
						<rect x="1" y="1" width="12" height="12" rx="1.5" />
						{appVisible ? (
							<line x1="6" y1="1" x2="6" y2="13" />
						) : (
							<line x1="6" y1="1" x2="6" y2="13" strokeDasharray="2 2" />
						)}
					</svg>
				</button>
				<button
					type="button"
					className="titlebar-btn"
					onClick={() => appWindow.minimize()}
					title="최소화"
				>
					&#8211;
				</button>
				<button
					type="button"
					className="titlebar-btn"
					onClick={async () => {
						if (await appWindow.isMaximized()) {
							appWindow.unmaximize();
						} else {
							appWindow.maximize();
						}
					}}
					title="최대화"
				>
					&#9633;
				</button>
				<button
					type="button"
					className="titlebar-btn titlebar-btn-close"
					onClick={() => appWindow.close()}
					title="닫기"
				>
					&#10005;
				</button>
			</div>
		</div>
	);
}
