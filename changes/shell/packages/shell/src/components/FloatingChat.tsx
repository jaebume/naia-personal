import {
	type ReactNode,
	type PointerEvent,
	useRef,
	useState,
	useLayoutEffect,
} from "react";
import {
	adjustChat,
	fitChat,
	parseChat,
	type Rect,
	type Edge,
} from "./floating-geometry";

const key = "naia.shell.floatingChat.v1";
function readRect() {
	try {
		return parseChat(localStorage.getItem(key));
	} catch {
		return null;
	}
}
function saveRect(r: Rect | null) {
	try {
		if (r) localStorage.setItem(key, JSON.stringify(r));
		else localStorage.removeItem(key);
	} catch {
		/* A session with no storage can still reposition the chat. */
	}
}

type Gesture = {
	id: number;
	edge: Edge;
	x: number;
	y: number;
	start: Rect;
	last: Rect;
};
interface Props {
	enabled: boolean;
	expanded: boolean;
	toggle: () => void;
	column: number;
	children: ReactNode;
}

// Keep one stable parent across modes. Moving or folding must not recreate
// the composer, its conversation, or its active audio and streaming session.
export function FloatingChat({
	enabled,
	expanded,
	toggle,
	column,
	children,
}: Props) {
	const [preferred, setPreferred] = useState(readRect);
	const [[width, height], setScreen] = useState(() => [
		innerWidth,
		innerHeight,
	]);
	const gesture = useRef<Gesture | null>(null);
	const [live, setLive] = useState<Rect | null>(null);
	function cancel() {
		gesture.current = null;
		setLive(null);
	}
	useLayoutEffect(() => {
		function refresh() {
			gesture.current = null;
			setLive(null);
			setScreen([innerWidth, innerHeight]);
		}
		refresh();
		window.addEventListener("resize", refresh);
		window.addEventListener("blur", refresh);
		return () => {
			window.removeEventListener("resize", refresh);
			window.removeEventListener("blur", refresh);
		};
	}, [enabled, expanded]);
	const w = Math.max(340, Math.min(560, column - 16));
	const h = Math.min(460, Math.round(height * 0.5));
	const r = fitChat(
		live ?? preferred ?? { x: 10, y: height - h - 12, w, h },
		width,
		height,
	);
	function commit(next: Rect | null) {
		cancel();
		setPreferred(next);
		saveRect(next);
	}
	function pointer(edge: Edge) {
		return {
			onPointerDown(e: PointerEvent<HTMLElement>) {
				if (!e.isPrimary || e.button !== 0 || gesture.current) return;
				e.currentTarget.setPointerCapture(e.pointerId);
				gesture.current = {
					id: e.pointerId,
					edge,
					x: e.clientX,
					y: e.clientY,
					start: r,
					last: r,
				};
			},
			onPointerMove(e: PointerEvent<HTMLElement>) {
				const g = gesture.current;
				if (!g || e.pointerId !== g.id) return;
				g.last = adjustChat(
					g.start,
					g.edge,
					e.clientX - g.x,
					e.clientY - g.y,
					width,
					height,
				);
				setLive(g.last);
			},
			onPointerUp(e: PointerEvent<HTMLElement>) {
				const g = gesture.current;
				if (!g || e.pointerId !== g.id) return;
				commit(
					adjustChat(
						g.start,
						g.edge,
						e.clientX - g.x,
						e.clientY - g.y,
						width,
						height,
					),
				);
			},
			onLostPointerCapture(e: PointerEvent<HTMLElement>) {
				if (gesture.current?.id === e.pointerId) cancel();
			},
			onPointerCancel(e: PointerEvent<HTMLElement>) {
				if (gesture.current?.id === e.pointerId) cancel();
			},
		};
	}
	return (
		<div
			className={"naia-chat-area" + (enabled ? " floating-chat" : "")}
			data-folded={enabled && !expanded ? "true" : undefined}
			style={
				enabled
					? {
							left: r.x,
							top: r.y,
							width: expanded ? r.w : Math.min(r.w, 232),
							height: expanded ? r.h : 38,
						}
					: undefined
			}
		>
			{enabled && (
				<div className="float-head">
					<button
						type="button"
						className="float-drag"
						aria-label="대화창 이동"
						title="끌어서 이동 · 방향키로 이동 · Shift + 방향키로 크기 조절"
						{...pointer("move")}
						onDoubleClick={toggle}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								cancel();
								return;
							}
							const dx =
								e.key === "ArrowLeft" ? -12 : e.key === "ArrowRight" ? 12 : 0;
							const dy =
								e.key === "ArrowUp" ? -12 : e.key === "ArrowDown" ? 12 : 0;
							if (!dx && !dy) return;
							e.preventDefault();
							commit(
								adjustChat(
									r,
									e.shiftKey && expanded ? "se" : "move",
									dx,
									dy,
									width,
									height,
								),
							);
						}}
					>
						<svg
							width="12"
							height="16"
							viewBox="0 0 12 16"
							fill="currentColor"
							aria-hidden="true"
						>
							{[3, 8, 13].map((y) => (
								<g key={y}>
									<circle cx="3" cy={y} r="1.35" />
									<circle cx="9" cy={y} r="1.35" />
								</g>
							))}
						</svg>
						<span>대화</span>
					</button>
					<button
						type="button"
						className="float-control"
						title="기본 위치와 크기로 복원"
						aria-label="기본 위치와 크기로 복원"
						data-usage-event="floating-chat.float-control-ui1.click"
						onClick={() => commit(null)}
					>
						<svg
							viewBox="0 0 18 18"
							width="16"
							height="16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.6"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							<path d="M3 3v5h5M3 8a6.3 6.3 0 1 1 1 5" />
						</svg>
					</button>
					<button
						type="button"
						className="float-control"
						aria-expanded={expanded}
						title={expanded ? "대화창 접기" : "대화창 펼치기"}
						aria-label={expanded ? "대화창 접기" : "대화창 펼치기"}
						data-usage-event="floating-chat.float-control-ui2.click"
						onClick={toggle}
					>
						<svg
							viewBox="0 0 18 18"
							width="16"
							height="16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.7"
							strokeLinecap="round"
							aria-hidden="true"
						>
							{expanded ? (
								<path d="M3 10h12" />
							) : (
								<rect x="3" y="3" width="12" height="12" rx="2" />
							)}
						</svg>
					</button>
				</div>
			)}
			{children}
			{enabled &&
				expanded &&
				(["nw", "ne", "sw", "se"] as const).map((edge) => (
					<div
						key={edge}
						className={"float-grip float-" + edge}
						title="드래그하여 크기 조절"
						aria-hidden="true"
						{...pointer(edge)}
					/>
				))}
		</div>
	);
}
