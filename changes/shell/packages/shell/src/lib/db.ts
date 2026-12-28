// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { invoke } from "@tauri-apps/api/core";

// === Agent Memory (via Tauri IPC; Agent SoT = <adkPath>/naia-settings/memory/store.json, per-workspace) ===

/** Agent's semantic Fact — matches agent/src/memory/types.ts Fact interface */
export interface AgentFact {
	id: string;
	content: string;
	entities: string[];
	topics: string[];
	createdAt: number;
	updatedAt: number;
	importance: number;
	recallCount: number;
	lastAccessed: number;
	strength: number;
	sourceEpisodes: string[];
}

export async function getAllAgentFacts(adkPath: string): Promise<AgentFact[]> {
	return invoke("memory_get_all_facts", { adkPath });
}

export async function deleteAgentFact(factId: string, adkPath: string): Promise<boolean> {
	return invoke("memory_delete_fact", { factId, adkPath });
}

// Settings stays mounted between workspaces. A restored copy may have the
// very same fact IDs. Keep the originating workspace with the displayed list.
export function watchAgentFacts(
	current: () => string | null,
	update: (path: string | null, rows: AgentFact[]) => void,
	failed: () => void,
) {
	let generation = 0;
	function refresh() {
		const version = ++generation;
		const path = current();
		update(path, []);
		if (!path) return;
		const valid = () => generation === version && current() === path;
		void getAllAgentFacts(path).then(
			(rows) => { if (valid()) update(path, rows ?? []); },
			() => { if (valid()) failed(); },
		);
	}
	window.addEventListener("naia-adk-path-changed", refresh);
	refresh();
	return () => {
		++generation;
		window.removeEventListener("naia-adk-path-changed", refresh);
	};
}

/**
 * Export an encrypted memory backup via Tauri IPC → Agent → LocalAdapter.export().
 * Returns raw encrypted bytes.
 */
export async function exportMemoryBackup(
	password: string,
): Promise<Uint8Array> {
	const bytes = await invoke<number[]>("memory_export_backup", { password });
	return new Uint8Array(bytes);
}

/**
 * Import an encrypted memory backup via Tauri IPC → Agent → LocalAdapter.import().
 */
export async function importMemoryBackup(
	blob: Uint8Array,
	password: string,
): Promise<void> {
	return invoke("memory_import_backup", { blob: Array.from(blob), password });
}

export async function getMemoryPendingCount(): Promise<number> {
	return invoke("memory_pending_count");
}
