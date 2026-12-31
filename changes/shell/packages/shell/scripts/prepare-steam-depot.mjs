// Naia Personal · Modified 2026-12-31 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { createHash } from "node:crypto";
import {
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SHELL_DIR = resolve(SCRIPT_DIR, "..");
const MATRIX_PATH = resolve(SHELL_DIR, "src-tauri/platform-matrix.json");

function containsPath(parent, child) {
	const path = relative(parent, child);
	return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

function copyDepotEntries(source, destination, excluded) {
	for (const entry of readdirSync(source, { withFileTypes: true })) {
		if (excluded?.has(entry.name)) continue;
		const from = resolve(source, entry.name);
		const to = resolve(destination, entry.name);
		// Node 22.24.0 on Windows can crash with 0xC0000005 during recursive
		// cpSync when either directory has a non-ASCII path. Walk real directories
		// ourselves there, leaving symlink handling to non-recursive cpSync.
		if (process.platform === "win32" && entry.isDirectory()) {
			mkdirSync(to);
			copyDepotEntries(from, to);
		} else if (process.platform === "win32" && entry.isFile()) {
			copyFileSync(from, to);
		} else {
			cpSync(from, to, { recursive: entry.isDirectory(), force: true });
		}
	}
}

function walkFiles(root, current = root) {
	const files = [];
	for (const entry of readdirSync(current, { withFileTypes: true })) {
		const absolute = resolve(current, entry.name);
		if (entry.isDirectory()) files.push(...walkFiles(root, absolute));
		else if (entry.isFile()) files.push(absolute);
	}
	return files;
}

export function prepareSteamDepot({
	sourceDir,
	bundleDir,
	contract,
}) {
	if (!sourceDir || !statSync(sourceDir, { throwIfNoEntry: false })?.isDirectory()) {
		throw new Error(`Steam source directory not found: ${sourceDir}`);
	}
	const depotDir = resolve(bundleDir, contract.path);
	if (containsPath(sourceDir, depotDir) || containsPath(depotDir, sourceDir)) {
		throw new Error("Steam source and depot directories must not overlap");
	}
	rmSync(depotDir, { recursive: true, force: true });
	mkdirSync(depotDir, { recursive: true });
	copyDepotEntries(sourceDir, depotDir, new Set(contract.excludedFiles));

	// #727: the depot is the same executable as the NSIS install, so the shell
	// learns it is the Steam build from this marker (src-tauri/src/distribution.rs
	// reads it next to the executable). Written before the manifest so it is
	// covered by the depot hash list.
	const marker = contract.distributionMarker;
	if (!marker?.file || !marker?.content) {
		throw new Error("Steam depot contract has no distributionMarker");
	}
	writeFileSync(resolve(depotDir, marker.file), `${marker.content}\n`, "utf8");

	for (const required of contract.requiredFiles) {
		const path = resolve(depotDir, required);
		if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
			throw new Error(`Steam portable depot is missing required file: ${required}`);
		}
	}
	for (const excludedFile of contract.excludedFiles) {
		if (existsSync(resolve(depotDir, excludedFile))) {
			throw new Error(`Steam portable depot contains excluded file: ${excludedFile}`);
		}
	}

	const manifestPath = resolve(depotDir, contract.manifest);
	const lines = walkFiles(depotDir)
		.filter((file) => file !== manifestPath)
		.map((file) => ({
			path: relative(depotDir, file).split(sep).join("/"),
			hash: createHash("sha256").update(readFileSync(file)).digest("hex"),
		}))
		.sort((a, b) => a.path.localeCompare(b.path))
		.map(({ hash, path }) => `${hash}  ${path}`);
	if (lines.length === 0) throw new Error("Steam portable depot is empty");
	writeFileSync(manifestPath, `${lines.join("\n")}\n`, "utf8");

	return {
		depotDir,
		entrypoint: resolve(depotDir, contract.entrypoint),
		manifestPath,
		markerPath: resolve(depotDir, marker.file),
	};
}

function parseArgs(argv) {
	const values = {};
	for (let i = 0; i < argv.length; i += 2) {
		const key = argv[i];
		const value = argv[i + 1];
		if (!key?.startsWith("--") || value === undefined) {
			throw new Error(`Invalid argument near: ${key ?? "<end>"}`);
		}
		values[key.slice(2)] = value;
	}
	return values;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const args = parseArgs(process.argv.slice(2));
	const matrix = JSON.parse(readFileSync(MATRIX_PATH, "utf8"));
	const result = prepareSteamDepot({
		sourceDir: resolve(args.source),
		bundleDir: resolve(args["bundle-dir"]),
		contract: matrix.os.win32.steamDepot,
	});
	if (args["github-output"]) {
		writeFileSync(
			args["github-output"],
			`depot=${result.depotDir}\nentrypoint=${result.entrypoint}\n`,
			{ encoding: "utf8", flag: "a" },
		);
	}
	process.stdout.write(`${result.depotDir}\n`);
}
