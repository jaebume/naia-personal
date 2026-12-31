// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { normalize, resolve } from "node:path";

function git(dir, args) {
	try {
		return execFileSync("git", ["-C", dir, ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		return null;
	}
}

function sameRoot(reported, requested) {
	if (!reported) return false;
	const top = normalize(reported);
	if (top === requested) return true;
	// Git canonicalizes the case of Windows path components. Also verify
	// the resolved directories, as Windows permits case-sensitive volumes.
	if (process.platform !== "win32" || top.toLowerCase() !== requested.toLowerCase()) return false;
	try {
		return realpathSync.native(top) === realpathSync.native(requested);
	} catch {
		return false;
	}
}

export function validateMemoryCheckout(path, expectedCommit, expectedVersion, options = {}) {
	const root = resolve(path);
	if (!existsSync(resolve(root, "package.json"))) {
		return "required local dependency missing";
	}
	const readGit = options.gitOutput ?? git;
	const gitRoot = readGit(root, ["rev-parse", "--show-toplevel"]);
	if (!sameRoot(gitRoot, root)) {
		return "path must be its repository root";
	}
	if (readGit(root, ["rev-parse", "HEAD"]) !== expectedCommit) {
		return "checkout commit mismatch";
	}
	if (readGit(root, ["status", "--porcelain"]) !== "") {
		return "checkout must be clean";
	}
	const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
	if (pkg.name !== "@nextain/naia-memory" || pkg.version !== expectedVersion) {
		return "package identity mismatch";
	}
	return null;
}
