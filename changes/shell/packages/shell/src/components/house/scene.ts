import { useEffect, useState, useSyncExternalStore } from "react";
import { getAdkPath } from "../../lib/adk-store";
import { sharedMembers } from "./house-share";

const sceneKey = "naia.house.background.v1";
const listeners = new Set<() => void>();
function readScene() {
	try {
		return localStorage.getItem(sceneKey) === "house";
	} catch {
		return false;
	}
}
let house = readScene();
export function selectHouseBackground(next: boolean) {
	house = next;
	try {
		if (house) localStorage.setItem(sceneKey, "house");
		else localStorage.removeItem(sceneKey);
	} catch {
		// Use this selection for the current session.
	}
	for (const changed of listeners) changed();
}
function subscribe(changed: () => void) {
	listeners.add(changed);
	return () => { listeners.delete(changed); };
}
export function useHouseBackground() {
	return useSyncExternalStore(subscribe, () => house, () => false);
}

// The stage must render before the agent answers. Capacity checks belong to
// the composer, never to the avatar or the chat visibility switch.
function readCast(model: string) {
	if (!model) return [];
	try {
		const adk = getAdkPath();
		const key = "naia.house.guests.v1/" + adk;
		return sharedMembers(model, adk ? JSON.parse(localStorage.getItem(key) ?? "[]") : []);
	} catch {
		return sharedMembers(model, []);
	}
}
export function useDesktopCast(model: string) {
	const [members, setMembers] = useState(() => readCast(model));
	useEffect(() => {
		const refresh = () => {
			const next = readCast(model);
			setMembers(prev => next.join("/") === prev.join("/") ? prev : next);
		};
		refresh();
		window.addEventListener("naia-house-saved", refresh);
		window.addEventListener("naia-adk-path-changed", refresh);
		return () => {
			window.removeEventListener("naia-house-saved", refresh);
			window.removeEventListener("naia-adk-path-changed", refresh);
		};
	}, [model]);
	return members;
}
