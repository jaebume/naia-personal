import { File as NodeFile } from "node:buffer";
import { zipSync, strToU8 } from "three/examples/jsm/libs/fflate.module.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readChatFile } from "../read-chat-file";

function file(name: string, body: Uint8Array | string) {
	return new NodeFile([typeof body === "string" ? body : new Uint8Array(body)], name) as unknown as File;
}

describe("UC-CHAT-FILE", () => {
	afterEach(() => { vi.unstubAllGlobals(); });
	it("accepts 64,000 UTF-8 bytes and strips control characters from labels", async () => {
		const body = "한".repeat(21_333) + "a";
		expect(await readChatFile(file("이름\n\u202e.MD", body))).toEqual({
			name: "이름__.MD", body, image: "",
		});
		await expect(readChatFile(file("크기.txt", body + "a"))).rejects.toThrow("64,000");
	});

	it("rejects empty, invalid, unsupported and oversized selections", async () => {
		for (const input of [
			file("empty.txt", ""), file("empty.md", "  "),
			file("bad.json", new Uint8Array([255])), file("binary.txt", "x\0"),
			file("bad.exe", "no"), file("wrong.jpg", "no"), file("bad.docx", "bad"),
			file("big.png", new Uint8Array(12 * 1024 * 1024 + 1)),
		]) await expect(readChatFile(input)).rejects.toThrow();
	});

	it.each([
		["docx", "word/document.xml"], ["hwpx", "Contents/section0.xml"],
	])("extracts only the main %s text", async (ext, key) => {
		const { JSDOM } = require("jsdom");
		vi.stubGlobal("DOMParser", new JSDOM().window.DOMParser);
		const archive = zipSync({
			[key]: strToU8('<w:body xmlns:w="urn:test"><w:p><w:t>우리</w:t><w:t>말</w:t></w:p><w:p><w:t>문서</w:t></w:p></w:body>'),
			"other.xml": strToU8("unrelated metadata"),
		});
		expect((await readChatFile(file("문서." + ext, archive))).body).toBe("우리말\n문서");
	});

	it("rejects over-budget decompressed XML", async () => {
		const archive = zipSync({ "word/document.xml": new Uint8Array(4 * 1024 * 1024 + 1) });
		await expect(readChatFile(file("a.docx", archive))).rejects.toThrow("너무 큽니다");
	});
});
