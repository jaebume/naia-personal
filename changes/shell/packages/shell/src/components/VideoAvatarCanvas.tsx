// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at ebbcc67bebbec949851de6be52f9e31377b19d04 · Apache-2.0
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { getAdkPath, toLocalBlobUrl } from "../lib/adk-store";
import {
	clearCameraActions,
	registerCameraActions,
} from "../lib/avatar/camera-actions";
import { PrebakedAvatarRenderer } from "../lib/avatar/prebaked-renderer";
import { getLocale, t } from "../lib/i18n";
import {
	type NvaManifest,
	isPrebakedNvaManifest,
	parseNvaManifest,
	resolveNvaAssetPath,
} from "../lib/nva";
import {
	UI_PREFERENCE_KEYS,
	patchUiPreferences,
	useUiPreference,
} from "../lib/ui-preferences";
import { readPortraitLevel } from "../lib/voice/audio-queue";
import { useAvatarStore } from "../stores/avatar";
import { useCascadeAvatarStore } from "../stores/cascade-avatar";

interface VideoAvatarCanvasProps {
	nvaModel?: string;
	roomMood?: "neutral" | "think" | "happy" | "sad";
	roomTalking?: boolean;
	roomEditing?: boolean;
	onRoomIssue?: (model: string, failed: boolean) => void;
}
type Mode = "loading" | "prebaked" | "error";
interface NvaPan {
	x: number;
	y: number;
}
const DEFAULT_NVA_PAN: NvaPan = { x: 0, y: 0 };
function videoTransform(pan: NvaPan): string {
	return `translate(calc(var(--naia-width, 320px) / 2 - 50vw + ${pan.x}px), ${pan.y}px)`;
}
const VIDEO_STYLE = {
	maxWidth: "min(100%, 56vh)",
	maxHeight: "92%",
	objectFit: "contain" as const,
};

/** GPU 없는 pre-baked NVA player. retired server-side avatar/cascade를 시작하지 않는다. */
export function VideoAvatarCanvas({
	nvaModel,
	roomMood,
	roomTalking,
	roomEditing,
	onRoomIssue,
}: VideoAvatarCanvasProps) {
	const room = roomMood !== undefined;
	const mood = useRef(roomMood);
	mood.current = roomMood;
	const setLoaded = useAvatarStore((state) => state.setLoaded);
	const [mode, setMode] = useState<Mode>("loading");
	const [slow, setSlow] = useState(false);
	const [error, setError] = useState("");
	const [manifest, setManifest] = useState<NvaManifest | null>(null);
	const [bundleDir, setBundleDir] = useState("");
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
	const persistedPan = useUiPreference<NvaPan>(
		UI_PREFERENCE_KEYS.nvaPan,
		DEFAULT_NVA_PAN,
	);
	const [pan, setPan] = useState<NvaPan>(persistedPan);
	useEffect(() => setPan(persistedPan), [persistedPan]);
	const panRef = useRef(pan);
	const currentRenderer = useRef<PrebakedAvatarRenderer | null>(null);
	panRef.current = pan;

	useEffect(() => {
		if (room && nvaModel) onRoomIssue?.(nvaModel, mode === "error");
	}, [room, nvaModel, mode, onRoomIssue]);

	useEffect(() => {
		if (!room || mode !== "loading" || !nvaModel) return;
		// Short loads need no notice. A hidden window may not get a frame
		// until it is visible again, so do not time it out in the background.
		let delay: number;
		let deadline: number;
		function clear() {
			window.clearTimeout(delay);
			window.clearTimeout(deadline);
		}
		function waitForPaint() {
			clear();
			setSlow(false);
			if (document.hidden) return;
			delay = window.setTimeout(() => setSlow(true), 400);
			deadline = window.setTimeout(() => {
				setMode((prev) => (prev === "loading" ? "error" : prev));
			}, 12000);
		}
		waitForPaint();
		document.addEventListener("visibilitychange", waitForPaint);
		return () => {
			clear();
			document.removeEventListener("visibilitychange", waitForPaint);
		};
	}, [room, mode, nvaModel]);

	useEffect(() => {
		if (room) return;
		registerCameraActions({
			rotate: (dx) => currentRenderer.current?.turn(dx),
			pan: (dx, dy) =>
				setPan((current) => ({ x: current.x + dx, y: current.y + dy })),
			reset: () => {
				currentRenderer.current?.turn(0, true);
				setPan({ x: 0, y: 0 });
				void patchUiPreferences({ [UI_PREFERENCE_KEYS.nvaPan]: undefined });
			},
			save: () =>
				void patchUiPreferences({
					[UI_PREFERENCE_KEYS.nvaPan]: panRef.current,
				}),
		});
		return () => clearCameraActions();
	}, [room]);

	useEffect(() => {
		let disposed = false;
		setMode("loading");
		setError("");
		setManifest(null);
		if (!room) {
			setLoaded(false);
			useCascadeAvatarStore.getState().setNvaLoadError(null);
		}
		const adkPath = getAdkPath();
		if (!adkPath || !nvaModel) {
			setError("missing-nva-model");
			setMode("error");
			if (!room)
				useCascadeAvatarStore.getState().setNvaLoadError("missing-nva-model");
			return;
		}
		const bundleName =
			nvaModel.split(/[/\\]/).filter(Boolean).pop() ?? nvaModel;
		const sep = adkPath.includes("\\") ? "\\" : "/";
		const directory = `${adkPath}${sep}naia-settings${sep}nva-files${sep}${bundleName}`;
		void invoke<string>("read_local_binary", {
			path: `${directory}${sep}manifest.json`,
			allowedBase: adkPath,
		})
			.then((base64) => {
				const raw = atob(base64);
				const parsed = parseNvaManifest(
					new TextDecoder().decode(
						Uint8Array.from(raw, (char) => char.charCodeAt(0)),
					),
				);
				if (!isPrebakedNvaManifest(parsed))
					throw new Error("NVA requires vrm_slots prebaked WebM assets");
				if (!disposed) {
					setBundleDir(directory);
					setManifest(parsed);
				}
			})
			.catch((cause) => {
				if (!disposed) {
					setError(room ? "avatar-unavailable" : String(cause));
					setMode("error");
					if (!room)
						useCascadeAvatarStore.getState().setNvaLoadError(String(cause));
				}
			});
		return () => {
			disposed = true;
		};
	}, [nvaModel, setLoaded, room]);

	useEffect(() => {
		if (!video || !canvas || !manifest || !bundleDir) return;
		const ratio = room ? Math.min(1, 680 / manifest.canvas.height) : 1;
		canvas.width = Math.round(manifest.canvas.width * ratio);
		canvas.height = Math.round(manifest.canvas.height * ratio);
		const urls = new Map<string, string>();
		let released = false;
		const renderer = new PrebakedAvatarRenderer({
			manifest,
			locale: getLocale(),
			resolveAssetUrl: async (relativePath) => {
				const cached = urls.get(relativePath);
				if (cached) return cached;
				const url = await toLocalBlobUrl(
					resolveNvaAssetPath(bundleDir, relativePath),
				);
				const existing = urls.get(relativePath);
				if (released || existing !== undefined) {
					if (url.startsWith("blob:")) URL.revokeObjectURL(url);
					if (released || existing === undefined)
						throw new Error("Avatar unloaded");
					return existing;
				}
				urls.set(relativePath, url);
				return url;
			},
			onSpeaking: (speaking) => {
				if (!room) useAvatarStore.getState().setSpeaking(speaking);
			},
			emotion: () => mood.current ?? useAvatarStore.getState().currentEmotion,
			voiceLevel: room ? () => null : readPortraitLevel,
			onRoomFrame: room
				? (ready) => {
						if (!released) setMode(ready ? "prebaked" : "error");
					}
				: undefined,
			room,
		});
		currentRenderer.current = renderer;
		renderer.start(video, canvas);
		if (!room) {
			useCascadeAvatarStore.getState().setRenderer(renderer);
			useCascadeAvatarStore.getState().setNvaLoadError(null);
			setMode("prebaked");
			setLoaded(true);
		}
		return () => {
			released = true;
			currentRenderer.current = null;
			renderer.stop();
			if (useCascadeAvatarStore.getState().renderer === renderer)
				useCascadeAvatarStore.getState().setRenderer(null);
			for (const url of urls.values())
				if (url.startsWith("blob:")) URL.revokeObjectURL(url);
		};
	}, [video, canvas, manifest, bundleDir, setLoaded, room]);

	useEffect(() => {
		if (room && mode === "prebaked")
			currentRenderer.current?.setRoomEditing(!!roomEditing);
	}, [room, mode, roomEditing]);

	useEffect(() => {
		if (room && mode === "prebaked")
			currentRenderer.current?.setSpeakingVisual(!!roomTalking);
	}, [room, mode, roomTalking]);

	return (
		<div
			data-video-avatar
			data-nva-model={nvaModel ?? ""}
			data-video-avatar-mode={mode}
			data-video-avatar-loaded={mode === "prebaked" ? "true" : "false"}
			data-video-avatar-error={error}
			style={{
				position: "relative",
				width: "100%",
				height: "100%",
				overflow: "hidden",
				display: "grid",
				placeItems: "center",
			}}
		>
			{/* Hidden decode buffer — never shown directly (mp4 talking clips have no
			    alpha, so the visible surface is always the composited canvas below). */}
			{/* biome-ignore lint/a11y/useMediaCaption: speech text is already rendered in the chat transcript. */}
			<video
				ref={setVideo}
				playsInline
				style={{
					position: "absolute",
					width: 1,
					height: 1,
					opacity: 0,
					pointerEvents: "none",
				}}
			/>
			<canvas
				ref={setCanvas}
				data-video-avatar-prebaked
				style={
					room
						? {
								width: "100%",
								height: "100%",
								objectFit: "contain",
								objectPosition: "center bottom",
							}
						: { ...VIDEO_STYLE, transform: videoTransform(pan) }
				}
			/>
			{room && (mode === "error" || (mode === "loading" && slow)) && (
				<output data-video-avatar-status={mode} aria-live="polite">
					{mode === "loading" ? "준비 중" : "표시 실패"}
				</output>
			)}
			{!room && mode !== "prebaked" && (
				<output data-video-avatar-status={mode} aria-live="polite">
					{mode === "loading"
						? t("avatar.videoLoading")
						: t("avatar.videoFailed")}
				</output>
			)}
		</div>
	);
}
