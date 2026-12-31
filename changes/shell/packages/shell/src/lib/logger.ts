// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
/**
 * Minimal structured logger for Phase 1.
 * Replaces forbidden console.log/warn/error.
 * Bridges to Rust stderr via `frontend_log` command for terminal visibility.
 * TODO: Replace with @naia/shared/logger in Phase 2.
 */

import { invoke } from "@tauri-apps/api/core";

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_PRIORITY: Record<LogLevel, number> = {
	debug: 0,
	info: 1,
	warn: 2,
	error: 3,
};

const currentLevel: LogLevel = "debug";
const MAX_RECENT_LOGS = 200;
const recentLogsBuffer: string[] = [];

function recordRecentLog(formatted: string): void {
	recentLogsBuffer.push(formatted);
	if (recentLogsBuffer.length > MAX_RECENT_LOGS) {
		recentLogsBuffer.splice(0, recentLogsBuffer.length - MAX_RECENT_LOGS);
	}
}

function shouldLog(level: LogLevel): boolean {
	// Entry/branch debug logs are DEV-ONLY (logging_principle P1): Vite defines
	// import.meta.env.DEV=true for `pnpm dev`/tauri:dev and false for release
	// builds, so `Logger.debug` traces are stripped from the shipped app.
	if (
		level === "debug" &&
		!(typeof import.meta !== "undefined" && import.meta.env?.DEV)
	)
		return false;
	return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[currentLevel];
}

// Strip sensitive fields before either the console or the native bridge sees them.
const privateField =
	/^(?:prompt|systemPrompt|transcript|sentences|textPreview|text|content|toolArgs|toolResult|args|body|result)$|(?:api[-_]?key|authorization|cookie|token|secret|password)$/i;
const MAX_DATA_VALUES = 512;
const dataLimit = Symbol("log data limit");

function scrub(s: string, limit: number) {
	// Scan past the cutoff so a key prefix near the boundary is still recognized.
	const safe = s
		.slice(0, limit + 32)
		.replace(/\bBearer\s+[\w.+~\/=:-]+/gi, "Bearer [redacted]")
		.replace(
			/([?&#](?:key|[\w-]*(?:api[-_]?key|token|secret|password))=)[^&\s"']+/gi,
			"$1[redacted]",
		)
		.replace(/\bsk-[a-zA-Z0-9_-]{12,}/g, "[redacted]");
	return safe.length > limit ? `${safe.slice(0, limit)}[truncated]` : safe;
}
function formatMessage(
	level: LogLevel,
	component: string,
	message: string,
	data?: Record<string, unknown>,
): string {
	const timestamp = new Date().toISOString();
	const base = `[${timestamp}] [${level.toUpperCase()}] [${scrub(component, 256)}] ${scrub(message, 4096)}`;
	if (data) {
		let remaining = MAX_DATA_VALUES;
		try {
			const safe = JSON.stringify(data, (key, value) => {
				// Stop traversal before JSON.stringify builds an oversized string.
				if (--remaining < 0) throw dataLimit;
				if (privateField.test(key)) return "[redacted]";
				if (typeof value === "string") return scrub(value, 1536);
				return value;
			});
			return `${base} ${safe.slice(0, 4096)}`;
		} catch (error) {
			if (error === dataLimit) return `${base} [truncated]`;
			return `${base} [unserializable]`;
		}
	}
	return base;
}

/** Send log to Rust stderr (fire-and-forget, never blocks) */
function bridgeToRust(level: LogLevel, formatted: string): void {
	invoke("frontend_log", { level, message: formatted }).catch(() => {});
}

// biome-ignore lint/complexity/noStaticOnlyClass: Logger is intentionally a static utility
export class Logger {
	static getRecentLogs(limit = MAX_RECENT_LOGS): string[] {
		if (limit <= 0) return [];
		return recentLogsBuffer.slice(-limit);
	}

	static clearRecentLogs(): void {
		recentLogsBuffer.length = 0;
	}

	static debug(
		component: string,
		message: string,
		data?: Record<string, unknown>,
	) {
		if (!shouldLog("debug")) return;
		const msg = formatMessage("debug", component, message, data);
		recordRecentLog(msg);
		globalThis.console.debug(msg);
		bridgeToRust("debug", msg);
	}

	static info(
		component: string,
		message: string,
		data?: Record<string, unknown>,
	) {
		if (!shouldLog("info")) return;
		const msg = formatMessage("info", component, message, data);
		recordRecentLog(msg);
		globalThis.console.info(msg);
		bridgeToRust("info", msg);
	}

	static warn(
		component: string,
		message: string,
		data?: Record<string, unknown>,
	) {
		if (!shouldLog("warn")) return;
		const msg = formatMessage("warn", component, message, data);
		recordRecentLog(msg);
		globalThis.console.warn(msg);
		bridgeToRust("warn", msg);
	}

	static error(
		component: string,
		message: string,
		data?: Record<string, unknown>,
	) {
		if (!shouldLog("error")) return;
		const msg = formatMessage("error", component, message, data);
		recordRecentLog(msg);
		globalThis.console.error(msg);
		bridgeToRust("error", msg);
	}
}
