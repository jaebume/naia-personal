import type { AppConfig } from "./config";
import type { ChatMessage } from "./types";

export interface SharedStatus {
 at:number; size:number; mobile:string; mobileBusy:boolean; last:number; target:string; phoneWorking?:number;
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
