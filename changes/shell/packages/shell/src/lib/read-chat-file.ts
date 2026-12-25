const textExtensions = "txt md csv tsv json jsonl log py js jsx ts tsx html css yaml yml xml rs go java c h cpp sql".split(" ");
export const chatFileAccept = [
	"image/jpeg", "image/png", "image/webp", ".pdf", ".docx", ".hwpx",
	...textExtensions.map((ext) => "." + ext),
].join(",");

const MAX_TEXT = 64_000;
const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const tooLong = "본문은 UTF-8 기준 64,000바이트까지 가능합니다. 필요한 부분만 선택해 주세요.";

class ChatFileError extends Error {}

export function chatFileName(file: File) {
	return file.name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069[\]]/g, "_").slice(-100);
}

async function pdfBody(file: File, signal?: AbortSignal) {
	const [pdf, worker] = await Promise.all([
		import("pdfjs-dist"),
		import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
	]);
	pdf.GlobalWorkerOptions.workerSrc = worker.default;
	const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
	const cancel = () => { void task.destroy(); };
	signal?.addEventListener("abort", cancel, { once: true });
	try {
		signal?.throwIfAborted();
		const doc = await task.promise;
		if (doc.numPages > 100) throw new ChatFileError("100쪽 이하의 PDF를 선택해 주세요.");
		const pages: string[] = [];
		let length = 0;
		for (let n = 1; n <= doc.numPages; n++) {
			signal?.throwIfAborted();
			const page = await doc.getPage(n);
			const content = await page.getTextContent();
			const line = content.items.map(item =>
				"str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""
			).join("").trim();
			page.cleanup();
			length += encoder.encode(line).length;
			if (length > MAX_TEXT) throw new ChatFileError(tooLong);
			pages.push(line);
		}
		return pages.join("\n");
	} finally {
		signal?.removeEventListener("abort", cancel);
		if (!signal?.aborted) await task.destroy();
	}
}

async function officeBody(file: File, hwpx: boolean) {
	// Only decompress main document XML, never macros, external links or embedded media.
	const { unzipSync } = await import("three/examples/jsm/libs/fflate.module.js");
	let remaining = 4 * 1024 * 1024;
	let count = 0;
	const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
		filter({ name, originalSize, size, compression }) {
			if (!(hwpx ? /^Contents\/section\d+\.xml$/i.test(name) : name === "word/document.xml"))
				return false;
			remaining -= originalSize;
			if (++count > 100 || remaining < 0 || (compression === 0 && size !== originalSize))
				throw new ChatFileError("문서가 너무 큽니다. 필요한 부분만 텍스트로 첨부해 주세요.");
			return true;
		},
	});
	const paragraphs: string[] = [];
	for (const key of Object.keys(entries).sort((a,b) => a.localeCompare(b, "en", { numeric: true }))) {
		const source = decoder.decode(entries[key]);
		if (/<!DOCTYPE/i.test(source)) throw new ChatFileError("지원하지 않는 문서 형식입니다.");
		const doc = new DOMParser().parseFromString(source, "application/xml");
		if (doc.getElementsByTagName("parsererror").length) throw new ChatFileError("문서 내용을 확인해 주세요.");
		let previous: Element | null = null;
		for (const node of Array.from(doc.getElementsByTagNameNS("*", "t"))) {
			let parent = node.parentElement;
			while (parent && parent.localName !== "p") parent = parent.parentElement;
			if (previous !== parent) paragraphs.push("\n");
			paragraphs.push(node.textContent ?? "");
			previous = parent;
		}
	}
	return paragraphs.join("").trim();
}

async function photo(file: File) {
	const sig = new Uint8Array(await file.slice(0, 12).arrayBuffer());
	const jpeg = sig[0] === 255 && sig[1] === 216 && sig[2] === 255;
	const png = sig.slice(0, 8).join() === "137,80,78,71,13,10,26,10";
	const webp = String.fromCharCode(...sig.slice(0, 4), ...sig.slice(8)) === "RIFFWEBP";
	if (!jpeg && !png && !webp) throw new ChatFileError("이미지 형식이 올바르지 않습니다.");
	const bitmap = await createImageBitmap(file);
	try {
		const canvas = document.createElement("canvas");
		for (const edge of [1600,1200,900,640]) {
			const scale = Math.min(1, edge / Math.max(bitmap.width,bitmap.height));
			canvas.width = Math.max(1, Math.round(bitmap.width*scale));
			canvas.height = Math.max(1, Math.round(bitmap.height*scale));
			const ctx = canvas.getContext("2d");
			if (!ctx) throw new ChatFileError("이미지를 열 수 없습니다.");
			ctx.fillStyle = "white";
			ctx.fillRect(0,0,canvas.width,canvas.height);
			ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
			const image = canvas.toDataURL("image/jpeg",0.84);
			if (image.startsWith("data:image/jpeg;base64,") && image.length < 440000) return image;
		}
		throw new ChatFileError("더 작은 사진을 선택해 주세요.");
	} finally { bitmap.close(); }
}

export async function readChatFile(file: File, signal?: AbortSignal) {
	if (!file.size || file.size > 12 * 1024 * 1024)
		throw new ChatFileError("빈 파일이거나 12MB를 넘습니다.");
	const name = chatFileName(file);
	const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	try {
		let body: string;
		if (/\.(png|jpe?g|webp)$/i.test(name)) {
			return { name, image: await photo(file), body: "" };
		}
		if (!name.includes(".")) throw new ChatFileError("파일 확장자를 확인해 주세요.");
		if (textExtensions.includes(ext)) {
			if (file.size > MAX_TEXT) throw new ChatFileError(tooLong);
			try { body = decoder.decode(await file.arrayBuffer()); }
			catch { throw new ChatFileError("UTF-8 텍스트 파일을 선택해 주세요."); }
		} else if (ext === "pdf") {
			body = await pdfBody(file, signal);
		} else if (ext === "docx" || ext === "hwpx") {
			body = await officeBody(file, ext === "hwpx");
		} else {
			throw new ChatFileError("JPG, PNG, WebP, PDF, DOCX, HWPX 또는 텍스트 파일을 선택해 주세요.");
		}
		if (!body.trim() || body.includes("\0"))
			throw new ChatFileError("읽을 수 있는 본문이 없습니다. 스캔 문서는 사진으로 첨부해 주세요.");
		if (encoder.encode(body).length > MAX_TEXT) throw new ChatFileError(tooLong);
		return { name, body, image: "" };
	} catch (error) {
		if (error instanceof ChatFileError) throw error;
		throw new ChatFileError("파일을 열 수 없습니다. 형식이나 암호 설정을 확인해 주세요.");
	}
}
