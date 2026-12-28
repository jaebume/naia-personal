import {describe,expect,it} from "vitest";
import {checkinLine,checkinPlan,phoneTail,IdlePrompts,type SharedStatus} from "../checkin";
import {toSpeechProfileCommandInput} from "../proactive-speech-settings";
const c={proactiveSpeechProfile:"personal_checkin" as const,proactiveSpeechPermitted:true,proactiveSpeechTimezone:"Asia/Seoul"};
const now=Date.parse("2026-12-26T10:00:00+09:00");
const ready: SharedStatus = {at:now,size:0,mobile:"",target:"",mobileBusy:false,last:0};
describe("UC-HOUSE and UC-CHECKIN idle coordination", () => {
 it("requires fresh phone presence for speech, and a new quiet interval after activity", () => {
  for(const busy of [{mobileBusy:true},{phoneWorking:now-4000}]) {
   const prompts=new IdlePrompts("test/phone");
   expect(prompts.mayVoiceIdea(now)).toBe(false);
   prompts.observe({...ready,...busy});
   prompts.observe({...ready,at:now+175000});
   expect(prompts.maySuggest(now+179999)).toBe(false);
   expect(prompts.mayVoiceIdea(now+179999)).toBe(false);
   expect(prompts.maySuggest(now+180000)).toBe(true);
   expect(prompts.mayVoiceIdea(now+180000)).toBe(true);
   expect(prompts.mayVoiceIdea(now+190000)).toBe(false);
  }
 });
 it("reserves the channel across IPC and observes the committed greeting", async () => {
  const prompts=new IdlePrompts("test/reservation");
  const posting=prompts.post(async()=>ready);
  expect(prompts.maySuggest(now)).toBe(false);
  expect(await prompts.post(async()=>{throw new Error("duplicate")})).toBeUndefined();
  await posting;
  expect(prompts.maySuggest(now+1799999)).toBe(false);
  expect(prompts.maySuggest(now+1800000)).toBe(true);
 });
 it("allows another try after a native failure and after the house closes", async () => {
  const prompts=new IdlePrompts("test/retry");
  const unregister=prompts.register(()=>true);
  expect(await prompts.post(async()=>ready)).toBeUndefined();
  unregister();
  await expect(prompts.post(async()=>{throw new Error("busy")})).rejects.toThrow("busy");
  expect(prompts.maySuggest(now)).toBe(true);
  expect(await prompts.post(async()=>ready)).toBe(ready);
 });
 it("delays ordinary greetings after an idea without muting that idea's own voice", () => {
  const prompts=new IdlePrompts("test/idea");
  prompts.observe(ready);
  prompts.recordIdea(now);
  expect(prompts.mayVoiceIdea(now)).toBe(true);
  expect(prompts.maySuggest(now)).toBe(false);
  expect(checkinPlan(c,now+1799999,now-600000,prompts.lastPrompt(0)).due).toBe(false);
  expect(checkinPlan(c,now+1800000,now-600000,prompts.lastPrompt(0)).due).toBe(true);
  expect(prompts.lastPrompt(now+3)).toBe(now+3);
  prompts.observe({...ready,at:now+1000,mobileBusy:true});
  expect(prompts.mayVoiceIdea(now+1000)).toBe(false);
 });
});
describe("personal check-in",()=>{
 it("waits for both idle and last broadcast",()=>{
  expect(checkinPlan(c,now,now-599999,0).due).toBe(false);
  expect(checkinPlan(c,now,now-600000,0).due).toBe(true);
  expect(checkinPlan(c,now,now-600000,now-1799999).due).toBe(false);
  expect(checkinPlan(c,now,now-600000,now-1800000).due).toBe(true);
 });
 it("fails closed for disabled permission, wrong mode and invalid timezone",()=>{
  for(const cfg of [{...c,proactiveSpeechPermitted:false},{...c,proactiveSpeechTimezone:"bad.zone"},{...c,proactiveSpeechProfile:"disabled" as const},null])expect(checkinPlan(cfg,now,0,0).enabled).toBe(false);
  expect(toSpeechProfileCommandInput({profile:"personal_checkin",timezone:"Asia/Seoul"}).profile).toBe("disabled");
 });
 it("does not speak after 22:00, through midnight, or before 08:00",()=>{
  for(const [h,due] of [[7,false],[8,true],[21,true],[22,false],[23,false],[0,false]] as const)expect(checkinPlan(c,now+(h-10)*3600000,0,0).due).toBe(due);
 });
 it("does not repeat identical text",()=>{
  for(let i=0;i<10;i++){const msg=checkinLine(10,"",i);expect(checkinLine(10,msg,i)).not.toBe(msg)}
 });
 it("merges new mobile turns without losing the PC or replaying old lines",()=>{
  const one={id:"conv-1",content:"a",role:"assistant" as const,timestamp:2,origin:"mobile"};
  const two={...one,id:"conv-2",timestamp:3};
  expect(phoneTail([one],[one,two,{...two,origin:"desktop"}],1)).toEqual([two]);
  expect(phoneTail([],[one,two],3)).toEqual([two]);
 });
});
