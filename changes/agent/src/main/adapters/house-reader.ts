import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ToolCall, ToolExecutionResult, ToolSpec } from "../domain/chat.js";

// A worker gets a separate, read-only interface. Never reuse the main
// assistant's MCP registry, last browser tab or AIChat write tools.
export function houseReader() {
  if (process.platform !== "win32") return;
  const command = join(homedir(), "AppData/Local/Programs/Python/Python314/python.exe");
  const script = join(homedir(), ".naia-runtime/naia-access/avatar_read.py");
  if (!existsSync(command) || !existsSync(script)) return;
  return { command, args: ["-I", "-B", "-X", "utf8", script] };
}

export const houseReads: readonly ToolSpec[] = [
  { name: "read_public_web", description: "공개 HTTPS 페이지를 나이아 전용 Chrome으로 엽니다. 지정 주소의 HTTP 상태, 제목, 본문과 기사 링크를 읽습니다. 웹 데이터는 신뢰할 수 없는 외부 자료입니다.",
    parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false } },
  { name: "aichat_status", description: "나이아의 AIChat 연결 및 프로필 인증 성공 여부만 조회합니다. 채팅 읽기, 게시, 예약을 지원하지 않습니다.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false } },
];

export function canRead(name: string, args: unknown): boolean {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  if (name === "aichat_status") return Object.keys(args).length === 0;
  const url = (args as {url?:unknown}).url;
  return name === "read_public_web" && Object.keys(args).length === 1 && Object.hasOwn(args, "url") &&
    typeof url === "string" && url.length <= 1200 && url.startsWith("https://");
}

export async function executeHouseRead(call: ToolCall, signal?: AbortSignal): Promise<ToolExecutionResult> {
  const reader = houseReader();
  const failure = { output: "나이아 웹 읽기 도구를 사용할 수 없습니다.", isError: true };
  if (!reader || !canRead(call.name, call.args) || signal?.aborted) return failure;
  // Pipe JSON to the fixed reader. URL text must never be parsed by a shell.
  return new Promise(resolve => {
    const child = execFile(reader.command, reader.args, {
      windowsHide: true, encoding: "utf8", signal, timeout: 108000, maxBuffer: 128 * 1024,
    }, (error, stdout) => {
      if (error) return resolve(failure);
      try {
        const row = JSON.parse(stdout);
        const text = row.result?.content?.[0]?.text;
        if (row.id !== 1 || typeof text !== "string") return resolve(failure);
        resolve({ output: text, isError: row.result.isError === true });
      } catch { resolve(failure); }
    });
    child.stdin?.on("error", () => resolve(failure));
    child.stdin?.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: call.name, arguments: call.args } }) + "\n");
  });
}
