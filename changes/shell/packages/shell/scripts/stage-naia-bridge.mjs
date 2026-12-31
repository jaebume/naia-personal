#!/usr/bin/env node
// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
/**
 * Stage the workspace `naia-bridge` sidecar (`packages/naia-bridge`) for Tauri
 * desktop installers (`<install_dir>/naia-bridge/bin/naia-bridge.mjs`).
 */
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	lstatSync,
	readdirSync,
	renameSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const SHELL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(SHELL, "../..");
const DEFAULT_SOURCE = resolve(REPO_ROOT, "packages/naia-bridge");
const DEFAULT_MCP_SOURCE = resolve(REPO_ROOT, "packages/naia-mcp");
const DEFAULT_STAGE = resolve(SHELL, "src-tauri/naia-bridge");

const REQUIRED_STAGED_FILES = [
	"bin/naia-bridge.mjs",
	"dist/index.js",
	"package.json",
	"naia-mcp/bin/naia-mcp.mjs",
	"naia-mcp/dist/index.js",
	"naia-mcp/package.json",
	"node_modules/@nextain/naia-mcp/bin/naia-mcp.mjs",
	"node_modules/@nextain/naia-mcp/dist/index.js",
	"node_modules/@nextain/naia-mcp/package.json",
];

// Copy only regular build files. A workspace junction must never be bundled.
function copyPayload(source, dest) {
	const info = lstatSync(source);
	if (info.isFile()) {
		copyFileSync(source, dest);
		return;
	}
	if (!info.isDirectory() || info.isSymbolicLink()) {
		throw new Error("Unsupported bridge payload entry " + source);
	}
	mkdirSync(dest, { recursive: true });
	for (const name of readdirSync(source)) {
		copyPayload(resolve(source, name), resolve(dest, name));
	}
}

// Calling pnpm run/deploy can reinstall unrelated workspace dependencies.
// These two packages currently have no external runtime dependencies.
function stagePackagePayload(sourceDir, targetDir, label, skipBuild) {
	const pkgJsonPath = resolve(sourceDir, "package.json");
	const manifest = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
	const deps = manifest.dependencies ?? {};
	const isBridge = label === "@nextain/naia-bridge";
	if (manifest.name !== label ||
		Object.keys(deps).length !== (isBridge ? 1 : 0) ||
		(isBridge && deps["@nextain/naia-mcp"] !== "workspace:*") ||
		Object.keys(manifest.optionalDependencies ?? {}).length ||
		Object.keys(manifest.peerDependencies ?? {}).length) {
		throw new Error("Review changed bridge runtime dependencies before staging " + label);
	}

	mkdirSync(targetDir, { recursive: true });
	copyPayload(pkgJsonPath, resolve(targetDir, "package.json"));
	copyPayload(resolve(sourceDir, "bin"), resolve(targetDir, "bin"));
	const out = resolve(targetDir, "dist");
	if (skipBuild) {
		copyPayload(resolve(sourceDir, "dist"), out);
		return;
	}
	if (manifest.scripts?.build !== "tsc -p tsconfig.json" ||
		manifest.scripts.prebuild || manifest.scripts.postbuild) {
		throw new Error("Review changed bridge build steps before staging " + label);
	}
	const tsc = createRequire(pkgJsonPath).resolve("typescript/bin/tsc");
	const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.json", "--outDir", out], {
		cwd: sourceDir, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", windowsHide: true,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error("Bridge compilation failed for " + label + "\n" + result.stderr + result.stdout);
	}
}

/**
 * Build and stage `packages/naia-bridge` and `packages/naia-mcp` into `stageDir`.
 * Pure path parameters allow unit tests to stage into a temporary directory.
 */
export function stageNaiaBridge({
	sourceDir = DEFAULT_SOURCE,
	mcpSourceDir,
	stageDir = DEFAULT_STAGE,
	repoRoot = REPO_ROOT,
	skipBuild = false,
} = {}) {
	const resolvedMcpSourceDir = mcpSourceDir ?? resolve(repoRoot, "packages/naia-mcp");
	const target = resolve(stageDir);
	const previous = lstatSync(target, { throwIfNoEntry: false });
	if (previous) {
		const allowed = new Set(["bin", "dist", "naia-mcp", "node_modules", "package.json", "README.md", "LICENSE"]);
		if (!previous.isDirectory() || previous.isSymbolicLink() ||
			readdirSync(target).some((name) => !allowed.has(name)) ||
			(readdirSync(target).length > 0 &&
				JSON.parse(readFileSync(resolve(target, "package.json"), "utf8")).name !== "@nextain/naia-bridge")) {
			throw new Error("Refusing to replace an unrelated bridge directory");
		}
	}
	mkdirSync(dirname(target), { recursive: true });
	const temp = mkdtempSync(resolve(dirname(target), ".naia-bridge-stage-"));
	const payload = resolve(temp, "payload");
	const old = resolve(temp, "previous");
	const mcpStageDir = resolve(target, "naia-mcp");
	let restoreNeeded = false;
	try {
		const mcp = resolve(payload, "naia-mcp");
		stagePackagePayload(resolvedMcpSourceDir, mcp, "@nextain/naia-mcp", skipBuild);
		stagePackagePayload(sourceDir, payload, "@nextain/naia-bridge", skipBuild);
		copyPayload(mcp, resolve(payload, "node_modules/@nextain/naia-mcp"));
		for (const relPath of REQUIRED_STAGED_FILES) {
			if (!lstatSync(resolve(payload, relPath)).isFile()) {
				throw new Error("Missing bridge file " + relPath);
			}
		}
		if (previous) {
			renameSync(target, old);
			restoreNeeded = true;
		}
		try {
			renameSync(payload, target);
			restoreNeeded = false;
		} catch (error) {
			if (restoreNeeded) {
				renameSync(old, target);
				restoreNeeded = false;
			}
			throw error;
		}
	} finally {
		// If Windows also blocked the rollback, keep the backup in place.
		if (!restoreNeeded) rmSync(temp, { recursive: true, force: true });
	}

	console.log(`[stage-naia-bridge] ✅ 스테이징 완료: ${stageDir}`);
	return { stageDir, mcpStageDir, requiredFiles: [...REQUIRED_STAGED_FILES] };
}

function safeRealpath(p) {
	try {
		return realpathSync(p);
	} catch {
		return p;
	}
}

const invoked = process.argv[1]
	? pathToFileURL(safeRealpath(resolve(process.argv[1]))).href
	: "";
if (invoked === import.meta.url) {
	try {
		stageNaiaBridge();
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}
