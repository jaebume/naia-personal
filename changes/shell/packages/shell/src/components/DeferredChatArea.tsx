// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import {
	type ComponentType,
	type ReactNode,
	Suspense,
	lazy,
	useEffect,
	useLayoutEffect,
	useMemo,
	useState,
} from "react";
import { t } from "../lib/i18n";
import { Logger } from "../lib/logger";
import {
	SLIDE_PRESENTER_SPEAK_EVENT,
	activateSlidePresenterSpeechConsumer,
	consumeBufferedSlidePresenterSpeech,
	deactivateSlidePresenterSpeechConsumer,
	ensureSlidePresenterSpeechBuffer,
	failBufferedSlidePresenterSpeech,
	prepareSlidePresenterSpeechConsumer,
} from "../lib/slide-presenter-events";
import type { ChatVariant } from "./ChatArea";
import { ErrorBoundary } from "./ErrorBoundary";

type ChatProps = {
	variant?: ChatVariant;
	headerControls?: ReactNode;
	panelVisible?: boolean;
	onRetain?: (keep: boolean) => void;
};
type ChatComponent = ComponentType<ChatProps>;
type ChatLoader = () => Promise<{ default: ChatComponent }>;

const defaultLoader: ChatLoader = () =>
	import("./ChatArea").then((module) => ({ default: module.ChatArea }));

function LoadedChatArea({
	Chat,
	...chatProps
}: ChatProps & {
	Chat: ChatComponent;
}) {
	useEffect(() => {
		const buffered = activateSlidePresenterSpeechConsumer();
		const timer = buffered
			? window.setTimeout(() => {
					const request = consumeBufferedSlidePresenterSpeech(
						buffered.requestId,
					);
					if (request) {
						window.dispatchEvent(
							new CustomEvent(SLIDE_PRESENTER_SPEAK_EVENT, {
								detail: request,
							}),
						);
					}
				}, 0)
			: undefined;
		return () => {
			if (timer != null) window.clearTimeout(timer);
			deactivateSlidePresenterSpeechConsumer();
		};
	}, []);
	return <Chat {...chatProps} />;
}

export function DeferredChatArea({
	variant,
	headerControls,
	panelVisible,
	onRetain,
	load = defaultLoader,
	reload = () => window.location.reload(),
	reloadOnFailure = load === defaultLoader,
}: ChatProps & {
	load?: ChatLoader;
	reload?: () => void;
	reloadOnFailure?: boolean;
}) {
	useLayoutEffect(() => {
		prepareSlidePresenterSpeechConsumer();
		return ensureSlidePresenterSpeechBuffer();
	}, []);
	const [attempt, setAttempt] = useState(0);
	const retry = () => {
		Logger.debug("DeferredChatArea", "retry requested", {
			attempt,
			reloadOnFailure,
		});
		if (reloadOnFailure) {
			Logger.debug("DeferredChatArea", "reloading shell after chunk failure");
			return reload();
		}
		prepareSlidePresenterSpeechConsumer();
		Logger.debug("DeferredChatArea", "remounting injected chat loader", {
			nextAttempt: attempt + 1,
		});
		setAttempt((value) => value + 1);
	};
	const Chat = useMemo(
		() =>
			lazy(() => {
				void attempt;
				return load().catch((error) => {
					failBufferedSlidePresenterSpeech("chat_unavailable");
					throw error;
				});
			}),
		[attempt, load],
	);

	return (
		<ErrorBoundary
			scope="ChatArea"
			resetKey={attempt}
			fallback={
				<div role="alert">
					<p>{t("chat.error")}</p>
					<button
						type="button"
						data-usage-event="deferred-chat-area.button-1.click"
						onClick={retry}
					>
						{t("common.retry")}
					</button>
				</div>
			}
		>
			<Suspense
				fallback={<output aria-live="polite">{t("progress.loading")}</output>}
			>
				<LoadedChatArea
					Chat={Chat}
					variant={variant}
					headerControls={headerControls}
					panelVisible={panelVisible}
					onRetain={onRetain}
				/>
			</Suspense>
		</ErrorBoundary>
	);
}
