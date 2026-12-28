// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { useEffect, useRef, useState } from "react";
import { getAdkPath } from "../lib/adk-store";
import { subscribeLocalBridgeWebFs } from "../lib/web-runtime/web-fs";
import {
	type ConversationSession,
	deleteConversation,
	getConversationHistory,
	listConversations,
} from "../lib/conversation-store";
import { t } from "../lib/i18n";
import { Logger } from "../lib/logger";
import { useChatStore } from "../stores/chat";

function formatDate(timestamp: number): string {
	const d = new Date(timestamp);
	return d.toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function isLegacyChannelSession(key: string): boolean {
	return (
		/^discord:(?:dm|channel):\d+$/.test(key) ||
		/^agent:[^:]+:discord:direct:/.test(key)
	);
}

export function HistoryTab({ onLoadSession }: { onLoadSession: () => void }) {
	const [sessions, setSessions] = useState<ConversationSession[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [deleteError, setDeleteError] = useState(false);
	// 로컬 대화 transcript는 localSessionId(chat-<ts>-<rand>)를 키로 식별한다.
	const currentSessionId = useChatStore((s) => s.localSessionId);
	const selection = useRef(0);
	const listing = useRef(0);
	const workspace = useRef(getAdkPath());

	useEffect(() => {
		void loadSessions();
		const reload = () => {
			workspace.current = getAdkPath();
			selection.current++;
			setSessions([]);
			void loadSessions();
		};
		const changed = () => { if (workspace.current !== getAdkPath()) reload(); };
		const unsubscribe = subscribeLocalBridgeWebFs(reload);
		window.addEventListener("naia-adk-path-changed", changed);
		return () => {
			selection.current++;
			listing.current++;
			unsubscribe();
			window.removeEventListener("naia-adk-path-changed", changed);
		};
	}, []);

	async function loadSessions() {
		const ticket = ++listing.current;
		setIsLoading(true);
		setLoadError(null);
		try {
			const result = await listConversations();
			if (ticket !== listing.current || workspace.current !== getAdkPath()) return;
			// #610: drop legacy Discord channel sessions from the product history list.
			setSessions(result.filter((s) => !isLegacyChannelSession(s.key)));
		} catch (err) {
			if (ticket !== listing.current) return;
			Logger.warn("HistoryTab", "Failed to load sessions", {
				error: String(err),
			});
			setLoadError(String(err));
		} finally {
			if (ticket === listing.current) setIsLoading(false);
		}
	}

	async function handleLoadSession(key: string) {
		const ticket = ++selection.current;
		if (key === currentSessionId || workspace.current !== getAdkPath()) return;
		try {
			const messages = await getConversationHistory(key);
			const store = useChatStore.getState();
			if (ticket !== selection.current || getAdkPath() !== workspace.current ||
				currentSessionId !== store.localSessionId) return;
			store.newConversation();
			store.setLocalSessionId(key);
			store.setSessionId("agent:main:main");
			store.setMessages(messages);
			onLoadSession();
		} catch (err) {
			Logger.warn("HistoryTab", "Failed to load session", {
				error: String(err),
			});
		}
	}

	async function handleDeleteSession(key: string) {
		if (workspace.current !== getAdkPath()) return;
		if (!window.confirm(t("history.deleteConfirm"))) return;
		selection.current++;
		const owner = workspace.current;
		try {
			setDeleteError(false);
			const deleted = await deleteConversation(key);
			if (owner !== getAdkPath() || owner !== workspace.current) return;
			if (!deleted) {
				setDeleteError(true);
				return;
			}
			useChatStore.getState().deleteSessionOverlay(key);
			setSessions((prev) => prev.filter((s) => s.key !== key));
			if (key === useChatStore.getState().localSessionId) {
				const store = useChatStore.getState();
				store.newConversation();
				store.setSessionId("agent:main:main");
			}
		} catch (err) {
			setDeleteError(true);
			Logger.warn("HistoryTab", "Failed to delete session", {
				error: String(err),
			});
		}
	}

	if (isLoading) {
		return <div className="history-tab-loading">{t("progress.loading")}</div>;
	}

	if (loadError) {
		return (
			<div className="history-tab-error">
				<span>{t("history.agentUnreachable")}</span>
				<button type="button" className="history-retry-btn" data-usage-event="history-tab.button-1.click" onClick={() => void loadSessions()}>
					{t("common.retry")}
				</button>
			</div>
		);
	}

	if (sessions.length === 0) {
		return <div className="history-tab-empty">{t("history.empty")}</div>;
	}

	return (
		<div className="history-tab">
			{deleteError && <div role="alert">대화 기록을 삭제하지 못했습니다. 다시 시도해 주세요.</div>}
			<div className="history-list">
				{sessions.map((s) => {
					return (
						<div
							key={s.key}
							className={`history-item${s.key === currentSessionId ? " current" : ""}`}
						>
							<button
								type="button"
								className="history-item-main"
								data-usage-event="history-tab.handle-load-session-2.click"
								onClick={() => handleLoadSession(s.key)}
							>
								<span className="history-item-title">
									{s.label || t("history.untitled")}
									{s.key === currentSessionId && (
										<span className="history-current-badge">
											{t("history.current")}
										</span>
									)}
								</span>
								<span className="history-item-meta">
									{formatDate(s.updatedAt || s.createdAt)} · {s.messageCount}{" "}
									{t("history.messages")}
								</span>
							</button>
							<button
								type="button"
								className="history-delete-btn"
								data-usage-event="history-tab.handle-delete-session-3.click"
								onClick={() => handleDeleteSession(s.key)}
								title={t("history.delete")}
							>
								×
							</button>
						</div>
					);
				})}
			</div>
		</div>
	);
}
