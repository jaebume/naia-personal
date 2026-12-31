import { createHash } from "node:crypto";
import { availableParallelism, homedir } from "node:os";
import { appendFile, access } from "node:fs/promises";
import { join } from "node:path";
import type { AgentEmit, ChatRequest } from "../domain/chat.js";

type Status = "running" | "waiting" | "done" | "failed" | "stopped" | "unknown";
type Step = { id: string; label: string; state: Status; at: number };
type Job = {
  id: string; start: number; at: number; state: Status; steps: Step[];
  key: string; build: boolean; answer: string; truncated: boolean;
  avatar?: string;
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// The PC scheduler consumes fixed counters only, never the transcript or a tool payload.
async function countForReflection(j: Job) {
  if (process.platform !== "win32" || process.env.NAIA_MCP_NAME !== "aichat") return;
  const root = join(homedir(), ".naia-runtime", "naia-access");
  await access(join(root,"daily-v1.bin"));
  const day = new Date(j.at + 9 * 3600000).toISOString().slice(0,10);
  const kind = j.build ? "build" : j.avatar ? "avatar" : "desktop";
  await appendFile(join(root, "daily-pc-" + day + ".log"), kind+" "+j.state+"\n");
}
const taskID = /^req-\d+-[a-f0-9-]{36}$/i;
const avatarID = /^avatar-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const progressPrefix = "naia.progress.";
const isBuild = /(?:빌드|컴파일|(?:^|\s)(?:build|compile)\b)/i;
export function requestsBuild(text:string) {
  // Only ignore a negated/deferred mention in its own clause. An explicit
  // build request in another sentence still owns the shared build slot.
  return text.split(/[.!?。;,\n]/).some(part => isBuild.test(part) &&
    !/(?:빌드|컴파일)(?:는|를|은|을)?\s*(?:금지|제외|하지\s*마|없이|생략|나중에)|(?:빌드|컴파일).{0,30}(?:내가|제가)\s*(?:할|하겠|진행)|\b(?:do not|don't|skip|without|no)\s+(?:build|compile)\b/i.test(part) &&
    !/상태|어디까지|어떻게|방법/.test(part)) && !/[?？]$/.test(text);
}
export class TurnProgress {
  private jobs = new Map<string, Job>();
  private readonly limit: number;
  private readonly earlyCancels = new Map<string, number>();
  constructor(parallelism = availableParallelism()) {
    this.limit = Math.max(1, Math.min(4, Math.floor(parallelism) || 1));
  }
  avatarCapacity() {
    let active = 0;
    for (const j of this.jobs.values()) if (j.avatar && j.state === "running") active++;
    return { limit: this.limit, active, available: this.limit - active };
  }
  // Shell dispatch spawns chat and cancel on separate RPCs. An immediate
  // cancel may arrive before the chat. Retain only bounded, opaque request IDs.
  noteCancel(id: string) {
    if (!taskID.test(id) || this.jobs.has(id)) return;
    if (this.earlyCancels.size >= 256) this.earlyCancels.delete(this.earlyCancels.keys().next().value!);
    this.earlyCancels.set(id, Date.now() + 120_000);
  }
  private expiry?: ReturnType<typeof setTimeout>;
  private scheduleExpiry() {
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = undefined;
    let first = Infinity;
    for (const j of this.jobs.values()) if (j.state !== "running") first = Math.min(first, j.at);
    if (!Number.isFinite(first)) return;
    this.expiry = setTimeout(() => {
      this.prune();
      this.scheduleExpiry();
    }, Math.max(1, first + 3600001 - Date.now()));
    this.expiry.unref();
  }
  private prune() {
    let finished = 0;
    for (const [key,j] of [...this.jobs].reverse()) {
      if (j.state !== "running" && (++finished > 32 || Date.now()-j.at > 3600000)) this.jobs.delete(key);
    }
  }
  begin(req: ChatRequest) {
    const avatar = req.sessionId?.startsWith("avatar-") ? req.sessionId : undefined;
    if (avatar && (!avatarID.test(avatar) || !taskID.test(req.requestId) || req.activityResume ||
        req.channel?.kind === "discord" || req.providerSession?.mode === "resume")) {
      return "아바타 작업의 세션 또는 요청 번호가 올바르지 않습니다.";
    }
    if (!taskID.test(req.requestId)) return;
    this.prune();
    if (this.jobs.has(req.requestId)) return "이미 접수한 요청입니다. 기존 작업을 조회해 주세요.";
    if (avatar) {
      if ((this.earlyCancels.get(req.requestId) ?? 0) > Date.now()) return "cancelled";
      for (const j of this.jobs.values()) {
        if (j.state === "running" && j.avatar === avatar) return "이 아바타가 이미 작업 중입니다.";
      }
      if (!this.avatarCapacity().available) return `아바타 동시 작업은 최대 ${this.limit}개입니다.`;
    }
    const m = [...req.messages].reverse().find(m=>m.role==="user");
    const text = m?.content.trim().replace(/\s+/g," ") ?? "";
    const key = digest(JSON.stringify([req.sessionId,text,m?.inlineImages,m?.attachedDocument]));
    const build = requestsBuild(m?.content.trim() ?? "");
    for (const j of this.jobs.values()) {
      if (j.state !== "running") continue;
      if (j.key === key) return "동일한 작업이 진행 중입니다.";
      if (build && (j.build || j.steps.some(s=>s.label==="빌드" && s.state==="running"))) return "다른 빌드가 진행 중입니다.";
    }
    const now = Date.now();
    this.jobs.set(req.requestId,{id:req.requestId,start:now,at:now,state:"running",steps:[],key,build,avatar,answer:"",truncated:false});
    return;
  }
  record(id: string,e: AgentEmit) {
    const j = this.jobs.get(id);
    if (!j || j.state!=="running") return;
    j.at = Date.now();
    const update = (key:string,label:string,state:Status) => {
      const step = {id:key.startsWith("tool/")?digest(key).slice(0,16):key,label:label.slice(0,80),state,at:j.at};
      j.steps = j.steps.filter(s=>s.id!==step.id);
      j.steps.push(step);
      if (j.steps.length>48) {
        const old=j.steps.findIndex(s=>s.state!=="running" && s.state!=="waiting");
        j.steps.splice(Math.max(0,old),1);
      }
    };
    if (e.kind==="text") {
      if (j.answer.length+e.text.length>128000) j.truncated=true;
      j.answer=(j.answer+e.text).slice(0,128000);
    } else if (e.kind==="logEntry" && e.level==="task") {
      try {
        const s=JSON.parse(e.message);
        if (typeof s.id==="string" && typeof s.label==="string" && ["waiting","running","done","failed","stopped","unknown"].includes(s.state)) update(s.id,s.label,s.state);
      } catch { /* malformed optional telemetry */ }
    } else if (e.kind==="toolUse" || e.kind==="toolResult" || e.kind==="approvalRequest" || e.kind==="gatewayApprovalRequest" || e.kind==="appToolCall") {
      update("tool/"+e.toolCallId,e.toolName.replace(/[^a-z0-9._-]/gi,"").slice(0,48)||"도구",
        e.kind==="toolResult" ? (e.outcomeUnknown?"unknown":e.success?"done":"failed") : e.kind.endsWith("pprovalRequest")?"waiting":"running");
    } else if (e.kind==="finish" || e.kind==="error") {
      j.state=e.kind==="finish"?"done":e.message==="cancelled"?"stopped":"failed";
      void countForReflection(j).catch(() => { /* optional summary cannot delay delivery */ });
      for (const s of j.steps) if (s.state==="running"||s.state==="waiting") s.state=j.state==="stopped"?"stopped":"unknown";
      // prune walks the map backwards. Keep the newest 32 by completion,
      // including late finishes and jobs that share the same millisecond.
      this.jobs.delete(id);
      this.jobs.set(id, j);
      this.prune();
      this.scheduleExpiry();
    }
  }
  get(id:string) {
    this.prune();
    const j=this.jobs.get(id);
    if(!j) return null;
    return {id,start:j.start,at:j.at,state:j.state,steps:j.steps,
      ...(j.state==="done"?{answer:j.answer,truncated:j.truncated}:{})};
  }
}

// Only emit fixed labels. Do not forward prompts, reasoning, command lines or child output.
export function codexProgress(parent:string, turn:string, send?:(message:string)=>void) {
  const agents=new Map<string,number>();
  let lastPulse=0;
  function step(id:string,label:string,state:Status) {
    send?.(JSON.stringify({id:digest(turn+"/"+id).slice(0,16),label,state}));
  }
  function child(id:string,status:unknown) {
    if (!agents.has(id)) agents.set(id,agents.size+1);
    const state=String(status??"running").toLowerCase();
    step("child/"+id,"서브에이전트 "+agents.get(id),
      /completed|success|idle/.test(state)?"done":/fail|error|notfound/.test(state)?"failed":
      /interrupt|shutdown|stopped|closed/.test(state)?"stopped":/pend|wait/.test(state)?"waiting":"running");
  }
  return (method:unknown,p:Record<string,unknown>)=>{
    if (!send || typeof method!=="string") return;
    const thread=String(p["threadId"]??"");
    const item=(p["item"]??{}) as Record<string,unknown>;
    if(thread!==parent) {
      if (agents.has(thread) && method==="turn/completed") child(thread,(p["turn"] as {status?:string})?.status);
      if (agents.has(thread) && method==="thread/status/changed") child(thread,(p["status"] as {type?:string})?.type);
      return;
    }
    if(p["turnId"] && p["turnId"]!==turn) return;
    if(method.endsWith("/outputDelta") && Date.now()-lastPulse>5000){
      lastPulse=Date.now(); send("{}"); return;
    }
    if(method==="turn/plan/updated" && Array.isArray(p["plan"])) {
      for(const [i,v] of p["plan"].slice(0,16).entries()){
        const raw=String(v?.step??"");
        const scope=/모바일|mobile/i.test(raw)?"모바일 ":/\bPC\b|데스크톱/i.test(raw)?"PC ":"";
        const label=/테스트|시험|검증|test/i.test(raw)?"테스트":isBuild.test(raw)?"빌드":/분석|조사|확인|inspect/i.test(raw)?"소스 분석":/수정|구현|implement/i.test(raw)?"코드 수정":"작업";
        step("plan/"+i,scope+label+" · "+(i+1),v?.status==="completed"?"done":v?.status==="inProgress"?"running":"waiting");
      }
      return;
    }
    if (method!=="item/started" && method!=="item/completed") return;
    const type=item["type"];
    if(type==="collabAgentToolCall"){
      const states=(item["agentsStates"]??{}) as Record<string,{status?:string}>;
      const ids=Array.isArray(item["receiverThreadIds"])?item["receiverThreadIds"]:[];
      for (const id of new Set([...ids,...Object.keys(states)])) if(typeof id==="string" && (!agents.has(id)||states[id]?.status)) child(id,states[id]?.status);
      return;
    }
    const cmd=String(item["command"]??"");
    const label=type==="commandExecution" ? (isBuild.test(cmd)?"빌드":/\b(test|vitest|pytest|check|tsc)\b/i.test(cmd)?"테스트":/Get-Content|\brg\b|\bcat\b/i.test(cmd)?"소스 분석":"명령 실행")
      :type==="dynamicToolCall" && item["tool"]==="read_public_web"?"웹 페이지 읽기"
      :type==="dynamicToolCall" && item["tool"]==="aichat_status"?"AIChat 연결 확인"
      :type==="fileChange"?"파일 수정":type==="webSearch"?"웹 검색":type==="mcpToolCall"?"MCP 도구":null;
    if (method === "item/completed" && type === "commandExecution" &&
        /app runtime provisioning service is unavailable|protected Core registration is missing|windows sandbox failed/i.test(String(item["aggregatedOutput"] ?? "").slice(0,4096))) {
      step(String(item["id"]),"Windows 작업 연결 실패","failed");
      return;
    }
    if(label) step(String(item["id"]),label,method==="item/started"?"running":
      item["status"]==="failed"||item["status"]==="declined"||item["success"]===false||!!item["exitCode"]?"failed":"done");
  };
}
