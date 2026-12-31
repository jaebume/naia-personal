// Naia Personal · Modified 2026-12-30 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
export interface BakeAvatarFrameOptions {
	/**
	 * Whether to apply post-topology boundary alpha/color refinement
	 * (dark fringe / cyan-orange spill removal and silhouette contour smoothing).
	 * Defaults to true.
	 */
	refineBoundary?: boolean;
}

/**
 * Pure function that computes the baked RGBA frame for an NVA avatar clip at
 * native resolution using exact connected-component topology.
 *
 * Offline only. Foreground uses eight neighbours, the complementary
 * background uses four. No downscaling or limit on path length.
 */
export function bakeAvatarFrameRgba(
	rgba: Uint8Array | Uint8ClampedArray,
	width: number,
	height: number,
	options: BakeAvatarFrameOptions = {},
): Uint8ClampedArray {
	if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
		width < 1 || height < 1 || !Number.isSafeInteger(width * height * 4)) {
		throw new RangeError("Invalid avatar dimensions");
	}
	const expectedLength = width * height * 4;
	if (rgba.length < expectedLength) {
		throw new RangeError(
			`rgba buffer length (${rgba.length}) is smaller than width*height*4 (${expectedLength})`,
		);
	}
	const out = new Uint8ClampedArray(expectedLength);
	const n = width * height;
	const state = new Uint8Array(n);
	const queue = new Uint32Array(n);
	const visited = 1, subject = 2, exterior = 3, filled = 4;
	let tail = 0;
	const copyColor = (i: number, j: number) => {
		out[i * 4] = rgba[j * 4];
		out[i * 4 + 1] = rgba[j * 4 + 1];
		out[i * 4 + 2] = rgba[j * 4 + 2];
	};
	// Components no larger than an 8x8 speck are unreliable in isolation.
	// Keep substantial detached decorations as well as all connected strands.
	for (let seed = 0; seed < n; seed++) {
		if (state[seed] || rgba[4 * seed + 3] < 128) continue;
		state[seed] = visited;
		queue[0] = seed;
		tail = 1;
		for (let head = 0; head < tail; head++) {
			const i = queue[head];
			const x = i % width;
			const left = x ? -1 : 0, right = x + 1 < width ? 1 : 0;
			for (let row = i >= width ? i - width : i; row < n && row <= i + width; row += width) {
				for (let j = row + left; j <= row + right; j++) {
					if (state[j] || rgba[4 * j + 3] < 128) continue;
					state[j] = visited;
					queue[tail++] = j;
				}
			}
		}
		if (tail <= 64) continue;
		for (let k = 0; k < tail; k++) {
			const i = queue[k];
			state[i] = subject;
			copyColor(i, i);
			out[i * 4 + 3] = 255;
		}
	}
	function adjacent(i: number, visit: (j: number) => void) {
		const x = i % width;
		if (x) visit(i - 1);
		if (x + 1 < width) visit(i + 1);
		if (i >= width) visit(i - width);
		if (i + width < n) visit(i + width);
	}
	tail = 0;
	function outside(i: number) {
		if (state[i] >= subject) return;
		state[i] = exterior;
		queue[tail++] = i;
	}
	for (let x = 0; x < width; x++) {
		outside(x);
		outside(n - width + x);
	}
	for (let y = 0; y < n; y += width) {
		outside(y);
		outside(y + width - 1);
	}
	for (let head = 0; head < tail; head++) adjacent(queue[head], outside);

	// Propagate colour from the nearest retained contour into enclosed
	// holes. Never borrow transparent RGB or paint across exterior gaps.
	tail = 0;
	let source = 0;
	function fill(i: number) {
		if (state[i] >= subject) return;
		state[i] = filled;
		queue[tail++] = i;
		const from = source * 4, to = i * 4;
		out[to] = out[from];
		out[to + 1] = out[from + 1];
		out[to + 2] = out[from + 2];
		out[to + 3] = 255;
	}
	for (source = 0; source < n; source++) {
		if (state[source] === subject) adjacent(source, fill);
	}
	for (let head = 0; head < tail; head++) {
		source = queue[head];
		adjacent(source, fill);
	}
	if (options.refineBoundary !== false) {
		// Recover the original soft outer edge. Pull partially covered
		// edge colours toward a more opaque inner neighbour to limit spill.
		let border = false, best = 0;
		function examine(i: number) {
			if (state[i] === exterior) border = true;
			if (state[i] === subject && rgba[i * 4 + 3] > rgba[best * 4 + 3]) best = i;
		}
		for (let i = 0; i < n; i++) {
			const a = rgba[i * 4 + 3];
			if (state[i] !== subject || a === 255) continue;
			border = false;
			best = i;
			adjacent(i, examine);
			if (!border) continue;
			out[i * 4 + 3] = a;
			for (let c = 0; c < 3; c++) {
				out[i * 4 + c] = (a * rgba[i * 4 + c] + (255 - a) * rgba[best * 4 + c]) / 255;
			}
		}
	}
	return out;
}

/**
 * Pure function that computes the baked alpha channel (width * height bytes)
 * from an input RGBA buffer at native resolution.
 */
export function bakeAvatarFrameAlpha(
	rgba: Uint8Array | Uint8ClampedArray,
	width: number,
	height: number,
	options?: BakeAvatarFrameOptions,
): Uint8Array {
	const baked = bakeAvatarFrameRgba(rgba, width, height, options);
	const pixelCount = width * height;
	const alpha = new Uint8Array(pixelCount);
	for (let i = 0; i < pixelCount; i++) {
		alpha[i] = baked[i * 4 + 3];
	}
	return alpha;
}

/**
 * Packs a baked RGBA frame (width x height) into a color-top-alpha-bottom
 * stacked RGBA buffer (width x (height * 2)) for encoding `.stacked.mp4`.
 */
export function packStackedAlphaFrameRgba(
	bakedRgba: Uint8Array | Uint8ClampedArray,
	width: number,
	height: number,
): Uint8ClampedArray {
	const pixelCount = width * height;
	const out = new Uint8ClampedArray(pixelCount * 2 * 4);
	for (let i = 0; i < pixelCount; i++) {
		const srcOff = i * 4;
		const a = bakedRgba[srcOff + 3];
		const topOff = i * 4;
		if (a > 0) {
			out[topOff] = bakedRgba[srcOff];
			out[topOff + 1] = bakedRgba[srcOff + 1];
			out[topOff + 2] = bakedRgba[srcOff + 2];
		}
		out[topOff + 3] = 255;

		const botOff = (pixelCount + i) * 4;
		out[botOff] = a;
		out[botOff + 1] = a;
		out[botOff + 2] = a;
		out[botOff + 3] = 255;
	}
	return out;
}
