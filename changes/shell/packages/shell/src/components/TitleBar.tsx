// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";
import { t } from "../lib/i18n";
import {
	formatPrimaryShortcut,
	shortcutPlatform,
} from "../lib/platform-shortcuts";

interface TitleBarProps {
	appVisible: boolean;
	onToggleApp: () => void;
	title?: string;
	onHouse?: () => void;
	onTeam?: (mode: "team" | "invite") => void;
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
	onTeam,
	houseOpen = false,
	houseBusy = 0,
	houseHistoryIssue = false,
	houseDecorIssue = false,
}: TitleBarProps) {
	const appWindow = getCurrentWindow();
	const platform = shortcutPlatform();
	const isMac = platform === "macos";
	const toggleShortcut = formatPrimaryShortcut("B", platform);
	const displayTitle = title.trim() || "Naia";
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

	const brand = (
		<div className="titlebar-brand" aria-label={`Naia - ${displayTitle}`}>
			<img className="titlebar-logo" src="/brand/naia-logo.png" alt="" />
			<span className="titlebar-label">{displayTitle}</span>
		</div>
	);

	const houseToggle = onHouse && (
				<>
					{onTeam && <>
						<button type="button" className="titlebar-btn stage-command" onClick={() => onTeam("invite")} title="아바타 초대·제외" aria-label="아바타 초대·제외">
							<span aria-hidden="true">＋</span> 초대
						</button>
						<button type="button" className="titlebar-btn stage-command" onClick={() => onTeam("team")} title="현재 배경에서 아바타별 작업" aria-label="함께 작업">
							함께 작업
						</button>
					</>}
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
				</>
	);
	const toggleVerb = appVisible ? t("hardkoG1a.titleBar.hideChat") : t("hardkoG1a.titleBar.showChat");
	const toggleBtn = (
		<button
			type="button"
			className="titlebar-btn"
			data-usage-event="title-bar.on-toggle-app-1.click"
			onClick={onToggleApp}
			title={`${toggleVerb} (${toggleShortcut})`}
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
	);

	const minimizeBtn = (
		<button
			type="button"
			className={
				isMac
					? "titlebar-btn titlebar-btn-traffic titlebar-btn-traffic--minimize"
					: "titlebar-btn"
			}
			data-macos-traffic={isMac ? "minimize" : undefined}
			data-usage-event="title-bar.button-2.click"
			onClick={() => appWindow.minimize()}
			title={t("hardkoG1a.titleBar.minimize")}
		>
			&#8211;
		</button>
	);

	const maximizeBtn = (
		<button
			type="button"
			className={
				isMac
					? "titlebar-btn titlebar-btn-traffic titlebar-btn-traffic--maximize"
					: "titlebar-btn"
			}
			data-macos-traffic={isMac ? "maximize" : undefined}
			data-usage-event="title-bar.button-3.click"
			onClick={async () => {
				if (await appWindow.isMaximized()) {
					appWindow.unmaximize();
				} else {
					appWindow.maximize();
				}
			}}
			title={t("hardkoG1a.titleBar.maximize")}
		>
			&#9633;
		</button>
	);

	const closeBtn = (
		<button
			type="button"
			className={
				isMac
					? "titlebar-btn titlebar-btn-traffic titlebar-btn-traffic--close"
					: "titlebar-btn titlebar-btn-close"
			}
			data-macos-traffic={isMac ? "close" : undefined}
			data-usage-event="title-bar.button-4.click"
			onClick={() => appWindow.close()}
			title={t("hardkoG1a.close")}
		>
			&#10005;
		</button>
	);

	return (
		<div
			className={isMac ? "titlebar titlebar--macos" : "titlebar"}
			data-titlebar-platform={platform}
			onMouseDown={handleDragStart}
		>
			{isMac ? (
				<>
					<div
						className="titlebar-buttons titlebar-traffic-lights"
						data-macos-window-controls="true"
					>
						{closeBtn}
						{minimizeBtn}
						{maximizeBtn}
					</div>
					{brand}
					<div className="titlebar-buttons">{houseToggle}{toggleBtn}</div>
				</>
			) : (
				<>
					{brand}
					<div className="titlebar-buttons">
						{houseToggle}{toggleBtn}
						{minimizeBtn}
						{maximizeBtn}
						{closeBtn}
					</div>
				</>
			)}
		</div>
	);
}
