import type { AppConfig } from "./config";
import type { ChatMessage } from "./types";

export interface SharedStatus {
 at:number; size:number; mobile:string; mobileBusy:boolean; last:number; target:string; phoneWorking?:number;
}

export const houseQuietMs = 3 * 60000;
const houseGapMs = 30 * 60000;

// One arbiter per workspace. Only the existing bridge reads phone presence.
// The house owns any job data and unregisters its callback when unavailable.
export class IdlePrompts {
	private lastCheckin = 0;
	private phoneBusyAt = 0;
	private observedAt = 0;
	private posting = false;
	private offer?: () => boolean;
	private lastIdea = 0;

	constructor(private readonly storageKey: string) {
		try {
			const at = Number(localStorage.getItem(storageKey));
			if (at > 0 && at <= Date.now()) this.lastIdea = at;
		} catch {}
	}

	observe(status: SharedStatus) {
		this.observedAt = status.at;
		this.lastCheckin = Math.max(this.lastCheckin, status.last);
		if (status.mobileBusy || status.phoneWorking) this.phoneBusyAt = status.at;
	}

	lastPrompt(previous: number) {
		return Math.max(previous, this.lastCheckin, this.lastIdea);
	}

	maySuggest(now: number) {
		return !this.posting && now - this.phoneBusyAt >= houseQuietMs &&
			now - this.lastCheckin >= houseGapMs && now - this.lastIdea >= houseGapMs;
	}

	recordIdea(now: number) {
		this.lastIdea = now;
		try {
			localStorage.setItem(this.storageKey, String(now));
		} catch {}
	}

	mayVoiceIdea(now: number) {
		// Require a fresh bridge response before playback, even after synthesis.
		return !this.posting && this.observedAt > 0 && now >= this.observedAt &&
			now - this.observedAt < 15000 && now - this.phoneBusyAt >= houseQuietMs &&
			now - this.lastCheckin >= houseGapMs;
	}

	register(offer: () => boolean) {
		this.offer = offer;
		return () => {
			if (this.offer === offer) this.offer = undefined;
		};
	}

	async post(send: () => Promise<SharedStatus>) {
		// Resolve simultaneous deadlines synchronously, before the native call.
		if (this.posting || this.offer?.()) return;
		this.posting = true;
		try {
			const saved = await send();
			this.observe(saved);
			this.lastCheckin = Math.max(this.lastCheckin, saved.at);
			return saved;
		} finally {
			this.posting = false;
		}
	}
}

const byWorkspace = new Map<string, IdlePrompts>();
export function idlePrompts(space: string) {
	let prompts = byWorkspace.get(space);
	if (!prompts) {
		prompts = new IdlePrompts("naia.house.ideas/" + space + "/last");
		byWorkspace.set(space, prompts);
	}
	return prompts;
}

export function checkinPlan(c: Partial<AppConfig> | null, now:number, idleFrom:number, last:number) {
 const off={enabled:false,due:false,next:0,hour:0};
 if(c?.proactiveSpeechProfile!=="personal_checkin" || c.proactiveSpeechPermitted!==true)return off;
 const zone=c.proactiveSpeechTimezone||"Asia/Seoul";
 let hour:number,minute:number;
 try{
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:zone,hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).formatToParts(now);
  hour=Number(parts.find(p=>p.type==="hour")?.value);
  minute=Number(parts.find(p=>p.type==="minute")?.value);
  if(!Number.isFinite(hour+minute))return off;
 }catch{return off}
 const idle=Math.min(10800000,Math.max(60000,c.proactiveSpeechIdleMs??600000));
 const gap=Math.min(21600000,Math.max(300000,c.proactiveSpeechIntervalMs??1800000));
 const quiet=hour<8||hour>=22;
 const morning=quiet?now+(((hour<8?8:32)-hour)*60-minute)*60000:0;
 const next=Math.max(idleFrom+idle,last+gap,morning);
 return {enabled:true,due:!quiet&&now>=next,next,hour};
}
export function checkinLine(hour:number, previous:string, index:number) {
 const lines=[
  hour<11?"좋은 아침이에요. 오늘 가장 먼저 해 두고 싶은 일이 있으세요?":
  hour<14?"점심은 챙겨 드셨어요? 오후에 할 일을 같이 정리해 볼까요?":
  hour<18?"잠깐 기지개를 켜 볼까요? 어깨에 힘을 빼고 숨을 천천히 내쉬어 보세요.":
  "오늘 하루는 어떠셨어요? 기억에 남는 일 하나만 들려주세요.",
  "잠깐 먼 곳을 바라보면서 눈을 쉬어 주세요. 돌아오시면 하던 이야기를 이어가요.",
  "물 한 모금 드실래요? 저도 여기서 잠시 기다릴게요.",
  "지금 머릿속에 맴도는 게 있으세요? 편하게 말씀해 주시면 같이 정리해 볼게요.",
  "혹시 미뤄 둔 일이 하나 있다면, 어디부터 시작할지 같이 골라 볼까요?",
  "오늘 기분은 어떠세요? 잠깐 이야기 나눌까요?",
  "손목과 어깨를 가볍게 풀어 볼까요? 잠깐 쉬었다 가도 좋아요.",
  "오늘 꼭 마무리하고 싶은 일 하나가 있나요? 제가 도울 부분을 알려 주세요.",
 ];
 const i=index%lines.length;
 return lines[i]===previous?lines[(i+1)%lines.length]:lines[i];
}
// Only ingest committed phone turns. Keep costs, tool calls and pending PC turns.
export function phoneTail(current:ChatMessage[], disk:ChatMessage[], after:number) {
 const known=new Set(current.map(x=>x.id));
 return disk.filter(m=>m.origin==="mobile"&&m.timestamp>=after&&!known.has(m.id));
}
