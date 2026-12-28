import { invoke } from "@tauri-apps/api/core";
import { getAdkPath } from "../../lib/adk-store";

// Only public catalog identifiers belong on the phone, never a local path,
// task text, messages, drafts or unrelated WebView preferences.
export function sharedMembers(active: string, stored: unknown) {
	const lead = active.split(/[/\\]/).filter(Boolean).at(-1);
	const guests = Array.isArray(stored) ? stored.slice(0, 4) : [];
	return [...new Set([lead, ...guests])]
		.filter(
			(v): v is string =>
				typeof v === "string" && /^[A-Za-z0-9_-]{1,48}$/.test(v),
		)
		.slice(0, 4);
}

export function shareHouse(active: string) {
	let disposed = false;
	let running = false;
	let queued = false;
	let last = "";
	let retries = 0;
	let timer: number | undefined;
	function schedule() {
		if (disposed) return;
		window.clearTimeout(timer);
		timer = window.setTimeout(publish, 380);
	}
	async function publish() {
		if (disposed) return;
		if (running) {
			queued = true;
			return;
		}
		running = true;
		try {
			const adk = getAdkPath();
			if (!adk) throw Error("No workspace");
			const { savedHouseLayout } = await import("./HouseInterior");
			if (disposed || adk !== getAdkPath()) return;
			const room = savedHouseLayout();
			if (!room) throw Error("House unavailable");
			let roster: unknown;
			try {
				roster = JSON.parse(
					localStorage.getItem(`naia.house.guests.v1/${adk}`) || "[]",
				);
			} catch {
				roster = [];
			}
			const snapshot = {
				v: 1,
				limit: 4,
				members: sharedMembers(active, roster),
				room,
			};
			const key = JSON.stringify(snapshot);
			if (key !== last) {
				await invoke("publish_house", { snapshot, adk });
				last = key;
			}
			retries = 0;
		} catch {
			if (!disposed && ++retries <= 3)
				timer = window.setTimeout(publish, 1500 * retries);
		} finally {
			running = false;
			if (queued) {
				queued = false;
				schedule();
			}
		}
	}
	window.addEventListener("naia-house-saved", schedule);
	window.addEventListener("focus", schedule);
	schedule();
	return () => {
		disposed = true;
		window.clearTimeout(timer);
		window.removeEventListener("naia-house-saved", schedule);
		window.removeEventListener("focus", schedule);
	};
}
