import { useSyncExternalStore } from "react";

export const roomKey = "naia-house-interior-v1";
export type Space = "hanok" | "office";

function subscribe(cb: () => void) {
	window.addEventListener("naia-house-saved", cb);
	return () => window.removeEventListener("naia-house-saved", cb);
}
function current(): Space {
	try {
		return JSON.parse(localStorage.getItem(roomKey) || "null")?.space ===
			"office"
			? "office"
			: "hanok";
	} catch {
		return "hanok";
	}
}
export function useRoomSpace() {
	return useSyncExternalStore(subscribe, current, () => "hanok" as const);
}
