// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
// Host shell for the single-source `@naia-adk/dashboard/embed` AX dashboard.
// Lazy-loaded (see index.tsx): the embed, its scoped Tailwind CSS and the OPFS
// adapter never reach the entry bundle.
import {
	AxDashboardEmbed,
	type AxDashboardAdapter,
	type EmbedTabId,
} from "@naia-adk/dashboard/embed";
import axEmbedCss from "virtual:ax-embed-css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppCenterProps } from "../../lib/app-registry";
import { useAppStore } from "../../stores/app";
import "./ax-dashboard.css";
import { AxVibeHost } from "./AxVibeHost";
import {
	AX_OPEN_VIBE_EVENT,
	consumePendingAxVibePath,
} from "./ax-vibe-open";
import {
	AX_ALLOWED_PREFIXES,
	createWebPreviewFromDoc,
	ensureAxSeedData,
	subscribeAxWorkspaceChanges,
	validateAxRelativePath,
} from "./ax-store";
import { AX_TOOL_NAMES, executeAxTool } from "./ax-tools";
import { deployStaticPage } from "../workspace/staticPagesApi";
import { AxDocClassroomActions } from "./AxDocExtra";
import {
	createOpfsEmbedAdapter,
	emitAxPromptRequest,
} from "./embed-adapter";

const STYLE_ID = "ax-embed-css";
export const AX_DASHBOARD_TAB_ORDER = ["schedule", "work", "decisions"] as const;
const SCOPE_TO_TAB: Record<string, EmbedTabId | undefined> = {
	decisions: "decisions",
	work: "work",
	schedule: "schedule",
};

function normalizeAxDashboardTabs(root: HTMLElement | null): void {
	if (!root) return;
	const nav = root.querySelector<HTMLElement>('nav[role="tablist"]');
	if (!nav) return;
	const docsTab = nav.querySelector<HTMLElement>('button[data-testid="embed-tab-docs"]');
	if (docsTab) {
		docsTab.remove();
	}
	for (const tabId of AX_DASHBOARD_TAB_ORDER) {
		const btn = nav.querySelector<HTMLElement>(`button[data-testid="embed-tab-${tabId}"]`);
		if (btn) {
			nav.appendChild(btn);
		}
	}
}

/** Mount the compiled `.ax-embed` stylesheet only while the dashboard is mounted. */
function useAxEmbedStyle(): void {
	useEffect(() => {
		let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
		const created = !el;
		if (!el) {
			el = document.createElement("style");
			el.id = STYLE_ID;
			el.textContent = axEmbedCss;
			document.head.appendChild(el);
		}
		return () => {
			if (created) el?.remove();
		};
	}, []);
}

export default function AxDashboardApp({ naia }: AppCenterProps) {
	useAxEmbedStyle();
	const [rev, setRev] = useState(0);
	const [preview, setPreview] = useState<{ open: boolean; path: string | null }>({
		open: false,
		path: null,
	});
	const rootRef = useRef<HTMLDivElement>(null);
	const tabRef = useRef<EmbedTabId>("schedule");
	const activeDocPathRef = useRef<string | null>(null);
	const activeApp = useAppStore((s) => s.activeApp);

	const pushDashboardContext = useCallback(() => {
		const docPath = activeDocPathRef.current;
		const data = docPath
			? { activeTab: "docs", activeDocPath: docPath }
			: { activeTab: tabRef.current };
		naia.pushContext({ type: "ax-dashboard", data });
	}, [naia]);

	// A linked document is a detail view, never a fourth navigation tab.
	// Keep the last visible tab so closing it or refreshing doesn't reopen docs.
	const setActiveDoc = useCallback((path: string | null) => {
		let safePath: string | null = null;
		if (path) {
			try {
				safePath = validateAxRelativePath(path, { allowedPrefixes: AX_ALLOWED_PREFIXES });
			} catch {
				// Discard invalid paths, including any previously selected document.
			}
		}
		activeDocPathRef.current = safePath;
		pushDashboardContext();
	}, [pushDashboardContext]);

	useLayoutEffect(() => {
		normalizeAxDashboardTabs(rootRef.current);
	}, [rev]);

	// Seed before the initial load. Remounting after a slow seed loses the
	// user's first tab click or linked document, and also cancels edits.
	const seed = useRef<Promise<void> | null>(null);
	const ensureReady = useCallback(() => {
		seed.current ??= ensureAxSeedData().catch((error) => {
			seed.current = null;
			throw error;
		});
		return seed.current;
	}, []);

	useEffect(() => {
		const pending = consumePendingAxVibePath();
		if (pending) {
			setPreview({ open: true, path: pending });
		}
		if (typeof window === "undefined") return;
		const onOpenVibe = (event: Event) => {
			const detail = (event as CustomEvent<{ path?: string }>).detail;
			const nextPath = detail?.path?.trim();
			if (nextPath) {
				consumePendingAxVibePath();
				setPreview({ open: true, path: nextPath });
			}
		};
		window.addEventListener(AX_OPEN_VIBE_EVENT, onOpenVibe);
		return () => {
			window.removeEventListener(AX_OPEN_VIBE_EVENT, onOpenVibe);
		};
	}, []);

	// Naia tool handlers (skill_ax_*) stay live while the dashboard is mounted.
	useEffect(() => {
		const unsubs = AX_TOOL_NAMES.map((toolName) =>
			naia.onToolCall(toolName, async (args) => {
				const result = await executeAxTool(toolName, args, {
					deployStaticPageImpl: deployStaticPage,
				});
				if (result.isError) throw new Error(result.output);
				return result.output;
			}),
		);
		return () => {
			for (const unsub of unsubs) unsub();
		};
	}, [naia]);

	// Live sync: Track 2 chat approval codes / tool writes -> refresh the active tab.
	useEffect(
		() =>
			subscribeAxWorkspaceChanges((event) => {
				const tab = SCOPE_TO_TAB[event.scope];
				if (tab && tab === tabRef.current && !activeDocPathRef.current) setRev((r) => r + 1);
			}),
		[],
	);

	useEffect(() => {
		pushDashboardContext();
	}, [pushDashboardContext]);

	useEffect(() => {
		if (activeApp === "ax-dashboard") {
			pushDashboardContext();
		}
	}, [activeApp, pushDashboardContext]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: rev forces a fresh controller
	const adapter = useMemo<AxDashboardAdapter>(() => {
		const openPanel = (path: string) => setPreview({ open: true, path });
		const base = createOpfsEmbedAdapter({
			naia,
			openPreviewPanel: openPanel,
			openPreviewUrl: (url) => {
				window.open(url, "_blank", "noopener");
			},
			renderDocExtra: (docPath) => (
				<AxDocClassroomActions
					docPath={docPath}
					onActiveDoc={setActiveDoc}
					onPrompt={emitAxPromptRequest}
					onPreview={(p) => {
						if (/\.html?$/i.test(p)) openPanel(p);
						else void createWebPreviewFromDoc(p).then((c) => openPanel(c.path));
					}}
				/>
			),
		});
		return {
			...base,
			schedule: {
				...base.schedule,
				async loadSchedule() {
					await ensureReady();
					return base.schedule.loadSchedule();
				},
			},
			docs: {
				...base.docs,
				async listTree() {
					await ensureReady();
					return base.docs.listTree();
				},
			},
			onActiveDocChange({ tab, docPath }) {
				if (tab !== "docs") tabRef.current = tab;
				setActiveDoc(tab === "docs" ? docPath : null);
			},
		};
	}, [ensureReady, naia, setActiveDoc, rev]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: pin initialTab per rev so re-renders never recreate the embed controller
	const initialTab = useMemo<EmbedTabId>(() => tabRef.current, [rev]);

	return (
		<div
			ref={rootRef}
			data-testid="ax-dashboard-root"
			className="ax-embed"
			style={{ position: "relative", height: "100%", overflow: "auto" }}
			onClickCapture={(event) => {
				const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>(
					'button[role="tab"][data-testid^="embed-tab-"]',
				);
				const tabId = btn?.getAttribute("data-testid")?.replace("embed-tab-", "");
				if (tabId === "schedule" || tabId === "work" || tabId === "decisions") {
					// The ADK retains its last document across tab changes. Discard the
					// old controller before a failed link can redisplay that document.
					const leavingDocument = activeDocPathRef.current !== null;
					tabRef.current = tabId;
					setActiveDoc(null);
					if (leavingDocument) setRev((r) => r + 1);
				}
			}}
		>
			<div className="p-3">
				<AxDashboardEmbed key={rev} adapter={adapter} locale="ko" initialTab={initialTab} />
			</div>
			{preview.open && (
				<AxVibeHost
					initialPath={preview.path}
					onClose={() => setPreview({ open: false, path: null })}
				/>
			)}
		</div>
	);
}
