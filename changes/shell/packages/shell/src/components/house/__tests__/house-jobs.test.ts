import {describe,it,expect} from "vitest";
import {badge,elapsed,hideFinished,mergeHistory,receive,retainJobs,workStatus,type Job} from "../house-jobs";
import {conversationPartner,nextIdea,suggestion} from "../HouseIdeas";

it("UC-HOUSE pairs a speaker with a different current seat, wrapping at the end",()=>{
	expect(conversationPartner(["A","B","C"],"B")).toBe("C");
	expect(conversationPartner(["A","B"],"B")).toBe("A");
	for(const seats of [[],["A"],["A","A"],["B","C"]])
		expect(conversationPartner(seats,"A")).toBeUndefined();
});

const job=(state:Job["state"]="running",id="A",who=id):Job=>({
	id,who,task:"모바일 디자인",start:1000,model:"configured",provider:"local",answer:"",phase:"",state,
	...(state==="running"?{}:{end:2000})
});
describe("UC-HOUSE per-worker lifecycle",()=>{
	it("keeps edit evidence and tool failures separate from a finished text reply",()=>{
		const step=(j:Job,label:string,state:string)=>receive(j,{
			type:"log_entry",requestId:"A",level:"task",timestamp:"",message:JSON.stringify({label,state}),
		},1100);
		const finish=(j:Job)=>receive(j,{type:"finish",requestId:"A"},2000);
		const start:Job={...job(),evidence:"answer",requested:"claude-code-cli:claude-sonnet-5",project:true};
		expect(workStatus(finish(start))).toBe("답변 완료");
		expect(finish(step(start,"Windows 작업 연결 실패","failed")).state).toBe("failed");
		const edited=step(start,"파일 수정","done");
		expect(workStatus(finish(edited))).toBe("파일 수정");
		for(const mixed of [
			step(step(start,"파일 수정","failed"),"파일 수정","done"),
			step(edited,"테스트","failed"),
		]){
			const restored=mergeHistory([],[finish(step(mixed,"소스 분석","done"))])[0];
			expect(restored.project).toBe(true);
			expect(restored.requested).toBe(start.requested);
			expect(workStatus(restored)).toBe("파일 수정 · 일부 오류");
		}
	});
	it("does not cut a surrogate pair or append more text after the answer limit",()=>{
		const first=receive(job(),{type:"text",requestId:"A",text:"답".repeat(127999)},1500);
		const part=receive(first,{type:"text",requestId:"A",text:"🌙끝"},1700);
		expect(part.answer.length).toBe(127999);
		expect(part.truncated).toBe(true);
		expect(receive(part,{type:"text",requestId:"A",text:"X"},1800)).toBe(part);
		const done=receive(part,{type:"finish",requestId:"A"},2000);
		expect(done.state).toBe("done");
		expect(nextIdea([done],["A"],182000,new Set())).toBeUndefined();
		expect(mergeHistory([],[done])[0].truncated).toBe(true);
		for(const message of ["cancelled","error"]){
			const failed=receive(part,{type:"error",requestId:"A",message},2100);
			expect(mergeHistory([],[failed])[0].truncated).toBe(true);
		}
	});
	it("distinguishes a full exact fit, split emoji and ambiguous older records",()=>{
		const exact=receive(job(),{type:"text",requestId:"A",text:"답".repeat(127998)+"🌙"},1500);
		const done=receive(exact,{type:"finish",requestId:"A"},2000);
		const restored=mergeHistory([],[done])[0];
		expect(restored.truncated).toBe(false);
		expect(restored.answer.endsWith("🌙")).toBe(true);
		expect(nextIdea([restored],["A"],182000,new Set())).toBe(restored);
		const old=mergeHistory([],[{...done,truncated:undefined}])[0];
		expect(old.truncated).toBe("unknown");
		expect(nextIdea([old],["A"],182000,new Set())).toBeUndefined();
		const split=receive(job(),{type:"text",requestId:"A",text:"답".repeat(127999)+"\ud83c"},1200);
		const clipped=receive(split,{type:"text",requestId:"A",text:"\udf19"},1600);
		expect(clipped.answer.length).toBe(127999);
		expect(clipped.truncated).toBe(true);
	});
	it("restores the original question policy, defaulting old entries to tool-free questions",()=>{
		const common={...job("failed","B"),askOnly:true};
		const individual={...job("stopped","C"),askOnly:false};
		const rows=mergeHistory([],[job("failed","A"),common,individual]);
		expect(rows.map(j=>j.askOnly)).toEqual([true,true,false]);
	});
	it("merges a retry without replaying approvals, duplicates or unfinished disk rows",()=>{
		const fresh={...job("done","A"),answer:"latest",end:3000};
		const old={...job("done","B"),approval:{id:"test",name:"test",description:"test"}};
		const rows=mergeHistory([fresh],[job("done","A"),old,old,job("running","C"),null,{state:"done"}]);
		expect(rows.map(j=>j.id)).toEqual(["A","B"]);
		expect(rows[0].answer).toBe("latest");
		expect(rows[1].approval).toBeUndefined();
	});
	it("keeps active work through 124 shorter jobs and preserves the latest completion",()=>{
		const long=job("running","long");
		const others=Array.from({length:124},(_,i)=>({...job("done",String(i)),end:i+2000}));
		const kept=retainJobs([...others,long]);
		expect(kept).toHaveLength(121);
		expect(kept[0]).toBe(long);
		const finished=receive(long,{type:"finish",requestId:"long"},9000);
		const past=retainJobs([...kept.slice(1),finished]);
		expect(past).toHaveLength(120);
		expect(past[0]).toBe(finished);
		expect(past.at(-1)?.id).toBe("5");
	});
	it("expires at 180 seconds without deleting the record",()=>{
		const j=job("done");
		expect(badge(j,181999)).toBe(true);
		expect(badge(j,182000)).toBe(false);
		expect(j.task).toBe("모바일 디자인");
		expect(badge(job(),9999999)).toBe(true);
	});
	it("immediately retires completions when three jobs are still active; does not restore them later",()=>{
		const list=[job("done"),job("running","B"),job("running","C"),job("running","D")];
		expect(badge(hideFinished(list.slice(0,3))[0],3000)).toBe(true);
		const many=hideFinished(list);
		expect(badge(many[0],3000)).toBe(false);
		expect(badge(hideFinished(many.slice(0,2))[0],5000)).toBe(false);
	});
	it("retains the reported model rather than the usage estimate",()=>{
		const j=receive(job(),{type:"log_entry",level:"avatar",message:JSON.stringify({source:"reported",model:"model-real",provider:"codex"}),requestId:"A",timestamp:""},2000);
		expect(receive(j,{type:"usage",model:"estimate",inputTokens:1,outputTokens:2,cost:0,requestId:"A"},3000).model).toBe("model-real");
	});
	it("isolates outputs and never exposes thinking",()=>{
		const a=job();
		expect(receive(a,{type:"text",text:"other",requestId:"B"},2)).toBe(a);
		expect(receive(a,{type:"thinking",text:"thought",requestId:"A"},3).answer).toBe("");
		const j=receive(a,{type:"error",message:"cancelled",requestId:"A"},4);
		expect(j.state).toBe("stopped");
		expect(receive(j,{type:"finish",requestId:"A"},5)).toBe(j);
	});
	it("formats elapsed time across hours",()=>{
		expect([elapsed(-1),elapsed(342000),elapsed(3661000)]).toEqual(["00:00","05:42","01:01:01"]);
	});
	it("only suggests the latest unattended job after three minutes",()=>{
		const j={...job("done"),answer:"완료한 답변"};
		expect(nextIdea([j],["A"],181999,new Set())).toBeUndefined();
		expect(nextIdea([j],["A"],182000,new Set())).toBe(j);
		expect(nextIdea([j],["A"],182000,new Set(["A"]))).toBeUndefined();
		expect(nextIdea([job("stopped","B","A"),j],["A"],182000,new Set())).toBeUndefined();
		expect(nextIdea([j],["A"],8*86400000,new Set())).toBeUndefined();
		expect(nextIdea([j],["B"],182000,new Set())).toBeUndefined();
	});
	it("does not describe failed, empty, invalid or superseded results as complete",()=>{
		const older={...job("done","old","A"),answer:"이전 답변"};
		const completed={...job("done"),answer:"결과"};
		for(const latest of [
			{...completed,state:"failed" as const},job("running"),job("stopped"),
			{...completed,answer:"  "},{...completed,task:" "},{...completed,start:2100},
		]){
			expect(nextIdea([latest,older],["A"],182000,new Set())).toBeUndefined();
		}
	});
	it("groups a simultaneous common question but permits a new assignment with the same words",()=>{
		const a={...job("done"),askOnly:true,answer:"첫 답변"};
		const b={...a,who:"B",id:"B",answer:"둘째 답변",end:3000};
		const later={...b,id:"C",start:4000,end:5000};
		expect(nextIdea([b,a],["A","B"],200000,new Set(["B"]))).toBeUndefined();
		expect(nextIdea([later,b,a],["B","A"],200000,new Set(["B"]))).toBe(later);
	});
	it("does not confuse editing or collecting with furnishing the house",()=>{
		for(const task of ["이미지 편집","결과 수집","문서에 추가할 자료집"]){
			expect(suggestion({...job("done"),task})).not.toMatch(/집 꾸미기|달밤/);
		}
		expect(suggestion({...job("done"),task:"나이아의 집에 조명 추가"})).toContain("달밤");
	});
	it("does not re-offer the same topic through an earlier avatar after a new request",()=>{
		const a={...job("done"),answer:"첫 결과"};
		const b={...a,who:"B",id:"B",start:3100,end:4100,task:"휴대폰 대화 확인"};
		const done=new Set(["B"]);
		expect(nextIdea([b,a],["A","B"],200000,done)).toBeUndefined();
		expect(nextIdea([b,a],["A"],200000,done)).toBeUndefined();
		expect(nextIdea([{...b,state:"failed"},a],["A","B"],200000,new Set())).toBeUndefined();
		expect(nextIdea([{...b,start:a.start},a],["A","B"],200000,done)).toBeUndefined();
		// A result with its own actionable topic still merits a follow-up.
		const separate={...a,task:"녹음 결과 확인"};
		expect(nextIdea([b,separate],["A","B"],200000,done)).toBe(separate);
	});
	it("does not assume there were no later instructions",()=>{
		const a={...job("done"),task:"다음 일정 정리",answer:"결과"};
		const b={...job("done","B"),start:3000,end:4000,answer:"다른 결과"};
		expect(suggestion(a)).not.toContain("새 지시가 없");
		expect(nextIdea([b,a],["A","B"],200000,new Set(["B"]))).toBeUndefined();
	});
	it("varies fixed suggestions for fresh assignments, counting a group only once",()=>{
		const a={...job("done"),task:"모바일 private-task",answer:"private-result",askOnly:true};
		const b={...a,id:"B",who:"B"};
		const fresh={...a,id:"C",start:5000,end:6000};
		const seen=new Set(["A","B"]);
		expect(nextIdea([fresh,a,b],["A","B"],200000,seen)).toBe(fresh);
		expect(suggestion(fresh,[fresh,a,b],seen)).toMatch(/가로/);
		expect(suggestion(fresh,[fresh,a,b],seen)).not.toContain("private");
		expect(suggestion(fresh,[fresh,a,b],new Set())).toContain("키보드");
		expect(suggestion({...fresh,task:"백업 확인"},[a,b],seen)).toContain("복원");
	});
	it("never uses the user text or answer in speech",()=>{
		const j={...job("done"),task:"모바일 내용 hidden-code-1",answer:"hidden-code-2"};
		expect(suggestion(j)).toMatch(/키보드/);
		expect(suggestion(j)).not.toContain("hidden-code");
		expect(suggestion(job("failed"))).toContain("다시 실행하기 전에");
	});
});
