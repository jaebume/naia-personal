import {describe,expect,it} from "vitest";
import {checkinLine,checkinPlan,phoneTail} from "../checkin";
import {toSpeechProfileCommandInput} from "../proactive-speech-settings";
const c={proactiveSpeechProfile:"personal_checkin" as const,proactiveSpeechPermitted:true,proactiveSpeechTimezone:"Asia/Seoul"};
const now=Date.parse("2026-12-26T10:00:00+09:00");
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
