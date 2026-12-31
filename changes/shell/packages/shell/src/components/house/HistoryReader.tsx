import {
	type ReactNode,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { type Job, workStatus } from "./house-jobs";

// Each workspace owns a short-lived set of reading positions. No answers or
// task descriptions are copied into the position map or persisted to disk.
export type ReadingMark = {
	id: string;
	reply: boolean;
	offset: number;
	width: number;
	height: number;
	line?: { index: number; offset: number };
	head: string;
	state: Job["state"];
};

const rows = (el: HTMLElement) =>
	Array.from(el.querySelectorAll<HTMLElement>("article[data-entry]"));

function characterTop(answer: HTMLElement, index: number) {
	const node = answer.firstChild;
	if (!(node instanceof Text) || index < 0 || index >= node.length) return;
	const range = document.createRange();
	range.setStart(node, index);
	range.setEnd(node, index + 1);
	const rect = range.getBoundingClientRect?.();
	if (rect?.height) return rect.top;
}

// Sample one glyph near the start of the first visible line. This avoids
// scanning a long reply or changing the reader's selection.
function visibleLine(answer: HTMLElement, rect: DOMRect, top: number) {
	const x = rect.left + 15;
	const y = top + 11;
	if (rect.bottom <= y || rect.right <= x) return;
	const caret =
		document.caretPositionFromPoint?.(x, y) ??
		document.caretRangeFromPoint?.(x, y);
	if (!caret) return;
	const node = "offsetNode" in caret ? caret.offsetNode : caret.startContainer;
	if (!(node instanceof Text) || node !== answer.firstChild) return;
	const index = Math.min(
		node.length - 1,
		"offset" in caret ? caret.offset : caret.startOffset,
	);
	const position = characterTop(answer, index);
	if (position !== undefined && Math.abs(position - y) < 32)
		return { index, offset: position - top };
}

export function HistoryReader({
	owner,
	label,
	items,
	memory,
	action,
	children,
}: {
	owner: string;
	label: string;
	items: Job[];
	memory: Map<string, ReadingMark>;
	action: ReactNode;
	children: ReactNode;
}) {
	const view = useRef<HTMLElement>(null);
	const restoredTop = useRef<number | null>(null);
	const measuredWidth = useRef(0);
	const lastFocus = useRef<HTMLElement | null>(null);
	const head = items[0];
	const [reading, setReading] = useState(() => memory.get(owner)?.id);
	const mark = reading ? memory.get(owner) : undefined;
	const update = head?.approval
		? "승인 보기"
		: !mark || !head
			? ""
			: head.id !== mark.head
				? "새 작업"
				: head.state !== mark.state
					? workStatus(head)
					: "";
	const clear = useCallback(() => {
		restoredTop.current = null;
		memory.delete(owner);
		setReading(undefined);
	}, [memory, owner]);
	const currentHead = useRef(head);
	useLayoutEffect(() => {
		currentHead.current = head;
	}, [head]);
	const remember = useCallback(
		(leaving = false) => {
			const box = view.current;
			const first = currentHead.current;
			if (!box) return;
			// Chrome may clamp scrollTop before ResizeObserver runs. Neither that
			// scroll nor our own correction represents a new reading position.
			const before = memory.get(owner);
			if (
				before &&
				typeof ResizeObserver !== "undefined" &&
				measuredWidth.current !== box.clientWidth
			)
				return;
			if (before && restoredTop.current === box.scrollTop) return;
			restoredTop.current = null;
			measuredWidth.current = box.clientWidth;
			if (!first || box.scrollTop <= 1) {
				if (leaving) memory.delete(owner);
				else clear();
				return;
			}
			const top = box.getBoundingClientRect().top;
			const row = rows(box).find(
				(el) => el.getBoundingClientRect().bottom > top + 1,
			);
			if (!row?.dataset.entry) return;
			const text = row.querySelector<HTMLElement>(".house-answer");
			const answer = text?.getBoundingClientRect();
			const reply = !!answer && answer.top <= top && answer.bottom > top;
			const rect = reply && answer ? answer : row.getBoundingClientRect();
			memory.set(owner, {
				id: row.dataset.entry,
				reply,
				offset: rect.top - top,
				width: rect.width,
				height: rect.height,
				line: reply && text ? visibleLine(text, rect, top) : undefined,
				head: before?.head ?? first.id,
				state: before?.state ?? first.state,
			});
			if (!leaving) setReading(row.dataset.entry);
		},
		[clear, memory, owner],
	);
	// A tab switch can unmount this view before Chrome dispatches scroll.
	// Take a final measurement while the old DOM is still attached.
	useLayoutEffect(() => () => remember(true), [remember]);
	// An answer may grow above the reader. Anchor to a specific article or
	// answer, not the panel's scrollTop. Keep pixel offsets during streaming.
	const restore = useCallback(() => {
		const box = view.current;
		const saved = memory.get(owner);
		if (!box || !saved) return;
		measuredWidth.current = box.clientWidth;
		const article = rows(box).find((el) => el.dataset.entry === saved.id);
		if (!article) {
			box.scrollTop = 0;
			clear();
			return;
		}
		const reply =
			saved.reply && article.querySelector<HTMLElement>(".house-answer");
		const rect = (reply || article).getBoundingClientRect();
		const top = box.getBoundingClientRect().top;
		let delta = rect.top - top - saved.offset;
		if (reply && saved.height && Math.abs(rect.width - saved.width) > 1) {
			const line = saved.line;
			const y = line && characterTop(reply, line.index);
			delta =
				line && y !== undefined
					? y - top - line.offset
					: rect.top - top - (saved.offset * rect.height) / saved.height;
		}
		if (Math.abs(delta) > 0.5) {
			box.scrollTop += delta;
			restoredTop.current = box.scrollTop;
		}
		if (box.scrollTop <= 1) clear();
	}, [memory, owner, clear]);
	useLayoutEffect(() => {
		if (items.length) restore();
		else clear();
		// The approval, cancel or retry control can disappear with a packet.
		// Keep Escape and Tab working without focusing another action.
		const old = lastFocus.current;
		if (
			old &&
			(!old.isConnected || old.matches(":disabled")) &&
			document.activeElement === document.body
		)
			view.current?.focus({ preventScroll: true });
	}, [restore, items, clear]);
	useLayoutEffect(() => {
		const box = view.current;
		if (!box || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(restore);
		observer.observe(box);
		return () => observer.disconnect();
	}, [restore]);

	function jump(to: string) {
		const box = view.current;
		if (!box) return;
		const row = rows(box).find((el) => el.dataset.entry === to);
		if (!row || to === head?.id) box.scrollTop = 0;
		else
			box.scrollTop +=
				row.getBoundingClientRect().top - box.getBoundingClientRect().top;
		remember();
		box.focus({ preventScroll: true });
	}
	function latest() {
		if (!head) return;
		const request =
			head.approval &&
			view.current?.querySelector<HTMLElement>(".house-approval");
		if (!request) return jump(head.id);
		// Navigation must not put keyboard focus on either decision button.
		request.scrollIntoView({ block: "start" });
		request.focus({ preventScroll: true });
	}

	return (
		<>
			<div className="house-history-tools">
				{head && (
					<>
						<select
							aria-label="작업 바로가기"
							value={reading ?? head.id}
							data-usage-event="history-reader.select-ui1.select"
							onChange={(e) => jump(e.currentTarget.value)}
						>
							{items.map((j, i) => (
								<option key={j.id} value={j.id}>
									{i + 1}.{" "}
									{j.truncated === "unknown"
										? "[한도] "
										: j.truncated
											? "[일부] "
											: ""}
									{j.task.slice(0, 48).replace(/\s+/g, " ")}
								</option>
							))}
						</select>
						<button
							type="button"
							className="house-jump"
							data-updated={update || undefined}
							aria-label={head.approval ? "승인 요청 보기" : "최신 작업으로"}
							disabled={!reading && !head.approval}
							data-usage-event="history-reader.house-jump-ui1.click"
							onClick={latest}
						>
							<span aria-live="polite">
								{head.approval ? update : `↑ ${update || "최신"}`}
							</span>
						</button>
					</>
				)}
				{action}
			</div>
			<section
				className="house-scroll"
				aria-label={`${label} 작업 기록`}
				ref={view}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: The nested scroll pane needs keyboard focus for Page Down and recovery after its last action disappears.
				tabIndex={0}
				onFocusCapture={(e) => {
					lastFocus.current = e.target;
				}}
				onBlurCapture={(e) => {
					if (e.relatedTarget) lastFocus.current = null;
				}}
				onScroll={() => remember()}
			>
				{children}
			</section>
		</>
	);
}
