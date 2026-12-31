// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
/**
 * Decides which files under `packages/shell/public/` are copied into desktop
 * builds. Web-only backgrounds and kiosk slide decks are excluded, while
 * `public/nva` preserves `manifest.json`, `.stacked.mp4` fallback clips, and
 * lightweight poster images so macOS `WKWebView` has H.264 transparency
 * fallbacks even when an older ADK workspace only contains `.webm` clips.
 */
export function shouldIncludeDesktopPublicAsset(
	relativePath: string,
	isDirectory = false,
): boolean {
	const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
	if (!normalized) return true;
	const segments = normalized.split("/");
	const top = segments[0];
	if (top === "backgrounds" || top === "kiosk-slides") {
		return false;
	}
	// These numbered Base/Hair comparison exports belong to the development
	// gallery. Preserve the release models, ADK presets and unrelated VRMs.
	if (top === "avatars" && !isDirectory && segments.length === 2) {
		const file = segments[1];
		if (
			/^Naia-Base-Iter0(?:[234]\d|50|25-(?:balanced|contrast|jelly))\.vrm$/.test(file) ||
			/^Naia-Hair-Iter05[1-3]\.vrm$/.test(file)
		) {
			return false;
		}
	}
	if (top === "nva") {
		if (isDirectory) {
			return segments.length <= 3;
		}
		if (/\.json$/i.test(normalized)) {
			return true;
		}
		if (/\.mp4$/i.test(normalized)) {
			return true;
		}
		if (/\/(idle\.webp|neutral-head\.png)$/i.test(normalized)) {
			return true;
		}
		return false;
	}
	return true;
}
