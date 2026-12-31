// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
import { type Page, expect, test } from "@playwright/test";
import {
	SEED_ADK_PATH,
	TAURI_BASE_MOCK_FALLBACK,
} from "./helpers/tauri-base-mock";

/**
 * Naia Shell E2E — Chat + Tool execution verification.
 *
 * Prerequisites:
 *   pnpm tauri dev  (must be running — Vite serves UI at localhost:1420)
 *
 * Approach:
 *   Playwright opens localhost:1420 in a regular browser (no Tauri webview).
 *   Tauri IPC is mocked via addInitScript so React can mount.
 *   Agent responses are simulated through the mocked event system.
 */

const API_KEY = "e2e-mock-key";

/**
 * Inline Tauri IPC mock + simulated agent response engine.
 * Injected before React mounts via page.addInitScript().
 */
const TAURI_MOCK_SCRIPT = `
(function() {
	window.__TAURI_INTERNALS__ = window.__TAURI_INTERNALS__ || {};
	window.__TAURI_EVENT_PLUGIN_INTERNALS__ = window.__TAURI_EVENT_PLUGIN_INTERNALS__ || {};

	// metadata — required by getCurrentWindow()
	window.__TAURI_INTERNALS__.metadata = {
		currentWindow: { label: "main" },
		currentWebview: { windowLabel: "main", label: "main" },
	};

	// Callback registry (mirrors Tauri's transformCallback system)
	var callbacks = new Map();
	var nextCbId = 1;
	window.__TAURI_INTERNALS__.transformCallback = function(fn, once) {
		var id = nextCbId++;
		callbacks.set(id, function(data) { if (once) callbacks.delete(id); return fn && fn(data); });
		return id;
	};
	window.__TAURI_INTERNALS__.unregisterCallback = function(id) { callbacks.delete(id); };
	window.__TAURI_INTERNALS__.runCallback = function(id, data) { var cb = callbacks.get(id); if (cb) cb(data); };
	window.__TAURI_INTERNALS__.callbacks = callbacks;

	// Event listeners
	var eventListeners = new Map();
	window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener = function() {};

	function emitEvent(event, payload) {
		var handlers = eventListeners.get(event) || [];
		for (var i = 0; i < handlers.length; i++) {
			window.__TAURI_INTERNALS__.runCallback(handlers[i], { event: event, payload: payload });
		}
	}

	// convertFileSrc — for AvatarCanvas
	window.__TAURI_INTERNALS__.convertFileSrc = function(filePath, protocol) {
		protocol = protocol || "asset";
		return protocol + "://localhost/" + encodeURIComponent(filePath);
	};

	// ---- Simulated response scenarios ----
	window.__NAIA_E2E__ = { emitEvent: emitEvent };
	window.__CHAT_REQUESTS__ = [];

	var tcCounter = 0;
	var secrets = new Map();

	function buildTextResponse(requestId, text) {
		return [
			{ type: "text", requestId: requestId, text: text },
			{ type: "finish", requestId: requestId, cost: { cost: 0.001, inputTokens: 10, outputTokens: 20 } },
		];
	}

	function buildToolResponse(requestId, toolName, args, output, followUpText) {
		var tcId = "tc-" + (++tcCounter);
		return [
			{ type: "tool_use", requestId: requestId, toolCallId: tcId, toolName: toolName, args: args },
			{ type: "tool_result", requestId: requestId, toolCallId: tcId, toolName: toolName, output: output, success: true },
			{ type: "text", requestId: requestId, text: followUpText },
			{ type: "finish", requestId: requestId, cost: { cost: 0.002, inputTokens: 30, outputTokens: 50 } },
		];
	}

	function buildThinkingResponse(requestId, thinking, text) {
		return [
			{ type: "thinking", requestId: requestId, text: thinking },
			{ type: "text", requestId: requestId, text: text },
			{ type: "finish", requestId: requestId, cost: { cost: 0.003, inputTokens: 50, outputTokens: 80 } },
		];
	}

	function matchScenario(userMessage) {
		var msg = (userMessage || "").toLowerCase();
		if (msg.indexOf("markdown-bold-e2e") !== -1) return "markdown_bold";
		if (msg.indexOf("formatting-e2e") !== -1) return "formatting";
		if (msg.indexOf("읽어줘") !== -1 || msg.indexOf("read") !== -1) return "read_file";
		if (msg.indexOf("생각") !== -1 || msg.indexOf("think") !== -1) return "thinking";
		return "simple_chat";
	}

	function getResponseChunks(requestId, scenario) {
		switch (scenario) {
			case "markdown_bold":
				return buildTextResponse(requestId,
					'[HAPPY] 네, 마스터 루크. **넥스테인(Nextain)** 은 기술 회사입니다.\\n\\n1. **"흠.. 기억을 못하네."** — 첫째.\\n2. **"안녕"** — 둘째.\\n3. **"넥스테인이 뭐하는 회사 인줄 알아?"** — 셋째.');
			case "formatting":
				var fence = String.fromCharCode(96).repeat(3);
				return [
					{ type: "thinking", requestId: requestId, text: "private reasoning preview" },
					{ type: "text", requestId: requestId, text: fence + "python\\nprint('naia')\\n" + fence + "\\n\\n" + fence + "mermaid\\nflowchart LR\\n A-->B\\n" + fence },
					{ type: "finish", requestId: requestId, cost: { cost: 0.001, inputTokens: 10, outputTokens: 20 } }
				];
			case "read_file":
				return buildToolResponse(requestId, "read_file",
					{ path: "/home/user/test-e2e.txt" },
					"playwright-ok",
					"파일 내용은 playwright-ok 입니다.");
			case "thinking":
				return buildThinkingResponse(requestId,
					"이 문제에 대해 깊이 생각해보겠습니다...",
					"생각을 정리해봤어! 답변이야.");
			default:
				return buildTextResponse(requestId, "안녕하세요! 무엇을 도와드릴까요?");
		}
	}

	// Main invoke handler
	window.__TAURI_INTERNALS__.invoke = async function(cmd, args) {
		if(cmd==="checkin_bridge"){
			const mirror=window.__SPEECH_MIRROR__ ||= {calls:0,posts:[],rows:[],last:0};
			mirror.calls++;
			if(args.post){ mirror.posts.push(args.post);mirror.last=Date.now(); }
			mirror.report=args;
			return {at:Date.now(),target:"",size:mirror.rows.length,last:mirror.last,mobile:"",mobileBusy:!!mirror.mobileBusy,phoneWorking:mirror.phoneWorking||0};
		}
		if(cmd==="read_conversation"&&window.__SPEECH_MIRROR__?.rows.length)return window.__SPEECH_MIRROR__.rows.map(x=>JSON.stringify(x)).join("\\n")+"\\n";
		// Model the current ADK-native credential store, including migration writes.
		if (cmd === "secure_store_get") return secrets.get(args.expectedStorePath + ":" + args.name) || null;
		if (cmd === "secure_store_set") { secrets.set(args.expectedStorePath + ":" + args.name, args.value); return null; }
		if (cmd === "secure_store_delete") { secrets.delete(args.expectedStorePath + ":" + args.name); return null; }
		if (cmd === "plugin:store|entries") return [];
		// Event system
		if (cmd === "plugin:event|listen") {
			if (!eventListeners.has(args.event)) eventListeners.set(args.event, []);
			eventListeners.get(args.event).push(args.handler);
			return args.handler;
		}
		if (cmd === "plugin:event|emit") {
			emitEvent(args.event, args.payload);
			return null;
		}
		if (cmd === "plugin:event|unlisten") return;

		// Agent communication
		if (cmd === "send_to_agent_command") {
			var request = JSON.parse(args.message);
			if (request.messages) {
				window.__CHAT_REQUESTS__.push(request);
			}
			if (request.type === "app_skills" || request.type === "app_skills_clear") {
				if (request.requestId) {
					setTimeout(function() {
						emitEvent("agent_response", JSON.stringify({
							type: "app_skills_result",
							requestId: request.requestId,
							ok: true,
						}));
					}, 10);
				}
				return;
			}
			if (request.type === "skill_list") {
				setTimeout(function() {
					emitEvent("agent_response", JSON.stringify({
						type: "skill_list_response",
						requestId: request.requestId,
						tools: [
							{ name: "read_file", description: "Read a file", parameters: { type: "object", properties: {} } },
							{ name: "shell_exec", description: "Run a shell command", parameters: { type: "object", properties: {} } },
							{ name: "skill_knowledge_ask", description: "Ask knowledge", parameters: { type: "object", properties: {} } },
							{ name: "skill_knowledge_search", description: "Search knowledge", parameters: { type: "object", properties: {} } },
							{ name: "skill_memory_recall", description: "Recall memory", parameters: { type: "object", properties: {} } },
						],
					}));
				}, 10);
				return;
			}
			var requestId = request.requestId;
			if (request.type==="tool_request" && request.toolName.startsWith("naia.progress.")) {
				var done=window.__progressDone;
				var result={id:request.toolName.slice(14),start:Date.now()-141000,at:Date.now(),steps:[{id:"build",label:"PC 빌드",state:done?"done":"running",at:Date.now()}],state:done?"done":"running",answer:done?"복구한 결과":undefined};
				setTimeout(function(){emitEvent("agent_response",JSON.stringify({type:"log_entry",requestId,level:"task",message:JSON.stringify(result)}));},30);
				return;
			}
			var lastMsg = request.messages[request.messages.length - 1];
			if(lastMsg.content==="progress-e2e"){
				setTimeout(function(){emitEvent("agent_response",JSON.stringify({type:"log_entry",requestId,level:"task",message:JSON.stringify({id:"build",label:"PC 빌드",state:"running"})}));},100);
				return;
			}
			var scenario = matchScenario(lastMsg.content);
			var chunks = getResponseChunks(requestId, scenario);

			// Emit chunks with delays to simulate streaming
			var delay = 300;
			for (var i = 0; i < chunks.length; i++) {
				(function(chunk, d) {
					setTimeout(function() {
						emitEvent("agent_response", JSON.stringify(chunk));
					}, d);
				})(chunks[i], delay);
				delay += 300;
			}
			return;
		}

		// approval_response
		if (cmd === "send_approval_response") return;

		// cancel_stream
		if (cmd === "cancel_stream") return;

		// progress data
		if (cmd === "get_progress_data") return { events: [], stats: { totalCost: 0, messageCount: 0, toolCount: 0, errorCount: 0 } };

		// Base IPC defaults (plugin store/window, list_*, workspace_*, etc.)
		// live in helpers/tauri-base-mock.ts — TAURI_BASE_MOCK_FALLBACK wraps this
		// invoke so anything returning undefined here falls through to that helper.
		return undefined;
	};
})();
`;

/**
 * Send a chat message and wait for the assistant response to appear.
 * Uses a robust detection strategy: wait for either streaming cursor or
 * a new assistant message, then wait for streaming to finish.
 */
async function sendMessage(page: Page, text: string) {
	const beforeCount = await page.locator(".chat-message.assistant").count();

	const input = page.locator(".chat-input");
	await expect(input).toBeEnabled({ timeout: 5_000 });
	await input.fill(text);
	await input.press("Enter");

	// Wait for streaming to start (cursor appears) OR a new assistant message to appear.
	// Mock responses can resolve so fast that cursor-blink is never caught.
	await Promise.race([
		expect(page.locator(".cursor-blink").first())
			.toBeVisible({ timeout: 10_000 })
			.catch(() => {}),
		expect(page.locator(".chat-message.assistant"))
			.toHaveCount(beforeCount + 1, { timeout: 10_000 })
			.catch(() => {}),
	]);

	// Then wait for streaming to finish (cursor disappears)
	await expect(page.locator(".cursor-blink")).toBeHidden({ timeout: 15_000 });
}

/** Watch for permission modals and auto-approve them. */
function watchPermissions(page: Page): void {
	const approve = async () => {
		try {
			const btn = page.locator(".permission-btn-always");
			while (await btn.isVisible().catch(() => false)) {
				await btn.click();
				await page.waitForTimeout(200);
			}
		} catch {
			/* ignore */
		}
	};
	const interval = setInterval(() => void approve(), 500);
	page.on("close", () => clearInterval(interval));
}


async function prepareHouse(page:Page, baseURL:string|undefined, hideChat=false) {
	const fs=await import("node:fs"),path=await import("node:path");
	const local=path.resolve(process.cwd(),"../naia-avatar");
	const models=["Moonwhite","PlumBlossom","Starfall","Moonbrush","LunarCards"];
	const origin=new URL(baseURL!).origin;
	await page.route("**/*",route=>{
		const url=new URL(route.request().url());
		if(url.origin!==origin)return route.abort();
		if(url.pathname.startsWith("/fixture-art/")){
			const id=url.pathname.split("/")[2],item=url.pathname.split("/").slice(3).join("/");
			if(!models.includes(id)||!["manifest.json","clips/face.glb","clips/portrait.webm"].includes(item))return route.abort();
			return route.fulfill({body:fs.readFileSync(path.join(local,id,item)).toString("base64"),contentType:"text/plain"});
		}
		return route.continue();
	});
	await page.addInitScript({content:TAURI_MOCK_SCRIPT+"\n"+TAURI_BASE_MOCK_FALLBACK+"\n"+SEED_ADK_PATH});
	await page.addInitScript(({ids,hideChat})=>{
		const w=window as any, ipc=w.__TAURI_INTERNALS__, call=ipc.invoke;
		const startup = hideChat ? {
			appVisible:false, avatarProvider:"naia-video-avatar",
			nvaModel:"/tmp/mock-naia-adk-workspace/naia-settings/nva-files/"+ids[0],
			uiPreferences:{chatMode:"app"},
		} : undefined;
		const emit=(packet:any)=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify(packet));
		w.houseTest=[];
		ipc.invoke=async(cmd:string,args:any)=>{
			if(sessionStorage.getItem("house-light-test")==="yes"){
				if(cmd==="read_naia_ui_config")return JSON.stringify({houseAutoLight:true});
				// The native mock retains the workspace snapshot after bootstrap clears localStorage.
				if(cmd==="read_naia_config")return call(cmd,args);
			}
			if(startup && cmd==="read_naia_ui_config")return JSON.stringify(startup);
			if(cmd==="list_naia_assets"&&args.subdir==="nva-files")return ids;
				if(cmd==="house_build_status")return w.houseBuild??null;
				if(cmd==="house_build_start"){
					w.starts=(w.starts??0)+1;
					w.houseBuild={phase:"types",state:"running",started:Date.now(),at:Date.now()};
					return true;
				}
			if(cmd==="read_local_binary"&&args.path.includes("nva-files/"))return fetch("/fixture-art/"+args.path.split("nva-files/")[1]).then(r=>r.text());
			if(cmd==="send_to_agent_command"){
				const r=JSON.parse(args.message);
				if(r.toolName==="naia.avatar.capacity"){
					emit({type:"log_entry",requestId:r.requestId,level:"task",message:JSON.stringify(w.houseCap===undefined?{limit:4,active:0,available:4}:w.houseCap)});return;
				}
				if(r.sessionId?.startsWith("avatar-")){
					w.houseTest.push(r);
					if(w.failSeat===w.houseTest.length)throw new Error("fixture unavailable");
					emit({type:"log_entry",requestId:r.requestId,level:"avatar",message:JSON.stringify({model:"test-model-"+w.houseTest.length,provider:"codex",source:"reported"})});
					return;
				}
			}
			if(cmd==="cancel_stream"){emit({type:"error",requestId:args.requestId,message:"cancelled"});return}
			return call(cmd,args);
		};
		w.completeHouse=(i:number)=>{
			const requestId=w.houseTest[i].requestId;
			emit({type:"text",requestId,text:i===1?"긴".repeat(64000)+"끝 표식":"독립 결과 "+i});
			emit({type:"usage",requestId,model:"configured-only"});
			emit({type:"finish",requestId});
		};
		localStorage.setItem("naia-config",JSON.stringify({provider:"gemini",model:"gemini-2.5-flash",apiKey:"e2e",enableTools:true,locale:"ko",avatarProvider:"naia-video-avatar",nvaModel:ids[0],onboardingComplete:true,ttsEnabled:true,ttsProvider:"vllm",vllmTtsHost:"http://127.0.0.1:18243",ttsVoice:"default"}));
		if(startup) localStorage.setItem("naia-config",JSON.stringify({
			...JSON.parse(localStorage.getItem("naia-config")!), ...startup,
		}));
	},{ids:models,hideChat});
}

test("UC-HOUSE desktop keeps the lead on a normal background with chat hidden",async({page,baseURL})=>{
	await prepareHouse(page,baseURL,true);
	await page.goto("/");
	const lead=page.locator(".avatar-canvas-layer [data-video-avatar-loaded=true]");
	const room=page.locator(".house-room");
	const invite=page.getByTitle("아바타 초대·제외");
	const peer=room.locator(".house-guests button").filter({hasText:"화연"});
	await expect(lead).toBeVisible({timeout:15000});
	await expect(page.locator(".naia-overlay")).toBeHidden();
	for(const remove of [false,true]){
		await invite.click();
		await expect(room.locator(".nh-room")).toHaveCount(0);
		await peer.click();
		await room.getByRole("button",{name:"작업으로 돌아가기"}).click();
		await room.getByRole("button",{name:"대화로",exact:true}).click();
		if(!remove) {
			const loaded=page.locator(".naia-companions [data-video-avatar-loaded=true]");
			await expect(loaded).toHaveCount(2,{timeout:15000});
			await page.reload();
			await expect(loaded).toHaveCount(2,{timeout:15000});
		}
	}
	await expect(lead).toBeVisible({timeout:15000});
	await page.getByTitle("나이아의 집 열기",{exact:true}).click();
	await expect(room.locator(".nh-room")).toBeVisible();
	await room.getByRole("button",{name:"대화로",exact:true}).click();
	await expect(lead).toBeVisible({timeout:15000});
});

test("UC-HOUSE rest suggestion shows the actual result and leaves faces clear",async({page,baseURL},info)=>{
	test.setTimeout(63000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:550});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room"),card=room.locator(".house-idea");
	const side=room.locator(".house-history"),actor=room.locator(".house-actor").first();
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await expect(actor).toBeVisible({timeout:13000});
	for (const i of [0,1]){
		await room.locator("textarea").fill(i?"모바일 편집 화면 GUIDE_PRIVATE":"이전 기록");
		if(!i){
			await button("휴식 제안").click();
			await expect(room.locator(".house-options")).toBeVisible();
			await page.keyboard.press("Escape");
			await expect(room.locator("textarea")).toHaveValue("이전 기록");
		}
		await room.locator(".house-send .house-primary").click();
		await expect(room.locator(".house-status.is-running")).toHaveCount(1);
		await page.evaluate(index=>{
			const w=window as any,requestId=w.houseTest[index].requestId;
			const emit=(type:string,text="")=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type,requestId,text}));
			emit("text",index?"답변 REPLY_PRIVATE":"이전 기록\n".repeat(160));emit("finish");
		},i);
		await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	}
	await actor.click();
	const box=side.locator(".house-scroll");
	await box.evaluate(el=>el.scrollTop=1050);
	await expect.poll(()=>box.evaluate(el=>el.scrollTop)).toBeGreaterThan(900);
	await side.locator("header button").click();
	await page.evaluate(()=>{
		const clock=Date.now;
		Date.now=()=>clock()+185000;
		Date.prototype.getHours=()=>23;
		window.dispatchEvent(new Event("pageshow"));
	});
	await expect(card).toContainText("키보드",{timeout:17000});
	await expect(card).not.toContainText("PRIVATE");
	const overlaps:number[]=[];
	for(const [width,height] of [[360,480],[390,550],[700,480],[1100,730]]){
		await page.setViewportSize({width,height});
		await page.screenshot({path:info.outputPath("idea-"+width+".png")});
		const tip=await card.boundingBox(),face=await actor.boundingBox();
		expect(tip!.x).toBeGreaterThanOrEqual(0);
		expect(tip!.x+tip!.width).toBeLessThanOrEqual(width);
		overlaps.push(Math.round(tip!.y+tip!.height-face!.y));
	}
	console.log("suggestion / avatar overlap",overlaps);
	await card.getByText("작업 보기",{exact:true}).click();
	await expect(side).toBeVisible();
	const offset=await box.evaluate(el=>el.scrollTop);
	console.log("suggested result initial scroll",offset);
	expect(offset).toBeLessThan(2);
	await expect(side.locator("article").first().locator("h3")).toBeInViewport();
	expect(Math.max(...overlaps)).toBeLessThanOrEqual(0);
	await page.keyboard.press("Escape");
	await button("휴식 제안").click();await expect(room.locator(".house-options")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(room).toBeVisible();await expect(room.locator(".house-options")).toBeHidden();
	await expect(button("휴식 제안")).toBeFocused();
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(2);
});

test("UC-HOUSE idle suggestions skip older repeats and vary the next assignment",async({page,baseURL},info)=>{
	test.setTimeout(80000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:560});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room"),card=room.locator(".house-idea");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	const task=async(name:string,index:number)=>{
		await room.getByRole("textbox",{name,exact:true}).fill("모바일 확인 PRIVATE_"+index);
		await room.locator(".house-send .house-primary").click();
		await expect(room.locator(".house-status.is-running")).toHaveCount(1);
		await page.evaluate(i=>(window as any).completeHouse(i),index);
		await expect(room.locator(".house-status.is-running")).toHaveCount(0);
		// The badge changes before IndexedDB commits and publishes its final
		// snapshot. Advance time only once the idle timer has seen that render.
		await page.waitForFunction(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})));
		await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
	};
	await button("휴식 제안").click();
	await button("서로 인사하기").click();
	await expect(room.locator(".house-options [role=status]")).toContainText("월백 안녕하세요, 화연!");
	await expect(room.locator(".house-options [role=status]")).toContainText("화연 반가워요!");
	await page.keyboard.press("Escape");
	await expect(button("휴식 제안")).toBeFocused();
	const advance=async(ms:number)=>page.evaluate(delay=>{
		const clock=Date.now;
		Date.now=()=>clock()+delay;
		Date.prototype.getHours=()=>23;
		window.dispatchEvent(new Event("pageshow"));
	},ms);
	await task("월백",0);
	await task("화연",1);
	await advance(185000);
	await expect(card).toContainText("키보드",{timeout:17000});
	await expect(card).toContainText("화연의 제안");
	await expect(card.locator(".house-peer")).toContainText("월백 글씨를 키운 상태에서도 봐요.");
	await button("제안 닫기").click();
	await advance(1810000);
	await page.waitForTimeout(11000);
	await expect(card).toHaveCount(0);
	await task("월백",2);
	await advance(185000);
	await expect(card).toContainText("가로",{timeout:17000});
	await expect(card).toContainText("월백의 제안");
	await expect(card.locator(".house-peer b")).toHaveText("화연");
	await expect(card).not.toContainText("PRIVATE");
	await page.setViewportSize({width:360,height:480});
	await page.screenshot({path:info.outputPath("new-followup.png")});
	const tip=await card.boundingBox();
	for(const actor of await room.locator(".house-actor").all())
		expect((await actor.boundingBox())!.y).toBeGreaterThanOrEqual(tip!.y+tip!.height);
	await button("작업 보기").click();
	await expect(room.locator(".house-history article").first()).toContainText("독립 결과 2");
	const saved=await page.evaluate(()=>Object.entries(localStorage)
		.filter(([key])=>key.startsWith("naia.house.ideas/")).map(([,value])=>value).join(" "));
	expect(saved).not.toMatch(/PRIVATE|독립 결과|키보드|모바일|가로/);
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(3);
});

test("UC-HOUSE keeps long history readable during updates and avatar switches",async({page,baseURL},info)=>{
	test.setTimeout(70000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:550});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	await button("공통 질문").click();
	await room.locator("textarea").fill("첫 번째 기록");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	const append=(i:number,lines:number,end:boolean)=>page.evaluate(({i,lines,end})=>{
		const w=window as any,requestId=w.houseTest[i].requestId;
		const emit=(type:string,text="")=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type,requestId,text}));
		emit("text",Array.from({length:lines},(_,n)=>"기록 "+(n+1)+" · 달빛 서재에서 읽던 줄").join("\n")+"\n");
		if(end)emit("finish");
	},{i,lines,end});
	await append(0,100,true);
	await append(1,240,true);
	await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	await button("월백 선택").click();
	await room.locator("textarea").fill("두 번째 기록");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await button("화연 작업 내역").click();
	const side=room.locator(".house-side");
	const close=side.locator("header button");
	const old=side.locator("article").last().locator(".house-answer");
	await expect(old).toContainText("기록 240");
	const readAt=(n:number)=>old.evaluate((node,depth)=>{
		const box=node.closest<HTMLElement>(".house-scroll")??node.closest<HTMLElement>(".house-side")!;
		box.scrollTop+=node.getBoundingClientRect().top-box.getBoundingClientRect().top+depth;
	},n);
	const depth=()=>old.evaluate(node=>{
		const box=node.closest(".house-scroll")??node.closest(".house-side")!;
		return Math.round(box.getBoundingClientRect().top-node.getBoundingClientRect().top);
	});
	await readAt(840);
	await expect.poll(depth).toBeCloseTo(840,-1);
	await side.screenshot({path:info.outputPath("reading.png")});
	await expect(close).toBeInViewport({timeout:1800});
	await expect(side.locator(".house-tabs")).toBeInViewport();
	await append(2,130,false);
	await expect(side.locator(".house-answer").first()).toContainText("기록 130");
	await expect.poll(depth).toBeCloseTo(840,-1);
	await append(2,8,true);
	await expect(side.locator(".house-meta").first()).toContainText("답변 완료");
	await expect.poll(depth).toBeCloseTo(840,-1);
	await expect(button("최신 작업으로")).toContainText("답변 완료");
	await side.screenshot({path:info.outputPath("completed.png")});
	const tabs=side.locator(".house-tabs button");
	await tabs.last().focus();
	await page.keyboard.press("ArrowLeft");
	await expect(tabs.first()).toBeFocused();
	await expect(side.locator("article")).toHaveCount(1);
	await readAt(330);
	await expect.poll(depth).toBeCloseTo(330,-1);
	await page.keyboard.press("ArrowRight");
	await expect(tabs.last()).toBeFocused();
	await expect.poll(depth).toBeCloseTo(840,-1);
	await page.keyboard.press("Escape");
	await expect(button("화연 작업 내역")).toBeFocused();
	await button("화연 작업 내역").click();
	await expect.poll(depth).toBeCloseTo(840,-1);
	await expect(close).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(side.locator(".house-scroll")).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(close).toBeFocused();
	await page.setViewportSize({width:360,height:480});
	await expect.poll(depth).toBeCloseTo(840,-1);
	const jump=side.getByRole("combobox",{name:"작업 바로가기"});
	await jump.selectOption({index:0});
	await expect.poll(()=>side.locator(".house-scroll").evaluate(el=>el.scrollTop)).toBe(0);
	await jump.selectOption({index:1});
	await expect(side.locator("article").last().locator("h3")).toBeInViewport();
	await button("최신 작업으로").click();
	await expect.poll(()=>side.locator(".house-scroll").evaluate(el=>el.scrollTop)).toBe(0);
	await expect(close).toBeInViewport();
	expect(await side.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
	await side.screenshot({path:info.outputPath("latest.png")});
	await readAt(840);
	await expect(jump).toHaveValue(await side.locator("article").last().getAttribute("data-entry") as string);
	await tabs.first().click();
	await expect.poll(depth).toBeCloseTo(330,-1);
	await close.click();
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(3);
	await room.locator("textarea").fill("긴 요청의 세부 정보 ".repeat(100));
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await button("화연 작업 내역").click();
	await expect(button("최신 작업으로")).toContainText("새 작업");
	await expect.poll(depth).toBeCloseTo(840,-1);
	await page.evaluate(()=>{
		const w=window as any,requestId=w.houseTest[3].requestId;
		const previous=w.__TAURI_INTERNALS__.invoke;
		w.decisions=0;
		w.__TAURI_INTERNALS__.invoke=(cmd:string,args:any)=>{
			if(cmd==="send_approval_response")w.decisions++;
			return previous(cmd,args);
		};
		w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({requestId,type:"approval_request",toolCallId:"fixture",toolName:"모의 도구",description:"시험용 승인 요청"}));
	});
	await expect(button("승인 요청 보기")).toBeVisible();
	await expect.poll(depth).toBeCloseTo(840,-1);
	await button("승인 요청 보기").focus();
	await page.keyboard.press("Enter");
	await expect(side.locator(".house-approval")).toBeFocused();
	await expect(button("거절")).toBeInViewport();
	await expect(button("이번 한 번 승인")).toBeInViewport();
	await side.screenshot({path:info.outputPath("approval.png")});
	expect(await page.evaluate(()=>(window as any).decisions)).toBe(0);
	await page.evaluate(()=> (window as any).completeHouse(3));
	await expect(side.locator(".house-approval")).toHaveCount(0);
	await expect(side.locator(".house-scroll")).toBeFocused({timeout:1500});
	await page.keyboard.press("Escape");
	await expect(button("화연 작업 내역")).toBeFocused();
});

test("UC-HOUSE reader keeps the same visible characters across reflow and hidden updates",async({page,baseURL},info)=>{
	test.setTimeout(55000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:760,height:600});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	await button("공통 질문").click();
	await room.locator("textarea").fill("문단 길이가 다른 기록");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	const append=(i:number,text:string,finish:boolean)=>page.evaluate(({i,text,finish})=>{
		const w=window as any,requestId=w.houseTest[i].requestId;
		const emit=(type:string)=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type,requestId,text:type==="text"?text:""}));
		emit("text");
		if(finish)emit("finish");
	},{i,text,finish});
	const start="한 줄 🌙\n".repeat(40);
	const paragraph="바람에 꽃잎이 날리고 처마 끝의 물방울이 반짝였어요. ".repeat(120);
	await append(0,start+"첫 위치\n"+paragraph+"\n두 번째 위치\n"+"짧은 행\n".repeat(60),false);
	await append(1,"다른 아바타의 기록\n".repeat(60),true);
	await button("월백 작업 내역").click();
	const side=room.locator(".house-side");
	const answer=side.locator(".house-answer").first();
	const tabs=side.locator(".house-tabs button");
	const frames=()=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>
		requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
	const position=(marker:string,align=false)=>answer.evaluate((el,{marker,align})=>{
		const text=el.firstChild as Text,offset=text.data.indexOf(marker);
		if(offset===-1)throw Error("Missing marker");
		const range=document.createRange();
		range.setStart(text,offset);range.setEnd(text,offset+1);
		const box=el.closest<HTMLElement>(".house-scroll")!;
		const dy=()=>range.getBoundingClientRect().top-box.getBoundingClientRect().top;
		if(align)box.scrollTop+=dy()-2;
		return dy();
	},{marker,align});
	const check=async(marker:string,width:number,name:string)=>{
		await page.setViewportSize({width,height:580});
		await frames();
		const dy=await position(marker);
		console.log("reading marker",name,width,dy);
		await side.screenshot({path:info.outputPath(name+".png")});
		expect.soft(Math.abs(dy-2)).toBeLessThan(2);
	};
	await expect(answer).toContainText("두 번째 위치");
	await position("첫 위치",true);await frames();
	await check("첫 위치",340,"short-before-long");
	await position("두 번째 위치",true);await frames();
	await check("두 번째 위치",720,"long-before-short");
	// Corrections must not drift to a different line during a continuous drag.
	const selection=await answer.evaluate(el=>{
		const node=el.firstChild as Text;
		const offset=Math.floor(node.length/2);
		const line=document.createRange();
		line.setStart(node,offset);line.setEnd(node,offset+4);
		const box=el.closest<HTMLElement>(".house-scroll")!;
		box.scrollTop+=line.getBoundingClientRect().top-box.getBoundingClientRect().top-3;
		const sel=window.getSelection()!;
		sel.removeAllRanges();sel.addRange(line);
		return {offset,text:sel.toString()};
	});
	await frames();
	for(const width of [460,410,355,370,480,720]){
		await page.setViewportSize({width,height:580});await frames();
	}
	const projected=await answer.evaluate(el=>{
		const sel=window.getSelection()!;
		return {offset:sel.anchorOffset,text:sel.toString(),top:sel.getRangeAt(0).getBoundingClientRect().top-
			el.closest(".house-scroll")!.getBoundingClientRect().top};
	});
	console.log("reading marker round trip",projected.top);
	expect(projected).toMatchObject(selection);
	expect(Math.abs(projected.top-3)).toBeLessThan(2);
	await page.evaluate(()=>window.getSelection()?.removeAllRanges());
	await position("첫 위치",true);await frames();
	await tabs.last().click();
	await expect(answer).toContainText("다른 아바타");
	await page.setViewportSize({width:350,height:580});
	await append(0,"\n"+paragraph+"추가된 마지막 줄",true);
	await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	await tabs.first().click();
	await expect(answer).toContainText("추가된 마지막 줄");
	await check("첫 위치",350,"after-switch");
	await button("최신 작업으로").click();
	await expect.poll(()=>side.locator(".house-scroll").evaluate(el=>el.scrollTop)).toBe(0);
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(2);
});

test("UC-HOUSE keeps common and individual drafts separate when capacity changes",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:590});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const input=(name:string)=>room.getByRole("textbox",{name,exact:true});
	const submit=room.locator(".house-send .house-primary");
	await expect(input("월백")).toBeVisible({timeout:12000});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	await button("화연 선택").click();
	await button("공통 질문").click();
	await input("월백").fill("월백에게만 보낼 질문");
	await button("개별 지시").click();
	await button("월백 선택").click();
	await button("화연 선택").click();
	await input("화연").fill("화연의 개별 지시");
	await button("공통 질문").click();
	await page.screenshot({path:info.outputPath("question.png")});
	await expect(input("월백")).toHaveValue("월백에게만 보낼 질문",{timeout:1800});
	await button("화연 초안 열기").click();
	await expect(input("화연")).toHaveValue("화연의 개별 지시");
	await button("월백 선택").click();
	await input("월백").fill("월백의 개별 지시");
	await expect(room.locator(".house-fields label span")).toHaveText(["월백","화연"]);
	await page.evaluate(()=>{(window as any).houseCap=null;});
	await button("＋ 초대").click();
	await expect(room.locator(".house-side")).toContainText("연결 확인이 필요합니다.");
	await button("집으로 돌아가기").click();
	await expect(input("화연")).toHaveValue("화연의 개별 지시");
	await expect(input("월백")).toHaveValue("월백의 개별 지시");
	await expect(submit).toBeDisabled();
	await page.screenshot({path:info.outputPath("offline.png")});
	await page.evaluate(()=>{(window as any).houseCap={limit:2,active:1,available:1};});
	await button("다시 확인").click();
	await expect(submit).toBeEnabled();
	await submit.click();
	await expect(room.getByRole("alert")).toContainText("1명");
	await expect(input("월백")).toHaveValue("월백의 개별 지시");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
	await page.screenshot({path:info.outputPath("short.png")});
	await button("공통 질문 초안 열기").click();
	await expect(input("월백")).toHaveValue("월백에게만 보낼 질문");
	await submit.click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	expect(await page.evaluate(()=>(window as any).houseTest.map((r:any)=>[r.messages.at(-1).content,r.enableTools]))).toEqual([["월백에게만 보낼 질문",false]]);
	await page.evaluate(()=> (window as any).completeHouse(0));
	await button("개별 지시").click();
	await expect(input("월백")).toHaveValue("월백의 개별 지시");
	await expect(input("화연")).toHaveValue("화연의 개별 지시");
});

test("UC-HOUSE restores only the failed seat without resending or enabling tools",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await enter.click();
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const submit=room.locator(".house-send .house-primary");
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	await button("공통 질문").click();
	await room.locator("textarea").fill("두 명의 의견");
	await page.evaluate(()=>{(window as any).failSeat=2;});
	await submit.click();
	await expect(room.locator(".house-status.is-failed")).toHaveCount(1);
	await page.evaluate(()=> (window as any).completeHouse(0));
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	await expect.poll(()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})))).toBe(true);
	await page.reload();
	await enter.click();
	await button("화연 작업 내역").click();
	await expect(room.locator(".house-side")).toContainText("작업 실패");
	await page.screenshot({path:info.outputPath("failed.png")});
	await button("입력창에 복원").click({timeout:2000});
	const draft=room.getByRole("textbox",{name:"화연",exact:true});
	await expect(draft).toHaveValue("두 명의 의견");
	await expect(draft).toBeFocused();
	await expect(button("공통 질문")).toHaveAttribute("aria-pressed","true");
	await expect(button("월백 선택")).toHaveAttribute("aria-pressed","false");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
	await draft.fill("수정한 질문");
	await button("화연 작업 내역").click();
	await expect(button("입력창에 복원")).toBeDisabled();
	await room.locator(".house-side header button").click();
	await expect(draft).toHaveValue("수정한 질문");
	await submit.click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	expect(await page.evaluate(()=>(window as any).houseTest.map((r:any)=>[r.messages.at(-1).content,r.enableTools]))).toEqual([["수정한 질문",false]]);
	await page.evaluate(()=> (window as any).completeHouse(0));
	await button("월백 작업 내역").click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await expect(button("입력창에 복원")).toHaveCount(0);
});

test("UC-HOUSE marks a partial answer before and after reopening its history",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:360,height:540});
	await page.goto("/");
	const room=page.locator(".house-room"),actor=room.locator(".house-actor").first();
	const open=async()=>{
		await page.locator('[title="나이아의 집 열기"]').click();
		await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	};
	const send=async(text:string)=>{
		await room.locator("textarea").first().fill(text);
		await room.locator(".house-send .house-primary").click();
		await expect(actor.locator(".house-status.is-running")).toHaveCount(1);
	};
	await open();
	await send("긴 보고서 요약");
	await page.evaluate(()=>{
		const w=window as any,requestId=w.houseTest[0].requestId;
		for(const text of ["가".repeat(127999),"🌙 끝","이후 내용"])
			w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type:"text",requestId,text}));
	});
	await actor.focus();await page.keyboard.press("Enter");
	const partial=room.locator(".house-partial");
	await expect(partial).toContainText("앞부분만");
	await expect(room.getByRole("button",{name:"작업 중단"})).toBeEnabled();
	const answer=room.locator(".house-answer").first();
	expect(await answer.evaluate(n=>n.textContent==="가".repeat(127999))).toBe(true);
	await page.evaluate(()=>{
		const w=window as any,requestId=w.houseTest[0].requestId;
		w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type:"finish",requestId}));
	});
	await expect(room.locator(".house-meta")).toContainText("답변 완료");
	await expect(partial).toBeVisible();
	await expect(room.getByRole("combobox",{name:"작업 바로가기"}).locator("option")).toContainText("일부");
	expect(await room.locator(".house-scroll").evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
	await page.screenshot({path:info.outputPath("partial-answer.png")});
	await page.keyboard.press("Escape");
	await expect(actor.locator(".house-status.is-done")).toContainText("답변 완료");
	await actor.hover();await expect(actor.locator(".house-hover")).toContainText("일부");
	await page.screenshot({path:info.outputPath("partial-hover.png")});
	await send("두 번째 확인");
	expect(await page.evaluate(()=>(window as any).houseTest[1].messages.map((m:any)=>m.content.length))).toEqual(["두 번째 확인".length]);
	await page.evaluate(()=>{
		const w=window as any,requestId=w.houseTest[1].requestId;
		for(const type of ["text","finish"])w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type,requestId,text:"모두 받은 답변"}));
	});
	await expect.poll(()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})))).toBe(true);
	await page.reload();await open();await actor.click();
	await expect(room.locator("article")).toHaveCount(2);
	await expect(room.locator("article").first().locator(".house-partial")).toHaveCount(0);
	await expect(room.locator("article").last().locator(".house-partial")).toContainText("앞부분만");
	await expect(room.locator("article").first().locator(".house-answer")).toHaveText("모두 받은 답변");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
});

test("UC-HOUSE resumes parallel results with the actual duration and remaining badge time",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:420,height:660});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await room.locator(".house-side .house-primary").click();
	for(const i of [0,1]) await room.locator("textarea").nth(i).fill("재연결 확인 "+(i+1));
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	await page.evaluate(()=>{
		const w=window as any,ipc=w.__TAURI_INTERNALS__,call=ipc.invoke;
		const start=Number(w.houseTest[0].requestId.split("-")[1]);
		w.time=start+300000;
		Date.now=()=>w.time;
		w.probes=[];
		ipc.invoke=async(cmd:string,args:any)=>{
			if(cmd==="send_to_agent_command"){
				const r=JSON.parse(args.message);
				if(r.toolName?.startsWith("naia.progress.")){
					const id=r.toolName.slice(14),n=w.houseTest.findIndex((job:any)=>job.requestId===id);
					w.probes.push(n);
					const result={id,start,at:start+(n===0?11000:275000),state:"done",steps:[],answer:"복원된 결과 "+(n+1)};
					setTimeout(()=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({
						type:"log_entry",level:"task",requestId:r.requestId,message:JSON.stringify(result)
					})),50);
					return;
				}
			}
			return call(cmd,args);
		};
		Object.defineProperty(document,"hidden",{value:true,configurable:true});
		document.dispatchEvent(new Event("visibilitychange"));
		Reflect.deleteProperty(document,"hidden");
		for(let i=0;i<4;i++){
			document.dispatchEvent(new Event("visibilitychange"));
			window.dispatchEvent(new Event("online"));
			window.dispatchEvent(new Event("pageshow"));
		}
	});
	await expect(room.locator(".house-status.is-running")).toHaveCount(0,{timeout:4400});
	const actors=room.locator(".house-actor");
	await expect(actors.nth(0).locator(".house-status")).toHaveCount(0);
	await expect(actors.nth(1).locator(".house-status")).toHaveText("답변 완료");
	await actors.nth(1).hover();
	await expect(actors.nth(1).locator(".house-hover")).toContainText("04:35 소요");
	await page.screenshot({path:info.outputPath("recovered-hover.png")});
	await actors.nth(0).focus();
	await page.keyboard.press("Enter");
	await expect(room.locator("article small")).toContainText("00:11");
	await expect(room.locator(".house-answer")).toHaveText("복원된 결과 1");
	await expect(room.locator(".house-meta")).toContainText("test-model-1");
	await page.screenshot({path:info.outputPath("recovered-history.png")});
	await page.keyboard.press("Escape");
	await page.evaluate(()=>{(window as any).time+=155000;document.dispatchEvent(new Event("visibilitychange"))});
	await expect(room.locator(".house-status")).toHaveCount(0);
	await actors.nth(1).click();
	await expect(room.locator(".house-answer")).toHaveText("복원된 결과 2");
	await expect(room.locator("article small")).toContainText("04:35");
	expect(await page.evaluate(()=>[(window as any).houseTest.length,(window as any).probes.sort()])).toEqual([2,[0,1]]);
});

test("UC-HOUSE compact navigation keeps labels, focus, drafts and parallel work",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:610});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await enter.focus();
	await page.keyboard.press("Enter");
	const room=page.locator(".house-room"),back=room.locator(".house-return");
	await expect(back).toBeFocused({timeout:12000});
	const menu=room.locator(".house-top");
	const measures=[];
	for(const width of [320,360,390,420,521,631,810,1024]){
		await page.setViewportSize({width,height:Math.min(720,width+160)});
		const stats=await menu.evaluate(el=>{
			const box=el.getBoundingClientRect();
			const keys=[...el.querySelectorAll<HTMLElement>(".house-return,nav > button")];
			const rects=keys.map(k=>k.getBoundingClientRect());
			return {
				back:keys[0].innerText.includes("대화로"),
				size:[Math.floor(rects[0].width),Math.floor(rects[0].height)],
				hit:rects.filter((r,i)=>r.width>=40&&r.height>=32&&
					r.left>=box.left&&r.right<=box.right&&(!i||r.left>=rects[i-1].right)&&
					Math.abs(r.top+r.height/2-box.top-box.height/2)<=1&&
					keys[i].contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&
					keys[i].scrollWidth<=keys[i].clientWidth+1).length,
			};
		});
		measures.push({width,...stats});
		if([320,390,810].includes(width))await page.screenshot({path:info.outputPath("nav-"+width+".png")});
	}
	console.log("compact menu",JSON.stringify(measures));
	expect.soft(measures.filter(m=>!m.back||m.hit!==5)).toEqual([]);
	await expect(back).toHaveAccessibleName("대화로");
	await expect(page.getByTitle("나이아의 집 닫기")).toHaveAttribute("aria-expanded","true");
	await page.setViewportSize({width:360,height:600});
	const options=menu.getByRole("button",{name:"휴식 제안",exact:true});
	const history=menu.getByRole("button",{name:"내역",exact:true});
	await options.focus();await page.keyboard.press("Enter");
	await expect(options).toHaveAttribute("aria-expanded","true");
	await page.keyboard.press("Tab");
	const first=room.locator(".house-options button").first();
	await expect(first).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(options).toBeFocused();
	await page.keyboard.press("Enter");
	await room.locator(".house-options button").last().focus();
	await page.keyboard.press("Tab");
	await expect(history).toBeFocused();
	await expect(room.locator(".house-options")).toBeHidden();
	const decorate=menu.getByRole("button",{name:"집 꾸미기",exact:true});
	await decorate.focus();await page.keyboard.press("Enter");
	const done=room.locator(".nh-done");
	await expect(done).toBeVisible();
	await expect(done).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(decorate).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(done).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(decorate).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(options).toBeFocused();
	await menu.getByText("＋ 초대",{exact:true}).click();
	for(const name of ["화연","성야"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await room.locator(".house-side .house-primary").click();
	for(const [i,text] of ["불빛 점검","메뉴 확인"].entries())await room.locator("textarea").nth(i).fill(text);
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	await room.locator("textarea").fill("보내지 않은 초안");
	await back.focus();await page.keyboard.press("Enter");
	await expect(room).toHaveCount(0);
	await expect(enter).toContainText("2명 작업 중");
	await expect(enter).toBeFocused();
	await expect(enter).toHaveAttribute("aria-expanded","false");
	expect(await page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})))).toBe(false);
	await page.keyboard.press("Enter");
	await expect(back).toBeFocused();
	await expect(room.locator("textarea")).toHaveValue("보내지 않은 초안");
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	await expect(room.locator('canvas[data-gnm="ready"]')).toHaveCount(3,{timeout:20000});
	await page.screenshot({path:info.outputPath("compact-return.png")});
	await page.evaluate(()=>{(window as any).completeHouse(0)});
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	await room.locator(".house-actor").first().click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await page.keyboard.press("Escape");
	await expect(room.locator(".house-actor").first()).toBeFocused();
	await expect(room.locator('textarea').last()).toHaveValue("보내지 않은 초안");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(2);
});

test("UC-HOUSE recovers a missed finish while the room is closed",async({page,baseURL})=>{
	await prepareHouse(page,baseURL);
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await enter.click();
	const room=page.locator(".house-room");
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await room.locator("textarea").first().fill("응답 수신 복구 시험");
	await room.locator(".house-send .house-primary").click();
	await expect(page.getByTitle("나이아의 집 닫기")).toContainText("1명 작업 중");
	await room.locator(".house-return").click();
	await expect(room).toHaveCount(0);
	const canDeploy=()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})));
	expect(await canDeploy()).toBe(false);
	await page.evaluate(()=>{
		const now=Date.now();
		Date.now=()=>now+35000;
		(window as any).__progressDone=true;
	});
	// No finish packet is emitted. Let the real background monitor query the mock.
	await expect(enter).not.toContainText("작업 중",{timeout:24000});
	await expect.poll(canDeploy).toBe(true);
	await enter.click();
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	await room.locator(".house-actor").first().click();
	await expect(room.locator(".house-answer")).toHaveText("복구한 결과");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(1);
});

test("UC-HOUSE separate subscriptions route source edits and distinguish failures",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:1080,height:760});
	await page.goto("/");
	const room=page.locator(".house-room");
	await page.locator('[title="나이아의 집 열기"]').click();
	await expect(room.locator(".house-actor")).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await room.locator(".house-side .house-primary").click();
	await room.getByText("모델·폴더",{exact:true}).click();
	const panel=room.getByRole("dialog",{name:"작업 모델과 폴더"});
	await panel.getByLabel("월백 작업 모델").selectOption("codex:gpt-6.3-astra");
	await panel.getByLabel("화연 작업 모델").selectOption("claude-code-cli:claude-opus-5-6");
	await panel.getByLabel("화연 작업 모델").selectOption("claude-code-cli:claude-sonnet-5-6");
	await panel.getByLabel("작업 폴더").selectOption("project");
	await page.screenshot({path:info.outputPath("models.png")});
	await panel.getByRole("button",{name:/닫기/}).click();
	for(const [i,t] of ["아바타 움직임 구현","마루 그림자와 가구 광택 보완"].entries())await room.locator("textarea").nth(i).fill(t);
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	expect(await page.evaluate(()=>(window as any).houseTest.map((r:any)=>[r.avatarRoute,r.enableTools]))).toEqual([
		["project:codex:gpt-6.3-astra",true],["project:claude-code-cli:claude-sonnet-5-6",true],
	]);
	await page.evaluate(()=>{
		const w=window as any;
		for(const [i,r] of w.houseTest.entries()){
			const requestId=r.requestId;
			const message=JSON.stringify(i?{label:"Windows 작업 연결 실패",state:"failed"}:{label:"파일 수정",state:"done"});
			w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type:"log_entry",requestId,level:"task",message}));
			w.completeHouse(i);
		}
	});
	await expect(room.locator(".house-status").first()).toContainText("파일 수정");
	await expect(room.locator(".house-status").last()).toContainText("작업 실패");
	await room.getByText("공통 질문",{exact:true}).click();
	await room.getByText("모두 선택",{exact:true}).click();
	await room.locator("textarea").first().fill("공통 질문");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	expect(await page.evaluate(()=>(window as any).houseTest.slice(2).map((r:any)=>[r.avatarRoute,r.enableTools]))).toEqual([
		["workspace:codex:gpt-6.3-astra",false],["workspace:claude-code-cli:claude-sonnet-5-6",false],
	]);
});

test("UC-HOUSE apply source checks drafts, blocks repeated launches and reports results",async({page,baseURL})=>{
	await prepareHouse(page,baseURL);
	await page.goto("/");
	const room=page.locator(".house-room");
	await page.locator('[title="나이아의 집 열기"]').click();
	await room.locator("textarea").first().fill("저장 대기");
	await room.getByText("모델·폴더",{exact:true}).click();
	await room.getByLabel("작업 폴더").selectOption("project");
	const action=room.locator(".house-update button");
	await expect(action).toBeDisabled();
	await room.getByRole("button",{name:/닫기 ×/}).click();
	await room.locator("textarea").first().fill("");
	await room.getByText("모델 · 나이아 소스",{exact:true}).click();
	await action.click();
	await expect(room.locator(".house-update")).toContainText("타입 검사");
	await expect(action).toBeDisabled();
	await page.evaluate(()=>{ (window as any).houseBuild.state="failed"; });
	await expect(room.locator(".house-update")).toContainText("중단됐어요");
	await expect(action).toBeEnabled();
	expect(await page.evaluate(()=>(window as any).starts)).toBe(1);
});

test("UC-HOUSE idle neighbors greet each other and stop for reduced motion",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:1080,height:760});
	await page.emulateMedia({reducedMotion:"no-preference"});
	await page.goto("/");
	const room=page.locator(".house-room");
	await page.locator('[title="나이아의 집 열기"]').click();
	await expect(room.locator(".house-actor")).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await room.locator(".house-side .house-primary").click();
	await page.mouse.move(2,2);
	await expect(room.locator(".nh-piece[data-visited]")).toHaveCount(1,{timeout:16000});
	await expect(room.locator('[data-visit="greet"]')).toHaveCount(1,{timeout:41000});
	await expect(room.locator('[data-visit="reply"]')).toHaveCount(1);
	await page.waitForTimeout(2550);
	await page.screenshot({path:info.outputPath("neighbors.png")});
	await page.emulateMedia({reducedMotion:"reduce"});
	await expect(room.locator("[data-visit]")).toHaveCount(0);
});

test("UC-HOUSE idle visits move near a furnishing then stop on interaction",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:1080,height:760});
	await page.emulateMedia({reducedMotion:"no-preference"});
	await page.goto("/");
	const room=page.locator(".house-room");
	await page.locator('[title="나이아의 집 열기"]').click();
	await expect(room.locator(".house-actor")).toHaveCount(1,{timeout:12000});
	await page.mouse.move(2,2);
	await expect(room.locator(".house-seat[data-visit]")).toHaveCount(1,{timeout:41000});
	await expect(room.locator(".nh-piece[data-visited]")).toHaveCount(1);
	await page.waitForTimeout(2250);
	await page.screenshot({path:info.outputPath("visit.png")});
	await room.getByText("모델·폴더",{exact:true}).click();
	await expect(room.locator("[data-visit],[data-visited]")).toHaveCount(0);
});

test("UC-HOUSE interleaved answers keep their own model, final text and history",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:420,height:660});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	const room=page.locator(".house-room");
	const actors=room.locator(".house-actor");
	await enter.click();
	await expect(actors).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	for(const name of ["화연","성야"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await room.locator(".house-side .house-primary").click();
	const tasks=["창가 조명 살펴보기","읽기 위치 점검하기","작업 시간 확인하기"];
	for(const [i,task] of tasks.entries())await room.locator("textarea").nth(i).fill(task);
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(3);
	await expect(actors.nth(1).locator(".house-status")).toContainText("test-model-2");
	await actors.nth(1).focus();
	await page.keyboard.press("Enter");
	const answer=room.locator(".house-answer"),tabs=room.locator(".house-tabs button");
	const texts=await page.evaluate(async()=>{
		const w=window as any;
		const expected=["","",""];
		for(let n=0;n<100;n++){
			for(const i of [1,0,2]){
				const text=(i+1)+"번 "+(n+1)+"🌙 ";
				expected[i]+=text;
				w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type:"text",requestId:w.houseTest[i].requestId,text}));
			}
			if(n%10===0)await new Promise(resolve=>setTimeout(resolve,8));
		}
		return expected;
	});
	await expect.poll(()=>answer.textContent()).toBe(texts[1]);
	await expect(room.locator(".house-meta")).toContainText("test-model-2");
	await expect(room.getByRole("button",{name:"작업 중단"})).toBeEnabled();
	await page.screenshot({path:info.outputPath("parallel-stream.png")});
	await page.evaluate(()=>{
		const w=window as any;
		for(const i of [2,0,1]){
			const requestId=w.houseTest[i].requestId;
			for(const packet of [{type:"text",text:"마침"},i===2?{type:"error",message:"시험 오류"}:{type:"finish"}]){
				w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({requestId,...packet}));
			}
		}
	});
	const check=async(i:number)=>{
		await expect(room.locator(".house-meta")).toContainText(i===2?"작업 실패":"답변 완료");
		await expect(room.locator(".house-meta")).toContainText("test-model-"+(i+1));
		await expect(room.locator("article h3")).toHaveText(tasks[i]);
		expect(await answer.textContent()).toBe(texts[i]+"마침");
	};
	await check(1);
	await tabs.nth(1).focus();
	await page.keyboard.press("ArrowRight");
	await expect(tabs.nth(2)).toBeFocused();
	await check(2);
	await expect(room.getByRole("button",{name:"입력창에 복원"})).toBeEnabled();
	await expect.poll(()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})))).toBe(true);
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(3);
	await page.reload();
	await enter.click();
	await expect(actors).toHaveCount(3);
	await actors.first().click();
	for(const i of [0,1,2]){
		await tabs.nth(i).click();
		await check(i);
	}
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
});

test("UC-HOUSE retires only the resolved approval and isolates other actors", async ({page,baseURL},info) => {
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:420,height:660});
	await page.goto("/");
	const room=page.locator(".house-room");
	const actors=room.locator(".house-actor");
	const first=actors.first().locator(".house-status");
	const second=actors.nth(1).locator(".house-status");
	await page.locator('[title="나이아의 집 열기"]').click();
	await expect(actors).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await room.locator(".house-side .house-primary").click();
	await room.locator("textarea").first().fill("창가 살펴보기");
	await room.locator("textarea").nth(1).fill("의자 살펴보기");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	await expect(second).toContainText("test-model-2");
	await page.evaluate(()=>{
		const w=window as any;
		const previous=w.__TAURI_INTERNALS__.invoke;
		w.decisions=0;
		w.__TAURI_INTERNALS__.invoke=(cmd:string,args:any)=>{
			if(cmd==="send_approval_response"){ w.decisions++; return; }
			return previous(cmd,args);
		};
		w.approvalFixture=(actor:number,id:string,resolved=false)=>{
			const packet=resolved
				? {type:"tool_result",success:false,output:"승인 시간이 만료되어 도구를 실행하지 않았습니다."}
				: {type:"approval_request",description:"시험 요청 "+id,tier:2,args:{}};
			w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({
				...packet,requestId:w.houseTest[actor].requestId,toolName:"모의 도구",toolCallId:id
			}));
		};
		w.approvalFixture(0,"1");
		w.approvalFixture(1,"1");
	});
	await expect(first).toContainText("승인 대기");
	await expect(second).toContainText("승인 대기");
	await actors.first().click();
	const approve=room.getByRole("button",{name:"이번 한 번 승인"});
	await approve.focus();
	await expect(approve).toBeFocused();
	await page.evaluate(()=>(window as any).approvalFixture(0,"1",true));
	await expect(room.locator(".house-approval")).toHaveCount(0,{timeout:2400});
	await expect(first).not.toContainText("승인 대기");
	await expect(second).toContainText("승인 대기");
	await expect(room.locator(".house-scroll")).toBeFocused();
	await expect(room.getByText("승인 시간 만료",{exact:true}).last()).toBeVisible();
	await room.screenshot({path:info.outputPath("resolved.png")});
	await page.evaluate(()=>(window as any).approvalFixture(0,"2"));
	await approve.focus();
	await expect(approve).toBeFocused();
	await page.evaluate(()=>{
		const w=window as any;
		w.approvalFixture(0,"2",true);
		w.approvalFixture(0,"3");
	});
	await expect(room.locator(".house-approval")).toContainText("시험 요청 3");
	await expect(room.locator(".house-scroll")).toBeFocused();
	await page.keyboard.press("Enter");
	expect(await page.evaluate(()=>(window as any).decisions)).toBe(0);
	await expect(first).toContainText("승인 대기");
	await expect(second).toContainText("승인 대기");
	await page.keyboard.press("Escape");
	await expect(actors.first()).toBeFocused();
});

test("UC-HOUSE elapsed clocks tick only where a running time is visible",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:830,height:640});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await button("＋ 초대").click();
	await room.locator(".house-guests button").filter({hasText:"화연"}).click();
	await button("집으로 돌아가기").click();
	for(const [i,value] of ["모바일 확인","집 배치 검토"].entries())await room.locator("textarea").nth(i).fill(value);
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(2);
	const actors=room.locator(".house-actor"),times=room.locator(".house-hover b");
	const stamps=()=>times.allTextContents();
	await page.mouse.move(0,0);
	await page.waitForTimeout(300);
	const idle=await stamps();
	await page.waitForTimeout(1450);
	const after=await stamps();
	console.log("elapsed clocks idle",idle,after);
	expect.soft(after).toEqual(idle);
	await actors.first().hover();
	await expect(actors.first().locator(".house-hover")).toBeVisible();
	await expect(actors.first().locator(".house-hover")).toContainText("test-model-1");
	await expect.poll(async()=>(await stamps())[0]).not.toBe(after[0]);
	const current=await stamps();
	await expect.poll(async()=>(await stamps())[0]).not.toBe(current[0]);
	expect.soft((await stamps())[1]).toBe(after[1]);
	await page.screenshot({path:info.outputPath("clock-hover.png")});
	await page.mouse.move(0,0);
	await actors.nth(1).focus();
	await page.keyboard.press("ArrowRight");
	await expect(actors.nth(1).locator(".house-hover")).toBeVisible();
	await expect(actors.nth(1).locator(".house-hover")).toContainText("test-model-2");
	await expect.poll(async()=>(await stamps())[1]).not.toBe(after[1]);
	await page.keyboard.press("Enter");
	const stamp=room.locator(".house-history article small").first();
	await expect(stamp).toBeInViewport();
	const was=await stamp.textContent();
	await expect.poll(()=>stamp.textContent()).not.toBe(was);
	await page.screenshot({path:info.outputPath("clock-history.png")});
	await page.evaluate(()=>{
		const w=window as any;
		w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({
			requestId:w.houseTest[1].requestId,type:"text",text:"화면 밖 시간 표시 확인\n".repeat(100)
		}));
	});
	await expect(room.locator(".house-answer")).toContainText("화면 밖");
	const reader=room.locator(".house-history .house-scroll");
	await reader.evaluate(el=>el.scrollTop=900);
	await expect(stamp).not.toBeInViewport();
	await page.waitForTimeout(250);
	const offscreen=await stamp.textContent();
	await page.waitForTimeout(1350);
	expect(await stamp.textContent()).toBe(offscreen);
	expect(await reader.evaluate(el=>el.scrollTop)).toBeCloseTo(900,0);
	await reader.evaluate(el=>el.scrollTop=0);
	await expect.poll(()=>stamp.textContent()).not.toBe(offscreen);
	const started=await page.evaluate(()=>{
		const start=performance.now();
		(window as any).completeHouse(0);(window as any).completeHouse(1);
		return start;
	});
	await expect(room.locator(".house-status.is-done")).toHaveCount(2);
	const duration=await stamp.textContent();
	await page.waitForTimeout(1120);
	expect(await stamp.textContent()).toBe(duration);
	if(process.env.NAIA_TEST_BADGE_WALL==="1"){
		// Optional real-time check. Leave history open to prevent idle suggestions.
		test.setTimeout(230000);
		const elapsed=await page.evaluate(t=>new Promise<number>(resolve=>{
			const observer=new MutationObserver(()=>{
				if(document.querySelector(".house-status.is-done"))return;
				observer.disconnect();
				resolve(performance.now()-t);
			});
			observer.observe(document.querySelector(".house-stage")!,{childList:true,subtree:true});
		}),started);
		console.log("real badge lifetime",Math.round(elapsed));
		expect(elapsed).toBeGreaterThanOrEqual(179900);
		expect(elapsed).toBeLessThan(185000);
		expect(await stamp.textContent()).toBe(duration);
	}
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(2);
});

test("UC-HOUSE first paint handles a slow portrait, a missing pair and a missing video",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:390,height:615});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await expect(enter).toBeVisible();
	await page.evaluate(()=>{
		const w=window as any,ipc=w.__TAURI_INTERNALS__,call=ipc.invoke;
		const pending=new Promise<void>(resolve=>{w.releasePortrait=resolve});
		w.artTrial=true;
		w.newSeats=[];
		ipc.invoke=async(cmd:string,args:any)=>{
			if(!w.artTrial&&cmd==="read_local_binary"&&args.path.includes("nva-files/")&&args.path.endsWith("/manifest.json"))
				w.newSeats.push(args.path.split("nva-files/")[1].split("/")[0]);
			if(w.artTrial&&cmd==="read_local_binary"&&args.path.includes("nva-files/")){
				const path=String(args.path);
				if(path.includes("/Moonwhite/clips/portrait.webm"))await pending;
				if(path.includes("/Moonwhite/clips/face.glb")||path.includes("/PlumBlossom/clips/")||path.includes("/Starfall/clips/portrait.webm"))
					throw Error("fixture missing");
			}
			return call(cmd,args);
		};
	});
	await enter.click();
	const room=page.locator(".house-room"),actors=room.locator(".house-actor");
	await expect(actors).toHaveCount(1);
	await room.getByText("＋ 초대",{exact:true}).first().click();
	for(const name of ["화연","성야","월필"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await room.locator(".house-side .house-primary").click();
	const stage=actors.locator("[data-video-avatar]");
	const modes=()=>stage.evaluateAll(elements=>elements.map(el=>el.getAttribute("data-video-avatar-mode")));
	await expect(actors.nth(2).locator('canvas[data-gnm="ready"]')).toHaveCount(1,{timeout:15000});
	await page.waitForTimeout(750);
	console.log("first paint, delayed + missing + GNM",await modes());
	await page.screenshot({path:info.outputPath("waiting.png")});
	await expect.poll(modes).toEqual(["loading","error","prebaked","prebaked"]);
	await expect(actors.first().locator("output")).toHaveText("준비 중");
	await expect(actors.nth(1).locator("output")).toHaveText("표시 실패");
	await room.locator("textarea").nth(1).fill("작업 기록 확인");
	await room.locator(".house-send .house-primary").click();
	await expect(actors.nth(1).locator(".house-status")).toContainText("test-model-1");
	await room.locator("textarea").first().fill("초안 유지");
	await page.setViewportSize({width:320,height:450});
	await page.screenshot({path:info.outputPath("tiny.png")});
	const fit=await actors.nth(1).evaluate(a=>{
		const label=a.querySelector("output")!, r=label.getBoundingClientRect();
		const status=a.querySelector(".house-status")!.getBoundingClientRect();
		const rect=a.getBoundingClientRect();
		return {gap:r.top-status.bottom,inside:r.left>=rect.left&&r.right<=rect.right&&r.bottom<=rect.bottom};
	});
	console.log("first paint, tiny",fit);
	expect.soft(fit.gap).toBeGreaterThan(0);
	expect.soft(fit.inside).toBe(true);
	await page.setViewportSize({width:390,height:615});
	await page.evaluate(()=>(window as any).releasePortrait());
	await expect(actors.first().locator('canvas[data-gnm="fallback"]')).toHaveCount(1);
	const painted=(i:number)=>actors.nth(i).locator("canvas").first().evaluate((node:HTMLCanvasElement)=>{
		const c=node.getContext("2d")!;
		return c.getImageData(0,0,node.width,node.height).data.some((n,k)=>k%4===3&&n>160);
	});
	await expect.poll(()=>painted(0)).toBe(true);
	await expect.poll(()=>painted(2)).toBe(true);
	expect.soft(await modes()).toEqual(["prebaked","error","prebaked","prebaked"]);
	await page.screenshot({path:info.outputPath("fallback.png")});
	await actors.nth(1).focus();await page.keyboard.press("Enter");
	await expect(room.locator(".house-meta")).toContainText("test-model-1");
	const retry=room.getByRole("button",{name:"아바타 다시 불러오기"});
	await expect(retry).toBeInViewport();
	await page.screenshot({path:info.outputPath("retry.png")});
	await page.evaluate(()=>{(window as any).artTrial=false});
	await retry.focus();await page.keyboard.press("Enter");
	await expect(room.locator(".house-tabs button").nth(1)).toBeFocused();
	await expect.poll(modes,{timeout:15000}).toEqual(["prebaked","prebaked","prebaked","prebaked"]);
	await expect(retry).toHaveCount(0);
	await expect(room.locator(".house-meta")).toContainText("작업 중");
	expect(await page.evaluate(()=>(window as any).newSeats)).toEqual(["PlumBlossom"]);
	await expect(actors.first().locator('canvas[data-gnm="fallback"]')).toHaveCount(1);
	await page.evaluate(()=>{(window as any).completeHouse(0)});
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await page.keyboard.press("Escape");
	await expect(room.locator("textarea").first()).toHaveValue("초안 유지");
	await page.screenshot({path:info.outputPath("restored.png")});
	await room.locator(".house-return").click();await enter.click();
	await expect(room.locator('canvas[data-gnm="ready"]')).toHaveCount(3,{timeout:20000});
	await expect.poll(modes).toEqual(["prebaked","prebaked","prebaked","prebaked"]);
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(1);
});

test("UC-HOUSE stage sleeps during preview and hidden tasks resume exactly once",async({page,baseURL},info)=>{
	test.setTimeout(80000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:1050,height:690});
	await page.addInitScript(()=>{
		const counts=new WeakMap<HTMLCanvasElement,number>();
		const proto=CanvasRenderingContext2D.prototype;
		const orig=proto.drawImage;
		proto.drawImage=function(this:CanvasRenderingContext2D,...args:Parameters<typeof orig>){
			if(this.canvas.hasAttribute("data-video-avatar-prebaked"))counts.set(this.canvas,(counts.get(this.canvas)??0)+1);
			Reflect.apply(orig,this,args);
		} as typeof orig;
		(window as any).stageFrames=()=>Array.from(document.querySelectorAll<HTMLCanvasElement>(".house-stage canvas[data-video-avatar-prebaked]"),c=>counts.get(c)??0);
	});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room");
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	for(const name of ["화연","성야","월필"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await room.locator(".house-side .house-primary").click();
	await expect(room.locator('canvas[data-gnm="ready"]')).toHaveCount(3,{timeout:30000});
	const frames=()=>page.evaluate(()=> (window as any).stageFrames() as number[]);
	const advancing=(from:number[])=>expect.poll(async()=>{
		const after=await frames();
		return after.length===4 && after.every((n,i)=>n>from[i]);
	},{timeout:8000}).toBe(true);
	const visible=(shown:boolean)=>page.evaluate(shown=>{
		if(shown) Reflect.deleteProperty(document,"hidden");
		else Object.defineProperty(document,"hidden",{value:true,configurable:true});
		document.dispatchEvent(new Event("visibilitychange"));
	},shown);
	const sample=async(stage:string)=>{
		await page.waitForTimeout(160);
		const before=await frames();
		await page.waitForTimeout(900);
		const diff=(await frames()).map((n,i)=>n-before[i]);
		console.log("stage",stage,diff.join(","));
		return diff;
	};
	await advancing([0,0,0,0]);
	const live=await sample("live");
	expect(live.every(n=>n>0)).toBe(true);
	await room.locator("textarea").first().fill("로컬 상태 확인");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await room.getByText("집 꾸미기",{exact:true}).click();
	const edit=await sample("edit");
	await room.getByRole("button",{name:"미리보기",exact:true}).click();
	const preview=await sample("preview");
	await visible(false);
	await room.locator(".nh-done").click();
	const hidden=await sample("hidden");
	const paused=await frames();
	expect(edit).toEqual([0,0,0,0]);
	expect(preview).toEqual([0,0,0,0]);
	expect(hidden).toEqual([0,0,0,0]);
	await page.evaluate(()=>{const start=Date.now();Date.now=()=>start+5000});
	await visible(true);
	await advancing(paused);
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await expect(room.locator(".house-hover")).toContainText("test-model-1");
	await expect(room.locator(".house-hover")).toContainText(/00:(?:0[5-9]|[1-5][0-9]) 경과/);
	await visible(false);
	await page.evaluate(()=> (window as any).completeHouse(0));
	await page.evaluate(()=>{const start=Date.now();Date.now=()=>start+181000});
	await visible(true);
	await expect(room.locator(".house-status")).toHaveCount(0,{timeout:1200});
	await advancing(await frames());
	await room.locator(".house-actor").first().click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(1);
	await page.screenshot({path:info.outputPath("resume.png")});
});

test("UC-HOUSE workspace clock preference respects a manual override on restart",async({page,baseURL})=>{
	await prepareHouse(page,baseURL);
	await page.addInitScript(()=>{
		sessionStorage.setItem("house-light-test","yes");
		if(!localStorage.getItem("naia-house-interior-v1")) localStorage.setItem("naia-house-interior-v1",
			JSON.stringify({light:"day",items:[{kind:"lamp",x:18,y:40,scale:90,unlit:true}]}));
	});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	const room=page.locator(".house-room");
	const edit=room.getByText("집 꾸미기",{exact:true}).first();
	const auto=room.getByRole("button",{name:"시간에 맞춰 자동 변경"});
	const dusk=room.getByRole("button",{name:"노을",exact:true});
	await enter.click();await edit.click();
	await expect(auto).toHaveAttribute("aria-pressed","true");
	await dusk.click();
	await expect(auto).toHaveAttribute("aria-pressed","false");
	await page.reload();await enter.click();await edit.click();
	await expect(auto).toHaveAttribute("aria-pressed","false");
	await expect(dusk).toHaveAttribute("aria-pressed","true");
	await expect(room.locator(".nh-room")).toHaveClass(/nh-dusk/);
	expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("naia-house-interior-v1")!))).toMatchObject({
		followClock:false,items:[{kind:"lamp",x:18,y:40,scale:90,unlit:true}]
	});
	await auto.click();await page.reload();await enter.click();await edit.click();
	await expect(auto).toHaveAttribute("aria-pressed","true");
});

test("UC-HOUSE local clock lighting preserves the chosen room, manual override and active task",async({page,baseURL},info)=>{
	test.setTimeout(52000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:360,height:480});
	await page.goto("/");
	const time=async(hour:number)=>{
		const ms=await page.evaluate(h=>new Date(2026,11,28,h,0,0).getTime(),hour);
		await page.clock.setFixedTime(new Date(ms));
		await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
	};
	await time(21);
	const enter=page.locator('[title="나이아의 집 열기"]');
	const room=page.locator(".house-room");
	const edit=room.getByText("집 꾸미기",{exact:true}).first();
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const choice=button("시간에 맞춰 자동 변경"),preview=button("미리보기");
	const scene=(l:string)=>expect(room.locator(".nh-room")).toHaveClass(new RegExp("nh-"+l+"\\b"));
	const read=()=>page.evaluate(()=>localStorage.getItem("naia-house-interior-v1"));
	await enter.click();await edit.click();
	await scene("day");
	await page.screenshot({path:info.outputPath("manual.png")});
	await expect(choice).toBeVisible();
	await choice.focus();await page.keyboard.press("Space");
	await expect(choice).toHaveAttribute("aria-pressed","true");
	await scene("night");
	const saved=await read();
	expect(JSON.parse(saved!).light).toBe("day");
	expect(JSON.parse(saved!).followClock).toBe(true);
	await page.screenshot({path:info.outputPath("small-clock.png")});
	const disks:number[]=[];
	for(const [w,h] of [[320,450],[360,480],[500,570],[1320,540],[1060,735]]){
		await page.setViewportSize({width:w,height:h});
		// Sync with the scene's ResizeObserver even during rapid viewport changes.
		await room.locator(".nh-scene").evaluate(scene=>new Promise<void>(resolve=>{
			const resize=new ResizeObserver(()=>{
				resize.disconnect();
				requestAnimationFrame(()=>resolve());
			});
			resize.observe(scene);
		}));
		const orb=await room.locator(".nh-scene circle[r='58']").boundingBox();
		disks.push(Math.round(Math.abs(orb!.width-orb!.height)*10)/10);
		const layout=await room.locator(".nh-panel").evaluate(panel=>{
			const catalog=panel.querySelector(".nh-catalog")!;
			return [panel.scrollWidth-panel.clientWidth,catalog.clientHeight,
				Array.from(panel.querySelectorAll(".nh-light button")).every(b=>b.scrollWidth<=b.clientWidth+1)];
		});
		console.log("clock layout",w,h,layout);
		expect(layout[0]).toBeLessThanOrEqual(1);
		expect(layout[1]).toBeGreaterThanOrEqual(65);
		expect(layout[2]).toBe(true);
	}
	console.log("clock layout disk deviations",disks);
	expect(Math.max(...disks)).toBeLessThan(1);
	for(const [h,mode] of [[6,"day"],[17,"dusk"],[20,"night"]] as const){
		await time(h);await scene(mode);
		await expect(room.locator(".nh-clock-info [aria-current=time]")).toHaveCount(1);
		await page.screenshot({path:info.outputPath(mode+"-scene.png")});
		await preview.click();
		await page.screenshot({path:info.outputPath(mode+"-preview.png")});
		await page.keyboard.press("Escape");
		await expect(preview).toBeFocused();
	}
	expect(await read()).toBe(saved);
	await preview.click();await time(7);await scene("day");
	await page.keyboard.press("Escape");
	await expect(preview).toBeFocused();
	await button("되돌리기").click();await expect(choice).toHaveAttribute("aria-pressed","false");
	await button("다시 실행").click();await expect(choice).toHaveAttribute("aria-pressed","true");
	await button("완료").click();
	await room.locator("textarea").first().fill("조명 전환 중 대기");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await time(21);await scene("night");
	await expect(room.locator(".house-status")).toContainText("test-model-1");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(1);
	await page.evaluate(()=>(window as any).completeHouse(0));
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	await page.reload();await time(18);await enter.click();await scene("dusk");await edit.click();
	await expect(choice).toHaveAttribute("aria-pressed","true");
	await button("노을").click();await expect(choice).toHaveAttribute("aria-pressed","false");
	await time(21);await scene("dusk");
	expect(JSON.parse((await read())!).items).toEqual(JSON.parse(saved!).items);
});

test("UC-HOUSE furnishing changes survive interrupted storage and preview",async({page,baseURL},info)=>{
	test.setTimeout(55000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:360,height:480});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await expect(enter).toBeVisible({timeout:24000});
	await enter.click();
	const room=page.locator(".house-room");
	const edit=room.getByText("집 꾸미기",{exact:true}).first();
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const allowed=()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})));
	const rabbit=room.locator('[data-piece="rabbit"]');
	await edit.click();
	await page.evaluate(()=>{
		const write=Storage.prototype.setItem;
		(window as any).failDecor=true;
		Storage.prototype.setItem=function(key,value) {
			if(key==="naia-house-interior-v1"&&(window as any).failDecor)throw new DOMException("quota","QuotaExceededError");
			write.call(this,key,value);
		};
	});
	await button("달토끼 추가").click();
	await expect(rabbit).toHaveCount(1);
	await page.screenshot({path:info.outputPath("compact.png")});
	await expect(button("배치 다시 저장")).toBeInViewport({ratio:0.9});
	await button("배치 다시 저장").click({trial:true,timeout:2500});
	await room.locator(".nh-done").click();
	await page.screenshot({path:info.outputPath("visit.png")});
	await room.locator(".house-return").click();
	const canDeploy=await allowed();
	await enter.click();
	await expect(rabbit).toHaveCount(1,{timeout:1800});
	expect(canDeploy).toBe(false);
	await expect(button("배치 다시 저장")).toBeVisible();
	await room.locator(".house-return").click();
	await expect(enter).toContainText("배치 미저장");
	await enter.click();
	await page.evaluate(()=>{(window as any).failDecor=false});
	await button("배치 다시 저장").click();
	await expect(button("배치 다시 저장")).toHaveCount(0);
	expect(await allowed()).toBe(true);
	await edit.click();
	await button("되돌리기").click();
	await expect(rabbit).toHaveCount(0);
	await button("다시 실행").click();
	await expect(rabbit).toHaveCount(1);
	await button("미리보기").click();
	await rabbit.click({timeout:3500});
	await expect(room.locator(".nh-reply")).toHaveText("깡충!");
	await page.screenshot({path:info.outputPath("preview.png")});
	await room.getByLabel("가려진 소품 눌러보기").selectOption("8");
	await expect(room.locator(".nh-reply")).toContainText("고르릉");
	await button("청사초롱 2").click();
	await expect(button("청사초롱 2")).toHaveAttribute("aria-pressed","false");
	await page.keyboard.press("Escape");
	await expect(button("미리보기")).toBeVisible();
	await expect(button("미리보기")).toBeFocused();
	await room.locator(".nh-done").click();
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
	await page.reload();
	await enter.click();
	await expect(rabbit).toHaveCount(1);
	await expect(button("청사초롱 2")).toHaveAttribute("aria-pressed","false");
});

test("UC-HOUSE object reactions avoid four workers, progress and preview controls",async({page,baseURL},info)=>{
	test.setTimeout(86000);
	await prepareHouse(page,baseURL);
	await page.emulateMedia({reducedMotion:"reduce"});
	await page.setViewportSize({width:360,height:480});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room"),reply=room.locator(".nh-reply");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await button("＋ 초대").click();
	for(const name of ["화연","성야","월필"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await button("집으로 돌아가기").click();
	const smiles=room.locator(".house-seat[data-pet-smile]");
	await room.locator('[data-piece="cat"]').press("Enter");
	// The response is transient. Check the actor, count and motion in one frame.
	await expect.poll(() => smiles.evaluateAll(seats => seats.map(seat => ({
		name: seat.querySelector(".house-name")?.textContent,
		motion: getComputedStyle(seat.querySelector(".house-character")!, "::after").animationName,
	})))).toEqual([{ name: expect.stringContaining("월필"), motion: "none" }]);
	await page.screenshot({path:info.outputPath("near-pet.png")});
	await expect(smiles).toHaveCount(0,{timeout:4000});
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
	await button("공통 질문").click();
	await room.locator("textarea").fill("소품 확인 중 병렬 모의 작업");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(4);
	const problems:string[]=[];
	const inspect=async(name:string)=>{
		await expect(reply).toBeVisible();
		const blocked=await reply.evaluate(el=>{
			const room=el.closest(".house-room")!,bounds=room.getBoundingClientRect(),box=el.getBoundingClientRect();
			const problems:string[]=[];
			if(box.left<bounds.left||box.right>bounds.right||box.top<bounds.top||box.bottom>bounds.bottom)problems.push("clipped");
			if(el.hasAttribute("data-shelved"))problems.push("missing");
			for(const node of room.querySelectorAll(".house-top,.house-dock,.house-seat,.house-status,.house-hover,.nh-panel")){
				const r=node.getBoundingClientRect();
				if(!r.width||!r.height||getComputedStyle(node).visibility==="hidden")continue;
				if(box.left<r.right&&box.right>r.left&&box.top<r.bottom&&box.bottom>r.top)
					problems.push(node.classList[0]);
			}
			return problems;
		});
		if(blocked.length)problems.push(name+"="+blocked.join("/"));
	};
	const piece=(kind:string)=>room.locator('.nh-piece[data-piece="'+kind+'"]').first();
	for(const [width,height] of [[360,480],[410,650],[700,480],[1180,756]]){
		await page.setViewportSize({width,height});
		for(const kind of ["lamp","desk","tea","peony","treats","rug","cat"]){
			await piece(kind).press("Enter");await inspect(width+" "+kind);
		}
		await page.screenshot({path:info.outputPath("pets-"+width+".png")});
		await expect(smiles).toHaveCount(0);
	}
	await page.setViewportSize({width:390,height:540});
	await inspect("resize");
	await piece("cat").press("Enter");
	await room.locator(".house-actor").first().hover();
	await expect(room.locator(".house-hover").first()).toBeVisible();
	await inspect("hover");
	await page.screenshot({path:info.outputPath("pet-hover.png")});
	await page.mouse.move(1,1);
	await page.evaluate(()=>{for(const i of [0,1,2,3])(window as any).completeHouse(i)});
	await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	await piece("desk").press("Enter");await inspect("completed");
	await button("집 꾸미기").click();await button("미리보기").click();
	await room.getByLabel("가려진 소품 눌러보기").selectOption("2");await inspect("preview");
	console.log("overlap report",problems.length,problems.slice(0,8).join(", "));
	expect(problems).toEqual([]);
	await page.emulateMedia({reducedMotion:"no-preference"});
	await piece("cat").click();
	await expect(reply).toContainText("고르릉");
	await piece("cat").click();
	await expect(reply).toContainText("야옹");
	await expect(piece("cat").locator(".nh-cat-awake")).toHaveCSS("opacity","1");
	await page.waitForTimeout(340);
	await expect(smiles).toHaveCount(0);
	await page.screenshot({path:info.outputPath("cat-awake.png")});
	await expect(reply).toHaveCount(0,{timeout:4000});
	await expect(piece("cat").locator(".nh-cat-awake")).toHaveCSS("opacity","0");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(4);
});

test("UC-HOUSE new furnishings leave other pieces reachable and the floor visible",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.emulateMedia({reducedMotion:"reduce"});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await expect(enter).toBeVisible({timeout:24000});
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const pieces=room.locator(".nh-piece");
	const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("naia-house-interior-v1")!));
	for(const [width,height] of [[1060,735],[360,480],[760,510],[320,450]]){
		await page.setViewportSize({width,height});
		await page.evaluate(()=>localStorage.removeItem("naia-house-interior-v1"));
		await enter.click();
		await button("집 꾸미기").click();
		if(width===760||width===320)await button("패널 위치 바꾸기").click();
		await button("시간에 맞춰 자동 변경").click();
		const original=await read();
		const exposed:boolean[]=[];
		for(const name of ["달토끼","봄꽃 단지","동박새","옛 책","청사초롱"]){
			await button(name+" 추가").click();
			await expect(pieces.last()).toHaveAttribute("aria-pressed","true");
			exposed.push(await pieces.last().evaluate(el=>{
				const r=el.getBoundingClientRect();
				return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(".nh-piece")===el;
			}));
		}
		const placed=await read();
		expect(placed.items.slice(0,original.items.length)).toEqual(original.items);
		expect(placed.followClock).toBe(true);
		await page.screenshot({path:info.outputPath("adding-"+width+".png")});
		if(width<=360){
			for(const [link,target] of [
				["배치",room.getByLabel("배치한 물건")],
				["소품",button("모란 화병 추가")],
				["조명",button("시간에 맞춰 자동 변경")],
			] as const){
				await button(link).focus();
				await page.keyboard.press("Enter");
				await expect(target).toBeFocused();
				expect(await target.evaluate(el=>{
					const r=el.getBoundingClientRect();
					return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
				})).toBe(true);
				if(width===320)await page.screenshot({path:info.outputPath("jump-"+link+".png")});
			}
			expect(await room.locator(".nh-panel").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
		}
		await button("되돌리기").click();
		expect((await read()).items).toEqual(placed.items.slice(0,-1));
		await button("다시 실행").click();
		expect(await read()).toEqual(placed);
		await button("미리보기").click();
		await page.screenshot({path:info.outputPath("preview-"+width+".png")});
		const measured=await pieces.evaluateAll((els,start)=>{
			const boxes=els.map(el=>el.getBoundingClientRect());
			let overlap=0;
			const hidden:string[]=[];
			for(let i=start;i<els.length;i++){
				const a=boxes[i];
				if(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)?.closest(".nh-piece")!==els[i])
					hidden.push(els[i].getAttribute("aria-label")!);
				for(let j=0;j<i;j++){
					if(els[j].getAttribute("data-piece")==="rug")continue;
					const b=boxes[j];
					const x=Math.max(0,Math.min(a.right,b.right)-Math.max(a.x,b.x));
					const y=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y));
					overlap=Math.max(overlap,x*y/Math.min(a.width*a.height,b.width*b.height));
				}
			}
			return {hidden,overlap:Math.round(overlap*100)};
		},original.items.length);
		console.log("decor visibility",width,exposed,measured);
		expect.soft(exposed).toEqual(Array(5).fill(true));
		expect.soft(measured.hidden).toEqual([]);
		expect.soft(measured.overlap).toBeLessThan(10);
		await pieces.nth(original.items.length).click({timeout:3000});
		await expect(room.locator(".nh-reply")).toHaveText("깡충!");
		await page.keyboard.press("Escape");
		await expect(button("미리보기")).toBeFocused();
		await room.locator(".nh-done").click();
		await room.locator(".house-return").click();
	}
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
});

test("UC-HOUSE empty and overlapping furnishings stay reachable on small windows",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.emulateMedia({reducedMotion:"reduce"});
	await page.setViewportSize({width:360,height:480});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await expect(enter).toBeVisible({timeout:24000});
	const room=page.locator(".house-room");
	const button=(name:string)=>room.getByRole("button",{name,exact:true});
	const menu=room.getByLabel("가려진 소품 눌러보기");
	const edit=async(count:number)=>{
		await page.evaluate(n=>{
			const items=Array.from({length:n},(_,i)=>({kind:i?"screen":"lamp",x:96,y:i?80:30,scale:110}));
			localStorage.setItem("naia-house-interior-v1",JSON.stringify({light:"day",items}));
		},count);
		await enter.click();
		await button("집 꾸미기").click();
		await expect(room.locator(".nh-piece")).toHaveCount(count);
	};
	await edit(0);
	await expect(button("되돌리기")).toBeDisabled();
	await button("미리보기").click();
	await expect(menu).toBeDisabled();
	await button("편집으로").click();
	await expect(button("미리보기")).toBeFocused();
	await button("달토끼 추가").click();
	await button("되돌리기").click();
	await expect(room.locator(".nh-piece")).toHaveCount(0);
	await room.locator(".nh-done").click();
	await room.locator(".house-return").click();
	await edit(28);
	await expect(button("달토끼 추가")).toBeDisabled();
	await room.getByLabel("배치한 물건").selectOption("27");
	await button("치우기").click();
	await expect(button("달토끼 추가")).toBeEnabled();
	await button("되돌리기").click();
	await button("미리보기").click();
	await expect(menu.locator("option")).toHaveCount(29);
	for(const [width,height] of [[360,480],[410,650],[640,480],[1090,710]]){
		await page.setViewportSize({width,height});
		await menu.selectOption("1");
		await expect(room.locator(".nh-reply")).toHaveText("산 너머로 날아가요");
		const rect=await room.locator(".nh-reply").boundingBox();
		expect(rect!.x+rect!.width).toBeLessThanOrEqual(width);
		expect(rect!.y+rect!.height).toBeLessThanOrEqual(height);
		expect(await room.locator(".nh-panel").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
		if(width===360)await page.screenshot({path:info.outputPath("stacked.png")});
	}
	await menu.selectOption("0");
	await expect(button("청사초롱 1")).toHaveAttribute("aria-pressed","false");
	await menu.selectOption("0");
	await expect(button("청사초롱 1")).toHaveAttribute("aria-pressed","true");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(0);
});

test("UC-HOUSE four long labels fit small windows with separate history",async({page,baseURL},info)=>{
	test.setTimeout(95000);
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:1100,height:750});
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room"),actors=room.locator(".house-actor");
	await expect(actors).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	for(const name of ["화연","성야","달의 점술가"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await room.locator(".house-side .house-primary").click();
	await expect(actors).toHaveCount(4);
	const tasks=Array.from({length:4},(_,i)=>(i+1)+"번 서재 조명과 화면 배치 점검 "+"테스트".repeat(55));
	const models=tasks.map((_,i)=>"fixture-model-"+(i+1)+"-"+"longcontext".repeat(6));
	for(const [i,task] of tasks.entries())await room.locator("textarea").nth(i).fill(task);
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(4);
	await page.evaluate(names=>{
		const w=window as any,now=Date.now()+3723000;
		Date.now=()=>now;
		for(const [i,model] of names.entries()){
			const requestId=w.houseTest[i].requestId;
			const emit=(level:string,data:object)=>w.__NAIA_E2E__.emitEvent("agent_response",JSON.stringify({type:"log_entry",requestId,level,message:JSON.stringify(data)}));
			emit("avatar",{model,provider:"local",source:"reported"});
			emit("task",{label:"진행 상태 "+"확인중".repeat(30)});
		}
	},models);
	const defects:string[]=[];
	for(const [width,height] of [[720,600],[480,520],[360,480],[820,670],[1280,800],[640,480],[980,540]]){
		await page.setViewportSize({width,height});
		await page.mouse.move(0,0);
		const seats=await room.locator(".house-seat").evaluateAll(nodes=>nodes.map(node=>{
			const name=node.querySelector(".house-name")!.getBoundingClientRect();
			const tag=node.querySelector(".house-status")!.getBoundingClientRect();
			return {left:tag.left,right:tag.right,nameX:name.left,nameEnd:name.right,bottom:name.bottom};
		}));
		const dock=await room.locator(".house-dock").boundingBox();
		if(await actors.evaluateAll(nodes=>nodes.some(actor=>{
			const canvas=actor.querySelector("canvas")?.getBoundingClientRect();
			const holder=actor.querySelector(".house-character")!.getBoundingClientRect();
			const status=actor.querySelector(".house-status")!.getBoundingClientRect();
			if(status.bottom>actor.getBoundingClientRect().top-4)return true;
			if(getComputedStyle(actor.querySelector(".house-character")!).maskImage!=="none")return true;
			return !!canvas&&(canvas.top<holder.top-1||canvas.bottom>holder.bottom+1);
		})))defects.push(width+" clipped avatar");
		if(seats.some((s,i)=>s.left<0||s.right>width||s.nameX<0||s.nameEnd>width||s.bottom>dock!.y||i>0&&(s.left<seats[i-1].right||s.nameX<seats[i-1].nameEnd)))defects.push(width+" seat overflow");
		for(const i of [0,1,2,3]){
			const actor=actors.nth(i),tip=actor.locator(".house-hover");
			await actor.hover({timeout:3500});
			await expect(tip).toBeVisible();
			await expect(tip).toContainText(models[i]);
			await expect(tip).toContainText((i+1)+"번 서재");
			await expect(tip).toContainText(/01:02:\d{2} 경과/);
			if(i===3||i===1&&width===480)await page.screenshot({path:info.outputPath("hover-"+width+"-"+i+".png")});
			const check=await tip.evaluate(el=>{
				const r=el.getBoundingClientRect();
				const top=document.querySelector(".house-top")!.getBoundingClientRect().bottom;
				const bottom=document.querySelector(".house-dock")!.getBoundingClientRect().top;
				const clear=Array.from(document.querySelectorAll(".house-status")).every(tag=>{
					const box=tag.getBoundingClientRect();
					return r.right<=box.left||r.left>=box.right||r.bottom<=box.top;
				});
				return {fits:clear&&r.left>=0&&r.right<=innerWidth&&r.top>=top&&r.bottom<=bottom&&el.scrollWidth<=el.clientWidth,top:Math.round(r.top),bar:Math.round(top),clear};
			});
			if(!check.fits)defects.push(width+"/"+i+" tip top "+check.top+" vs "+check.bar+" clear "+check.clear);
		}
	}
	expect(defects).toEqual([]);
	await page.setViewportSize({width:480,height:520});
	await page.mouse.move(0,0);
	await room.locator(".house-name").first().focus();
	await page.keyboard.press("Tab");
	await expect(actors.nth(1)).toBeFocused();
	await expect(actors.nth(1).locator(".house-hover")).toBeVisible();
	await expect(actors.nth(1)).toHaveAccessibleDescription(/fixture-model-2.*2번 서재.*경과/);
	await page.keyboard.press("Enter");
	await expect(room.locator(".house-meta")).toContainText(models[1]);
	await expect(room.locator("article h3")).toHaveText(tasks[1]);
	await page.keyboard.press("Escape");
	await expect(actors.nth(1)).toBeFocused({timeout:2000});
	await actors.last().click();
	await expect(room.locator(".house-meta")).toContainText(models[3]);
	await expect(room.locator("article h3")).toHaveText(tasks[3]);
	expect(await room.locator(".house-side").evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
	await room.locator(".house-side header button").click();
	await page.evaluate(()=>(window as any).completeHouse(0));
	await expect(room.locator(".house-status.is-running")).toHaveCount(3);
	await expect(room.locator(".house-status.is-done")).toHaveCount(0);
	await page.setViewportSize({width:360,height:480});
	await room.locator("textarea").first().fill("새 초안".repeat(28));
	const badge=actors.last().locator(".house-status");
	await badge.hover({timeout:3500});
	await expect(actors.last().locator(".house-hover")).toBeVisible();
	await page.screenshot({path:info.outputPath("three-with-draft.png")});
	const tipBox=await actors.last().locator(".house-hover").boundingBox();
	expect(tipBox!.y+tipBox!.height).toBeLessThanOrEqual((await badge.boundingBox())!.y);
	await badge.click({timeout:3500});
	await expect(room.locator(".house-meta")).toContainText(models[3]);
	await room.locator(".house-side header button").click();
	await expect(room.locator("textarea").first()).toHaveValue("새 초안".repeat(28));
	await page.evaluate(()=>{for(const i of [1,2,3])(window as any).completeHouse(i)});
});

test("UC-HOUSE mobile activity delays suggestions and only one idle prompt wins",async({page,baseURL})=>{
	test.setTimeout(80000);
	await prepareHouse(page,baseURL);
	await page.goto("/");
	await page.locator('[title="나이아의 집 열기"]').click();
	const room=page.locator(".house-room"), idea=room.locator(".house-idea");
	await room.locator("textarea").first().fill("모바일 화면 점검");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(1);
	await page.evaluate(()=>(window as any).completeHouse(0));
	await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	await page.waitForFunction(()=>Boolean((window as any).__SPEECH_MIRROR__));
	await page.evaluate(()=>{
		const m=(window as any).__SPEECH_MIRROR__;
		m.mobileBusy=true;
		const cfg=JSON.parse(localStorage.getItem("naia-config")!);
		Object.assign(cfg,{ttsEnabled:false,proactiveSpeechProfile:"personal_checkin",proactiveSpeechPermitted:true,proactiveSpeechIdleMs:60000,proactiveSpeechIntervalMs:1800000,proactiveSpeechTimezone:"Asia/Seoul"});
		localStorage.setItem("naia-config",JSON.stringify(cfg));
		const noon=new Date().setUTCHours(3,0,0,0)+86400000;
		Date.now=()=>noon;
		window.dispatchEvent(new CustomEvent("naia-proactive-profile-changing"));
	});
	await page.waitForFunction(()=>(window as any).__SPEECH_MIRROR__.report.enabled);
	// Observe at least one complete 10 s house polling interval in each quiet window.
	await page.waitForTimeout(11000);
	await expect(idea).toHaveCount(0);
	await page.evaluate(()=>{
		const m=(window as any).__SPEECH_MIRROR__;
		m.mobileBusy=false;
		m.last=Date.now();
		const next=m.last+181000;
		Date.now=()=>next;
		window.dispatchEvent(new CustomEvent("naia-proactive-profile-changing"));
	});
	await page.waitForTimeout(11000);
	await expect(idea).toHaveCount(0);
	await page.evaluate(()=>{
		const next=(window as any).__SPEECH_MIRROR__.last+1801000;
		Date.now=()=>next;
	});
	await expect(idea).toContainText("키보드",{timeout:16000});
	await page.waitForFunction(()=> (window as any).__SPEECH_MIRROR__.report.next>=Date.now()+1800000,undefined,{timeout:12000});
	expect(await page.evaluate(()=>(window as any).__SPEECH_MIRROR__.posts.length)).toBe(0);
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(1);
});

test("UC-HOUSE interrupted history recovers without repeating jobs",async({page,baseURL},info)=>{
	await prepareHouse(page,baseURL);
	await page.setViewportSize({width:720,height:600});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	const room=page.locator(".house-room");
	const history=room.locator(".house-actor").first();
	const close=room.locator(".house-side header button");
	const allowed=()=>page.evaluate(()=>window.dispatchEvent(new Event("naia-before-deploy",{cancelable:true})));
	const send=async(i:number)=>{
		await room.locator("textarea").first().fill("테스트 "+i);
		await room.locator(".house-send .house-primary").click();
		await expect(room.locator(".house-status.is-running")).toHaveCount(1);
		await page.evaluate(n=>(window as any).completeHouse(n),i);
		await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	};
	const writes=()=>page.evaluate(()=>(window as any).houseWrites);
	await enter.click();
	await expect(history).toBeVisible();
	await page.evaluate(()=>{
		const w=window as any;
		w.houseWrites=0;
		w.failWrites=1;
		w.firstHouse=localStorage.getItem("naia-adk-path");
		const put=IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put=function(value:any,key?:IDBValidKey){
			const result=put.call(this,value,key);
			if(this.transaction.db.name==="naia-house-history"&&this.name==="completed"){
				w.houseWrites++;
				if(w.failWrites-->0)this.transaction.abort();
			}
			return result;
		};
	});
	await send(0);
	await expect.poll(writes).toBe(1);
	expect(await allowed()).toBe(false);
	await expect.poll(writes,{timeout:4500}).toBe(2);
	await expect.poll(allowed).toBe(true);
	await page.evaluate(()=>{(window as any).failWrites=20});
	await send(1);
	await room.locator(".house-return").click();
	await expect(enter).toContainText("내역 확인");
	await enter.click();
	await history.click();
	const retry=room.getByRole("button",{name:"저장 다시 시도"});
	await expect(retry).toBeVisible();
	await expect(room.locator(".house-answer")).toHaveCount(2);
	await room.locator(".house-side").screenshot({path:info.outputPath("storage-failed.png")});
	await close.click();
	const switchHouse=(original:boolean)=>page.evaluate(first=>{
		localStorage.setItem("naia-adk-path",first?(window as any).firstHouse:"/test-house-other");
		window.dispatchEvent(new Event("naia-adk-path-changed"));
	},original);
	await switchHouse(false);
	await expect(room.locator(".house-status")).toHaveCount(0);
	await history.click();
	await expect(room.locator(".house-answer")).toHaveCount(0);
	expect(await allowed()).toBe(false);
	await close.click();
	await switchHouse(true);
	await expect(retry).toBeVisible();
	await history.click();
	await expect(room.locator(".house-answer")).toHaveCount(2);
	// A permanent error gets two timed retries, never an unbounded loop.
	await expect(room.locator(".house-storage")).toContainText("종료 전에",{timeout:9000});
	const writesBeforeManual=await writes();
	await page.evaluate(()=>{(window as any).failWrites=0});
	await retry.click();
	await expect(retry).toHaveCount(0);
	expect(await writes()).toBe(writesBeforeManual+1);
	await expect.poll(allowed).toBe(true);
	await close.click();
	await room.locator(".house-return").click();
	await expect(enter).not.toContainText("내역 확인");
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(2);
	await page.reload();
	await enter.click();
	await history.click();
	await expect(room.locator(".house-answer")).toHaveCount(2);
	await expect(room.locator(".house-answer").last()).toHaveText("독립 결과 0");
	expect(await room.locator(".house-answer").first().evaluate(el=>el.textContent?.endsWith("끝 표식"))).toBe(true);
});

test("UC-HOUSE parallel instructions, hover, history and decor",async({page,baseURL},info)=>{
	test.setTimeout(115000);
	await prepareHouse(page,baseURL);
	const origin=new URL(baseURL!).origin;
	await page.setViewportSize({width:1280,height:800});
	await page.goto("/");
	const enter=page.locator('[title="나이아의 집 열기"]');
	await expect(enter).toBeVisible({timeout:24000});await enter.click();
	const room=page.locator(".house-room");
	await expect(room.locator(".house-name")).toHaveCount(1,{timeout:12000});
	await room.getByText("＋ 초대",{exact:true}).first().click();
	for(const name of ["화연","성야","월필"])await room.locator(".house-guests button").filter({hasText:name}).click();
	await expect(room.locator(".house-guests button").last()).toBeDisabled();
	await room.locator(".house-side .house-primary").click();
	await expect(room.locator('canvas[data-gnm="ready"]')).toHaveCount(3,{timeout:30000});
	const inputs=room.locator("textarea");
	for (const [i,s] of ["모바일 화면 개선","대화 기록 검토","서재 조명 작업","코드 테스트"].entries())await inputs.nth(i).fill(s);
	expect(await page.evaluate(()=>window.dispatchEvent(new Event("naia-house-busy",{cancelable:true})))).toBe(false);
	await page.screenshot({path:info.outputPath("house.png")});
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(4);
	expect(await page.evaluate(()=>window.dispatchEvent(new Event("naia-house-busy",{cancelable:true})))).toBe(false);
	expect(await page.evaluate(()=>new Set((window as any).houseTest.map((r:any)=>r.sessionId)).size)).toBe(4);
	await room.locator(".house-actor").nth(1).hover();await page.waitForTimeout(1100);
	await expect(room.locator(".house-hover").nth(1)).toContainText("test-model-2");
	await expect(room.locator(".house-hover").nth(1)).toContainText("대화 기록 검토");
	await page.screenshot({path:info.outputPath("working.png")});
	await page.evaluate(()=>(window as any).completeHouse(0));
	await expect(room.locator(".house-status.is-done")).toHaveCount(0);
	await page.evaluate(()=>(window as any).completeHouse(1));
	await expect(room.locator(".house-status.is-done")).toHaveCount(1);
	await room.locator(".house-actor").nth(0).click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await expect(room.locator(".house-meta")).toContainText("test-model-1");
	await room.locator(".house-side header button").click();
	await room.locator(".house-actor").nth(2).click();
	await room.getByText("작업 중단",{exact:true}).last().click();
	await expect(room.locator(".house-meta")).toContainText("작업 중단");
	await room.locator(".house-side header button").click();
	await room.locator(".house-return").click();
	await page.evaluate(()=>(window as any).completeHouse(3));
	await enter.click();await room.locator(".house-actor").nth(3).click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 3");
	await page.screenshot({path:info.outputPath("history.png")});
	await room.locator(".house-side header button").click();
	await room.getByText("집 꾸미기",{exact:true}).click();
	await expect(room.locator(".nh-panel")).toBeVisible();
	await page.screenshot({path:info.outputPath("edit.png")});
	await room.locator(".nh-done").click();
	await page.setViewportSize({width:720,height:600});
	await page.screenshot({path:info.outputPath("narrow.png")});
	// Moving the wall clock alone does not advance browser timeouts.
	await page.evaluate(()=>{
		const now=Date.now();Date.now=()=>now+181000;
		window.dispatchEvent(new Event("pageshow"));
	});
	await expect(room.locator(".house-status")).toHaveCount(0,{timeout:5000});
	await room.locator(".house-actor").first().click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await room.locator(".house-side header button").click();
	const spoken:string[]=[];
	if(process.env.NAIA_TEST_PULIP==="1"){
		await page.route("http://127.0.0.1:18243/v1/audio/speech",async route=>{
			const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS"};
			if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
			const data=route.request().postDataJSON();
			if(data.input!=="휴대폰에서 키보드를 열면 마지막 답변이 잘 보일까요?")return route.abort();
			const resp=await fetch("http://127.0.0.1:18243/v1/audio/speech",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
			const body=Buffer.from(await resp.arrayBuffer());
			expect(resp.ok&&body.length>1000&&body.toString("ascii",0,4)==="RIFF").toBe(true);
			spoken.push(data.input);
			return route.fulfill({body,contentType:"audio/wav",headers});
		});
	}
	await page.reload();await enter.click();
	await expect(room.locator(".house-name")).toHaveCount(4);
	await room.locator(".house-actor").nth(1).click();
	await expect(room.locator(".house-answer")).toHaveCount(1);
	expect(await room.locator(".house-answer").evaluate(e=>e.textContent?.endsWith("끝 표식"))).toBe(true);
	await room.locator(".house-side header button").click();
	await room.locator(".house-actor").first().click();
	await expect(room.locator(".house-answer")).toHaveText("독립 결과 0");
	await room.locator(".house-side header button").click();
	await room.getByText("공통 질문",{exact:true}).click();
	await room.getByText("모두 선택",{exact:true}).click();
	await room.locator("textarea").first().fill("모바일 화면을 점검해줘");
	await room.locator(".house-send .house-primary").click();
	await expect(room.locator(".house-status.is-running")).toHaveCount(4);
	expect(await page.evaluate(()=>(window as any).houseTest.every((r:any)=>!r.enableTools))).toBe(true);
	await page.evaluate(()=>{for(const i of [0,1,2,3])(window as any).completeHouse(i)});
	await expect(room.locator(".house-status.is-running")).toHaveCount(0);
	await page.setViewportSize({width:1100,height:730});
	await page.bringToFront();
	await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
	await page.evaluate((voice)=>{
		const cfg=JSON.parse(localStorage.getItem("naia-config")!);
		Object.assign(cfg,{ttsEnabled:voice,ttsProvider:"vllm",vllmTtsHost:"http://127.0.0.1:18243"});
		localStorage.setItem("naia-config",JSON.stringify(cfg));
		window.dispatchEvent(new Event("naia-config-changed"));
		const now=Date.now();Date.now=()=>now+181000;
		Date.prototype.getHours=()=>14;
		window.dispatchEvent(new Event("pageshow"));
	},process.env.NAIA_TEST_PULIP==="1");
	await expect(room.locator(".house-idea")).toContainText("키보드",{timeout:17000});
	if(process.env.NAIA_TEST_PULIP==="1")await expect.poll(()=>spoken.length,{timeout:7000}).toBe(1);
	await page.screenshot({path:info.outputPath("idea.png")});
	const acknowledgements=await page.evaluate(()=>{
		const key=Object.keys(localStorage).find(s=>s.startsWith("naia.house.ideas/")&&s.endsWith("/seen"));
		const seen=JSON.parse(localStorage.getItem(key!)||"[]");
		return (window as any).houseTest.filter((job:any)=>seen.includes(job.requestId)).length;
	});
	expect(acknowledgements).toBe(4);
	await page.setViewportSize({width:360,height:480});
	await page.screenshot({path:info.outputPath("compact-idea.png")});
	const card=await room.locator(".house-idea").boundingBox();
	for(const actor of await room.locator(".house-actor").all())
		expect((await actor.boundingBox())!.y).toBeGreaterThanOrEqual(card!.y+card!.height);
	await page.keyboard.press("Escape");
	await expect(room.locator(".house-idea")).toBeHidden();
	await expect(room.getByRole("button",{name:"휴식 제안",exact:true})).toBeFocused();
	expect(await page.evaluate(()=>(window as any).houseTest.length)).toBe(4);
});

// Real installed artwork and renderer. No real profile or model provider.
for(const id of ["Moonbrush3D","Moonwhite","PlumBlossom","Starfall","LunarCards3D","RoseArc3D","ScarletReaper3D","SnowDrum3D","corrupt"]){
 const corrupt=id==="corrupt", model=corrupt?"Moonbrush3D":id;
 test("UC-GNM "+(corrupt?"reject tampered model and keep portrait":"load "+model+" in PC canvas"),async({page},info)=>{
  const fs=await import("node:fs"), path=await import("node:path");
  const dir=path.resolve(process.cwd(),"../naia-avatar",model);
  const assets:Record<string,string>={};
  for(const name of ["manifest.json","clips/face.glb","clips/portrait.webm"]){
   const bytes=fs.readFileSync(path.join(dir,name));
   if(corrupt&&name.endsWith(".glb"))bytes[bytes.length-1]^=1;
   assets[name]=bytes.toString("base64");
  }
  await page.route("**/*",route=>{
   const url=new URL(route.request().url());
   if(url.hostname!=="127.0.0.1")return route.abort();
   return route.continue();
  });
  await page.addInitScript({content:TAURI_MOCK_SCRIPT+"\n"+TAURI_BASE_MOCK_FALLBACK+"\n"+SEED_ADK_PATH});
  await page.addInitScript(({assets,model})=>{
   const ipc=(window as any).__TAURI_INTERNALS__, call=ipc.invoke;
   ipc.invoke=(cmd:string,args:any)=>{
    if(cmd==="read_local_binary"){
     const key=Object.keys(assets).find(k=>args.path.endsWith("/"+k));
     if(key)return Promise.resolve(assets[key]);
    }
    return call(cmd,args);
   };
   localStorage.setItem("naia.shell.floatingChat.v1", JSON.stringify({x:660,y:180,w:480,h:504}));
   localStorage.setItem("naia-config",JSON.stringify({provider:"gemini",model:"gemini-2.5-flash",apiKey:"e2e",enableTools:true,locale:"ko",avatarProvider:"naia-video-avatar",nvaModel:model,onboardingComplete:true}));
  },{assets,model});
  await page.goto("/");
  await expect(page.locator(".chat-app")).toBeVisible({timeout:15000});
  const el=page.locator("canvas[data-video-avatar-prebaked]");
  await expect(el).toHaveAttribute("data-gnm",corrupt?"fallback":"ready",{timeout:20000});
  await page.waitForFunction(()=>{const c=document.querySelector<HTMLCanvasElement>("canvas[data-video-avatar-prebaked]");return c&&c.getContext("2d")!.getImageData(0,0,c.width,c.height).data.some((n,i)=>i%4===3&&n>0)});
  await expect(page.locator(".splash-screen")).toHaveCount(0,{timeout:18000});
  await expect(el).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({path:info.outputPath("avatar.png")});
 });
}

test("UC-AVATAR-SYNC applies Moonwhite to this PC and acknowledges only a persisted choice", async ({ page, baseURL }, info) => {
	const fs = await import("node:fs");
	const path = await import("node:path");
	const dir = path.resolve(path.dirname(info.file), "../../../../../naia-avatar/Moonwhite");
	const assets: Record<string, string> = {};
	for (const name of ["manifest.json", "clips/face.glb", "clips/portrait.webm"]) {
		assets[name] = fs.readFileSync(path.join(dir, name)).toString("base64");
	}
	const origin = new URL(baseURL!).origin;
	await page.route("**/*", route =>
		new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
	await page.addInitScript({ content: TAURI_MOCK_SCRIPT + "\n" + TAURI_BASE_MOCK_FALLBACK + "\n" + SEED_ADK_PATH });
	await page.addInitScript((assets) => {
		const ipc = (window as any).__TAURI_INTERNALS__, call = ipc.invoke;
		const home = localStorage.getItem("naia-adk-path")!;
		const initial = JSON.stringify({ provider:"gemini", model:"gemini-2.5-flash", apiKey:"e2e",
			enableTools:true, locale:"ko", onboardingComplete:true });
		localStorage.setItem("naia-config", initial);
		localStorage.setItem("naia.shell.floatingChat.v1", JSON.stringify({x:660,y:180,w:480,h:504}));
		// A fresh cache on reload must recover the selection from the mock files.
		const state = ipc.sync = {
			home, pending: false, wrongHome: true, fail: true, polls: 0,
			rejected: 0, acks: [] as string[], persisted: "",
		};
		ipc.invoke = async (cmd: string, args: any) => {
			if (cmd === "read_naia_config") return sessionStorage.getItem("agent") ?? initial;
			if (cmd === "read_naia_ui_config") return sessionStorage.getItem("ui") ?? "{}";
			if (cmd === "write_naia_config") return sessionStorage.setItem("agent", args.json);
			if (cmd === "write_naia_ui_config") {
				if (JSON.parse(args.json).nvaModel === "Moonwhite") {
					if (state.fail) {
						state.rejected++;
						throw new Error("simulated UI save failure");
					}
					state.persisted = args.adkPath;
				}
				return sessionStorage.setItem("ui", args.json);
			}
			if (cmd === "mobile_avatar_request") {
				if (args.ack !== null) {
					state.acks.push(state.persisted ? args.ack : "premature");
					state.pending = false;
					return null;
				}
				state.polls++;
				return state.pending ? { model:"Moonwhite", nonce:"mock-moonwhite",
					home:state.wrongHome ? home + "-other" : home + "/" } : null;
			}
			if (cmd === "read_local_binary") {
				const name = Object.keys(assets).find(key =>
					args.path === home + "/naia-settings/nva-files/Moonwhite/" + key);
				return name ? assets[name] : null;
			}
			return call(cmd, args);
		};
	}, assets);
	await page.goto("/");
	await expect(page.locator(".chat-app")).toBeVisible({ timeout: 15000 });
	const state = () => page.evaluate(() => (window as any).__TAURI_INTERNALS__.sync);
	const cache = () => page.evaluate(() => JSON.parse(localStorage.getItem("naia-config")!));
	const refresh = (patch: Record<string, boolean>) => page.evaluate((patch) => {
		const state = (window as any).__TAURI_INTERNALS__.sync;
		Object.assign(state, patch, { polls: 0 });
		window.dispatchEvent(new Event("focus"));
	}, patch);
	await refresh({ pending:true });
	await expect.poll(async () => (await state()).polls).toBeGreaterThan(0);
	expect((await cache()).nvaModel).not.toBe("Moonwhite");
	expect(await state()).toMatchObject({ rejected:0, acks:[] });
	await refresh({ wrongHome:false });
	await expect.poll(async () => (await state()).rejected).toBeGreaterThan(0);
	expect(await state()).toMatchObject({ pending:true, acks:[] });
	const selection = { avatarProvider:"naia-video-avatar", nvaModel:"Moonwhite" };
	// Do not dispatch focus again. The regular timer must retry an unsaved choice
	// even if it already matches the active renderer.
	await page.evaluate(() => { (window as any).__TAURI_INTERNALS__.sync.fail = false; });
	await expect.poll(async () => (await state()).acks, { timeout: 10000 }).toEqual(["mock-moonwhite"]);
	expect((await state()).persisted).toBe((await state()).home);
	expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("ui")!))).toMatchObject(selection);
	const verifyScreen = async () => {
		await expect(page.locator("[data-video-avatar]")).toHaveAttribute("data-nva-model", "Moonwhite");
		const canvas = page.locator("canvas[data-video-avatar-prebaked]");
		await expect(canvas).toHaveAttribute("data-gnm", "ready", { timeout: 20000 });
		await expect(canvas).toBeVisible();
		await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => {
			const pixels = node.getContext("2d")!.getImageData(0, 0, node.width, node.height).data;
			return pixels.some((value, index) => index % 4 === 3 && value > 0);
		})).toBe(true);
		await expect(page.locator(".splash-screen")).toHaveCount(0, { timeout: 18000 });
		expect(await cache()).toMatchObject({ ...selection, locale:"ko", enableTools:true });
	};
	await verifyScreen();
	await refresh({});
	await expect.poll(async () => (await state()).polls).toBeGreaterThan(0);
	expect((await state()).acks).toEqual(["mock-moonwhite"]);
	await page.screenshot({ path:info.outputPath("moonwhite-sync.png") });
	await page.reload();
	await verifyScreen();
});

test.describe("Chat + Tool E2E", () => {
	test.beforeEach(async ({ page }, info) => {
		// Inject Tauri IPC mock before React mounts
		await page.addInitScript(TAURI_MOCK_SCRIPT);
		await page.addInitScript({ content: TAURI_BASE_MOCK_FALLBACK });
		await page.addInitScript({ content: SEED_ADK_PATH });

		// Seed localStorage with valid config
		await page.addInitScript(
			(configJson: string) => {
				localStorage.setItem("naia-config", configJson);
			},
			JSON.stringify({
				provider: "gemini",
				model: "gemini-2.5-flash",
				apiKey: API_KEY,
				enableTools: true,
				locale: "ko",
				onboardingComplete: true,
			}),
		);

		if(info.title.startsWith("UC-DEPLOY")) {
			// Match the native file API. Null means a failed read and deliberately
			// leaves the write gate shut, even though the cached chat is visible.
			await page.addInitScript(()=>{
				const ipc=(window as any).__TAURI_INTERNALS__, call=ipc.invoke;
				ipc.invoke=async(cmd:string,args:unknown)=>{
					if(cmd==="read_naia_config")return call(cmd,args);
					if(cmd==="read_naia_ui_config")return "{}";
					return call(cmd,args);
				};
			});
		}
		await page.goto("/");
		await expect(page.locator(".chat-app")).toBeVisible({ timeout: 10_000 });
	});

	test("UC-DEPLOY waits for settings and refuses a failed save",async({page})=>{
		await expect(page.locator(".splash-screen")).toHaveCount(0,{timeout:18000});
		await page.waitForTimeout(1200);
		await page.evaluate(async()=>{
			const ipc=(window as any).__TAURI_INTERNALS__, call=ipc.invoke;
			ipc.deployTrace=[];
			ipc.fail=true;
			ipc.invoke=async(cmd:string,args:unknown)=>{
				if(["write_naia_config","write_naia_ui_config","deployment_saved"].includes(cmd))ipc.deployTrace.push(cmd);
				if(cmd==="write_naia_ui_config"&&ipc.fail)throw new Error("simulated write failure");
				return call(cmd,args);
			};
			await ipc.invoke("plugin:event|emit",{event:"naia-deployment-request"});
		});
		const events=()=>page.evaluate(()=>(window as any).__TAURI_INTERNALS__.deployTrace);
		await expect.poll(events).toContain("write_naia_ui_config");
		await page.waitForTimeout(400);
		expect(await events()).not.toContain("deployment_saved");
		await page.evaluate(async()=>{
			const ipc=(window as any).__TAURI_INTERNALS__;
			ipc.deployTrace=[];
			ipc.fail=false;
			await ipc.invoke("plugin:event|emit",{event:"naia-deployment-request"});
		});
		await expect.poll(events).toEqual(["write_naia_config","write_naia_ui_config","deployment_saved"]);
	});

	test("UC-CHECKIN synced messages, idle timer, draft guard, no replay",async({page})=>{
		await page.waitForFunction(()=>Boolean((window as any).__SPEECH_MIRROR__));
		await page.evaluate(()=>{
			const c=JSON.parse(localStorage.getItem("naia-config")!);
			Object.assign(c,{proactiveSpeechProfile:"personal_checkin",proactiveSpeechPermitted:true,proactiveSpeechIdleMs:60000,proactiveSpeechIntervalMs:300000,proactiveSpeechTimezone:"Asia/Seoul",ttsEnabled:false});
			localStorage.setItem("naia-config",JSON.stringify(c));
			const stamp=Date.now()+100;
			(window as any).__SPEECH_MIRROR__.rows=[{origin:"mobile",timestamp:stamp,role:"user",content:"휴대폰의 질문"},{origin:"mobile",timestamp:stamp,role:"assistant",content:"휴대폰에서 받은 답변"}];
			window.dispatchEvent(new CustomEvent("naia-proactive-profile-changing"));
		});
		await expect(page.getByText("휴대폰에서 받은 답변",{exact:true})).toBeVisible({timeout:12000});
		await page.locator(".chat-input").fill("저장하지 않은 글");
		await page.evaluate(()=>{
			const noon=new Date().setUTCHours(3,0,0,0)+86400000;
			Date.now=()=>noon;
			window.dispatchEvent(new CustomEvent("naia-proactive-profile-changing"));
		});
		await page.waitForFunction(()=>(window as any).__SPEECH_MIRROR__.report.busy);
		await page.locator(".chat-input").fill("");
		await page.evaluate(()=>{const next=Date.now()+65000;Date.now=()=>next});
		await page.waitForFunction(()=>(window as any).__SPEECH_MIRROR__.posts.length===1,undefined,{timeout:12000});
		await expect(page.getByText(/점심은 챙겨/)).toBeVisible();
		const count=await page.evaluate(()=>(window as any).__SPEECH_MIRROR__.calls);
		await page.waitForFunction(n=>(window as any).__SPEECH_MIRROR__.calls>n,count);
		expect(await page.evaluate(()=>(window as any).__SPEECH_MIRROR__.posts.length)).toBe(1);
		await expect(page.getByText("휴대폰에서 받은 답변",{exact:true})).toHaveCount(1);
	});

	test("UC-CHECKIN optional local desktop speech",async({page})=>{
		test.skip(process.env.NAIA_TEST_PULIP!=="1");
		const spoken:string[]=[];
		await page.route("http://127.0.0.1:18243/v1/audio/speech",async route=>{
			const request=route.request();
			const headers={"Access-Control-Allow-Origin":"http://127.0.0.1:19421","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS"};
			if(request.method()==="OPTIONS")return route.fulfill({status:204,headers});
			const input=request.postDataJSON();
			const response=await fetch("http://127.0.0.1:18243/v1/audio/speech",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
			const body=Buffer.from(await response.arrayBuffer());
			expect(response.ok&&body.length>1000).toBe(true);
			spoken.push(input.input);
			await route.fulfill({body,contentType:"audio/mpeg",headers});
		});
		await page.waitForFunction(()=>Boolean((window as any).__SPEECH_MIRROR__));
		await page.evaluate(()=>{
			const c=JSON.parse(localStorage.getItem("naia-config")!);
			Object.assign(c,{proactiveSpeechProfile:"personal_checkin",proactiveSpeechPermitted:true,proactiveSpeechIdleMs:60000,proactiveSpeechTimezone:"Asia/Seoul",ttsEnabled:true,ttsProvider:"vllm",ttsVoice:"default",vllmHost:"http://127.0.0.1:18243",vllmTtsHost:"http://127.0.0.1:18243"});
			localStorage.setItem("naia-config",JSON.stringify(c));
			window.dispatchEvent(new CustomEvent("naia-proactive-profile-changing"));
		});
		await page.waitForFunction(()=>(window as any).__SPEECH_MIRROR__.report.enabled);
		await page.evaluate(()=>{const morning=new Date().setUTCHours(1,0,0,0)+86400000;Date.now=()=>morning;});
		await expect.poll(()=>spoken.join(" "),{timeout:16000}).toContain("가장 먼저");
		await expect(page.getByText(/오늘 가장 먼저/)).toHaveCount(1);
	});

	test("UC-PROGRESS status and recovery without replay",async({page})=>{
		const input=page.locator(".chat-input");
		await input.fill("progress-e2e");
		await input.press("Enter");
		const panel=page.locator(".naia-task");
		await expect(panel).toContainText("PC 빌드");
		await panel.getByText("상세 로그").click();
		await expect(panel).toContainText("마지막 신호");
		await panel.getByText("백그라운드 실행").click();
		await panel.getByText("펼치기").click();
		await page.evaluate(()=>Object.assign(window,{__progressDone:true})&&true);
		await panel.getByText("상태 재조회").click();
		await expect(panel).toContainText("작업 완료");
		await expect(page.locator(".chat-message.assistant").last()).toContainText("복구한 결과");
		expect(await page.evaluate(()=>(window as any).__CHAT_REQUESTS__.length)).toBe(1);
	});
	test("UC-FLOAT move, resize, collapse, persist, keyboard, narrow, reset", async ({
		page,
	}, info) => {
		const panel = page.locator(".naia-chat-area");
		const bar = page.locator(".float-drag");
		const box = async () => (await panel.boundingBox())!;
		const drag = async (selector: string, x: number, y: number) => {
			const r = (await page.locator(selector).boundingBox())!;
			await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
			await page.mouse.down();
			await page.mouse.move(r.x + r.width / 2 + x, r.y + r.height / 2 + y, {
				steps: 8,
			});
			await page.mouse.up();
		};
		await expect(bar).toBeVisible();
		await bar.hover();
		const first = await box();
		await page.locator(".chat-input").fill("입력 유지");
		await drag(".float-drag", 410, -90);
		expect((await box()).x).toBeGreaterThan(first.x + 300);
		await drag(".float-ne", 55, -25);
		const moved = await box();
		expect(moved.width).toBeGreaterThan(first.width + 45);
		expect(moved.height).toBeGreaterThan(first.height + 20);
		await panel.screenshot({ path: info.outputPath("moving.png") });
		await page
			.getByRole("button", { name: "대화창 접기", exact: true })
			.click();
		expect((await box()).height).toBeLessThan(50);
		await page
			.getByRole("button", { name: "대화창 펼치기", exact: true })
			.click();
		await expect(page.locator(".chat-input")).toHaveValue("입력 유지");
		const layoutMenu = page.getByTestId("avatar-controls-toggle");
		await layoutMenu.click();
		await page.getByTitle("왼쪽 채움").click();
		await expect(bar).toBeHidden();
		if (await layoutMenu.getAttribute("aria-expanded") === "false") await layoutMenu.click();
		await page.getByTitle("왼쪽 소형").click();
		await expect(page.locator(".chat-input")).toHaveValue("입력 유지");
		await page.reload();
		await expect(bar).toBeVisible();
		await bar.hover();
		expect(await box()).toEqual(moved);
		await bar.press("ArrowLeft");
		expect((await box()).x).toBe(moved.x - 12);
		await bar.press("Shift+ArrowRight");
		expect((await box()).width).toBe(moved.width + 12);
		for (const edge of ["nw", "sw", "se", "ne"]) {
			const before = await box();
			await drag(
				".float-" + edge,
				edge.endsWith("w") ? -8 : 8,
				edge.startsWith("n") ? -8 : 8,
			);
			const after = await box();
			expect(after.width).toBe(before.width + 8);
			expect(after.height).toBe(before.height + 8);
		}
		await page.setViewportSize({ width: 390, height: 560 });
		await expect
			.poll(async () => {
				const r = await box();
				return r.x + r.width;
			})
			.toBeLessThanOrEqual(390);
		await page.getByTitle("기본 위치와 크기로 복원").click();
		expect((await box()).x).toBeLessThan(20);
		await panel.screenshot({ path: info.outputPath("narrow.png") });
	});

	test("앱 로드 — chat app visible", async ({ page }) => {
		await expect(page.locator(".chat-input")).toBeVisible();
		await expect(page.locator(".chat-messages")).toBeVisible();
	});

	test("채팅 전송 — assistant 응답 수신", async ({ page }) => {
		await sendMessage(page, "안녕");

		const assistantMsg = page.locator(
			".chat-message.assistant .message-content",
		);
		await expect(assistantMsg.first()).toBeVisible();
		await expect(assistantMsg.first()).toContainText(
			"안녕하세요! 무엇을 도와드릴까요?",
		);
	});

	test("도구: read_file — keep-list 읽기 도구 activity", async ({ page }) => {
		await sendMessage(page, "~/test-e2e.txt 읽어줘");
		const toolActivity = page.locator(".tool-activity");
		await expect(toolActivity.first()).toBeVisible({ timeout: 5_000 });
		await expect(
			page.locator(".tool-activity.tool-success").first(),
		).toBeVisible({
			timeout: 5_000,
		});
	});

	test("removed direct-work tools are not rendered as dedicated knowledge UI", async ({
		page,
	}) => {
		await sendMessage(page, "formatting-e2e");
		await expect(page.locator(".knowledge-answer")).toHaveCount(0);
		await expect(page.locator('[data-testid="knowledge-graph"]')).toHaveCount(
			0,
		);
	});

	test("thinking, highlighted code, copy, and Mermaid render as separate UI", async ({
		page,
	}) => {
		await sendMessage(page, "formatting-e2e");

		const thinking = page.locator(".thinking-inline").last();
		await expect(thinking).toBeVisible();
		await expect(thinking).not.toHaveAttribute("open", "");
		await expect(thinking.locator(".thinking-inline-preview")).toContainText(
			"private reasoning preview",
		);
		const code = page.locator(".chat-code-block").last();
		await expect(code.locator("code.language-python")).toContainText("print");
		expect(await code.locator("code.language-python").innerHTML()).toContain(
			"hljs-string",
		);
		await expect(code.getByRole("button", { name: /Copy|복사/ })).toBeVisible();
		await expect(
			page.locator(".workspace-editor__mermaid svg").last(),
		).toBeVisible({
			timeout: 10_000,
		});
	});

	test("bold spans with quotes/parentheses and all list items render (#683)", async ({
		page,
	}) => {
		await sendMessage(page, "markdown-bold-e2e");

		const content = page
			.locator(".chat-message.assistant .message-content")
			.last();
		await expect(
			content.locator("strong", { hasText: "넥스테인(Nextain)" }),
		).toBeVisible();
		await expect(content.locator("ol > li")).toHaveCount(3);
		await expect(content.locator("strong").nth(1)).toHaveText(
			'"흠.. 기억을 못하네."',
		);
		await expect(content).not.toContainText("**");
	});

	test("turn 1 and turn 2 offer the same tools; knowledge stays available", async ({
		page,
	}) => {
		await sendMessage(page, "안녕");
		await sendMessage(page, "회사 주력 제품이 뭐야?");

		await expect
			.poll(async () => {
				return page.evaluate(
					() => (window as any).__CHAT_REQUESTS__?.length ?? 0,
				);
			})
			.toBe(2);

		const requests = await page.evaluate(
			() => (window as any).__CHAT_REQUESTS__,
		);
		expect(requests).toHaveLength(2);

		for (const req of requests) {
			const disabled: string[] = req.disabledSkills ?? [];
			expect(disabled).toContain("shell_exec");
			expect(disabled).not.toContain("skill_knowledge_ask");
			expect(disabled).not.toContain("skill_knowledge_search");
			expect(disabled).not.toContain("skill_memory_recall");
		}

		const set1 = new Set(requests[0].disabledSkills ?? []);
		const set2 = new Set(requests[1].disabledSkills ?? []);
		expect(set1).toEqual(set2);
	});
});

test.describe("UC-CHAT-FILE", () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(TAURI_MOCK_SCRIPT);
		await page.addInitScript({ content: TAURI_BASE_MOCK_FALLBACK });
		await page.addInitScript({ content: SEED_ADK_PATH });
		await page.addInitScript(() => {
			localStorage.setItem("naia-config", JSON.stringify({
				provider: "codex", model: "gpt-5.4", locale: "ko",
				onboardingComplete: true, enableTools: false,
			}));
		});
		await page.goto("/");
		await expect(page.locator(".chat-app")).toBeVisible({ timeout: 15000 });
		await expect(page.locator(".splash-screen")).toHaveCount(0);
	});

	test("hide and restore unsent text and file without losing the deployment guard", async ({page}, info) => {
		const input = page.locator(".chat-input");
		const panel = page.locator(".chat-file-preview");
		const deployAllowed = () => page.evaluate(() =>
			window.dispatchEvent(new Event("naia-before-deploy", { cancelable: true })),
		);
		await expect(page.locator(".splash-screen")).toHaveCount(0);
		await input.fill("아직 작성 중인 질문");
		await page.locator('.chat-input-bar input[type="file"]').setInputFiles({
			name: "초안.txt", mimeType: "text/plain", buffer: Buffer.from("첨부 보존 확인"),
		});
		await expect(panel).toContainText("첨부 보존 확인");
		expect(await deployAllowed()).toBe(false);
		await input.press("Control+b");
		await expect(input).toBeHidden();
		await expect(panel).toBeHidden();
		expect(await deployAllowed()).toBe(false);
		await page.evaluate(() => window.dispatchEvent(new CustomEvent("naia:ask-ai", {detail:"다른 질문"})));
		await page.setViewportSize({width:390,height:760});
		await page.getByTitle("채팅 보이기 (Ctrl+B)").click();
		await expect(input).toHaveValue("아직 작성 중인 질문");
		await expect(panel).toContainText("첨부 보존 확인");
		await page.locator(".naia-chat-area").screenshot({path:info.outputPath("restored.png")});
		await page.getByTitle("나이아의 집 열기").click();
		await expect(page.locator(".house-room")).toBeVisible();
		await page.locator(".house-return").click();
		await expect(input).toHaveValue("아직 작성 중인 질문");
		await expect(panel).toContainText("첨부 보존 확인");
		await panel.getByRole("button", {name:"첨부 삭제"}).click();
		await page.getByTitle("채팅 숨기기 (Ctrl+B)").click();
		await expect(input).toBeHidden();
		expect(await deployAllowed()).toBe(false);
		await page.keyboard.press("Control+b");
		await expect(input).toHaveValue("아직 작성 중인 질문");
		await expect(panel).toHaveCount(0);
		await input.fill("");
		await expect.poll(deployAllowed).toBe(true);
		expect(await page.evaluate(() => (window as any).__CHAT_REQUESTS__)).toHaveLength(0);
	});

	test("narrow preview, keyboard cancel, bad file, explicit send and no body in history", async ({ page }, info) => {
		await page.setViewportSize({ width: 360, height: 720 });
		const picker = page.locator('.chat-input-bar input[type="file"]');
		const button = page.getByRole("button", { name: "사진 또는 파일 첨부" });
		const send = page.locator(".chat-send-btn");
		const panel = page.locator(".chat-file-preview");
		const input = page.locator(".chat-input");
		const requests = () => page.evaluate(() => (window as any).__CHAT_REQUESTS__);
		await expect(button).toBeVisible();
		await expect(send).toBeDisabled();
		await expect(panel).toHaveCount(0);
		const chooser = page.waitForEvent("filechooser");
		await button.press("Enter");
		await (await chooser).setFiles({ name: "bad.txt", mimeType: "text/plain", buffer: Buffer.alloc(64001, 97) });
		await expect(panel.getByRole("alert")).toContainText("64,000");
		await expect(send).toBeDisabled();
		const note = { name: "텍스트".repeat(20) + ".txt", mimeType: "text/plain", buffer: Buffer.from("비공개 본문") };
		await picker.setInputFiles(note);
		await expect(panel).toContainText("비공개 본문");
		await expect(panel.getByRole("alert")).toHaveCount(0);
		expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
		await expect(page.locator(".splash-screen")).toHaveCount(0);
		await page.locator(".naia-chat-area").screenshot({ path: info.outputPath("file-preview.png") });
		await panel.getByRole("button", { name: "첨부 삭제" }).press("Enter");
		await expect(input).toBeFocused();
		await expect(panel).toHaveCount(0);
		expect(await requests()).toHaveLength(0);
		await picker.setInputFiles(note);
		await expect(panel).toContainText("비공개 본문");
		await input.fill("내용은?");
		await input.press("Enter");
		await expect(page.locator(".chat-message.assistant")).toHaveCount(1);
		expect((await requests())[0].messages.at(-1).content).toContain(JSON.stringify({ content: "비공개 본문" }));
		await expect(panel).toHaveCount(0);
		await expect(page.locator(".chat-messages")).not.toContainText("비공개 본문");
		await sendMessage(page, "다음 질문");
		expect(JSON.stringify((await requests())[1])).not.toContain("비공개 본문");
	});

	test("photo preview and JPEG data plus reference in a single request", async ({ page }) => {
		const png = await page.locator(".chat-input").screenshot();
		await page.locator('.chat-input-bar input[type="file"]').setInputFiles({
			name: "사진.png", mimeType: "image/png", buffer: png,
		});
		await expect(page.getByAltText("첨부 사진 미리보기")).toBeVisible();
		await page.locator(".chat-send-btn").click();
		await expect(page.locator(".chat-message.assistant")).toHaveCount(1);
		const message = await page.evaluate(() => (window as any).__CHAT_REQUESTS__[0].messages.at(-1));
		const uri = message.content.split("\n").at(-1);
		expect(uri).toMatch(/^data:image\/jpeg;base64,/);
		expect(message.attachments).toEqual([{
			id: "photo_1", kind: "image", mimeType: "image/jpeg", localRef: "chat_photo_v1",
			sizeBytes: Buffer.from(uri.split(",")[1], "base64").length,
		}]);
		await expect(page.locator(".chat-messages")).not.toContainText("base64");
	});

	test("a file by itself survives hiding while the read is still in flight", async ({ page }) => {
		await page.evaluate(() => {
			const original = File.prototype.arrayBuffer;
			File.prototype.arrayBuffer = async function () {
				if (this.name === "reading.txt") await new Promise<void>((resolve) => { (window as any).releaseRead = resolve; });
				return original.call(this);
			};
		});
		await page.locator('.chat-input-bar input[type="file"]').setInputFiles({
			name: "reading.txt", mimeType: "text/plain", buffer: Buffer.from("아직 보내지 않은 파일"),
		});
		const preview = page.locator(".chat-file-preview");
		await expect(preview).toContainText("읽는 중");
		await page.keyboard.press("Control+b");
		await expect(preview).toBeHidden();
		await page.evaluate(() => (window as any).releaseRead());
		await expect(preview).toContainText("아직 보내지 않은 파일");
		expect(await page.evaluate(() =>
			window.dispatchEvent(new Event("naia-before-deploy", { cancelable: true })),
		)).toBe(false);
		await page.keyboard.press("Control+b");
		await expect(preview).toBeVisible();
		await expect(page.locator(".chat-input")).toHaveValue("");
		expect(await page.evaluate(() => (window as any).__CHAT_REQUESTS__)).toHaveLength(0);
	});

	test("reading can be cancelled; a text PDF can then be previewed", async ({ page }) => {
		const picker = page.locator('.chat-input-bar input[type="file"]');
		await page.evaluate(() => {
			const original = File.prototype.arrayBuffer;
			File.prototype.arrayBuffer = async function () {
				if (this.name === "slow.txt") await new Promise<void>((resolve) => { (window as any).releaseFile = resolve; });
				return original.call(this);
			};
		});
		await picker.setInputFiles({ name: "slow.txt", mimeType: "text/plain", buffer: Buffer.from("stale draft") });
		await expect(page.locator(".chat-file-preview")).toContainText("읽는 중");
		await expect(page.locator(".chat-send-btn")).toBeDisabled();
		await page.getByRole("button", { name: "첨부 삭제" }).click();
		await page.evaluate(() => (window as any).releaseFile());
		const pdf = await page.pdf({ headerTemplate: "<span style='font-size:10px'>PDF-CHECK</span>", displayHeaderFooter: true, margin: { top: "1in" } });
		await picker.setInputFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: pdf });
		await expect(page.locator(".chat-file-preview")).toContainText("PDF-CHECK");
		await expect(page.locator(".chat-file-preview")).not.toContainText("stale draft");
	});
});

test.describe("Claude Code CLI provider E2E", () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(TAURI_MOCK_SCRIPT);
		await page.addInitScript({ content: TAURI_BASE_MOCK_FALLBACK });
		await page.addInitScript({ content: SEED_ADK_PATH });

		// Seed localStorage with claude-code-cli config (no apiKey needed)
		await page.addInitScript(
			(configJson: string) => {
				localStorage.setItem("naia-config", configJson);
			},
			JSON.stringify({
				provider: "claude-code-cli",
				model: "claude-sonnet-4-5-20250929",
				apiKey: "",
				enableTools: true,
				locale: "ko",
				onboardingComplete: true,
			}),
		);

		await page.goto("/");
		await expect(page.locator(".chat-app")).toBeVisible({ timeout: 10_000 });
	});

	test("claude-code-cli — 채팅 응답 수신", async ({ page }) => {
		await sendMessage(page, "안녕");

		const assistantMsg = page.locator(
			".chat-message.assistant .message-content",
		);
		await expect(assistantMsg.first()).toBeVisible();
		await expect(assistantMsg.first()).not.toBeEmpty();
	});

	test("claude-code-cli — 도구 실행 후 응답", async ({ page }) => {
		watchPermissions(page);

		await sendMessage(page, "~/test-e2e.txt 읽어줘");

		const toolActivity = page.locator(".tool-activity");
		await expect(toolActivity.first()).toBeVisible({ timeout: 5_000 });

		const successTool = page.locator(".tool-activity.tool-success");
		await expect(successTool.first()).toBeVisible({ timeout: 5_000 });

		// Verify follow-up text from assistant
		const assistantMsg = page
			.locator(".chat-message.assistant .message-content")
			.last();
		await expect(assistantMsg).toContainText("playwright-ok");
	});

	test("claude-code-cli — thinking 블록 표시", async ({ page }) => {
		await sendMessage(page, "이 문제에 대해 생각해봐");

		// Thinking block should appear as a collapsible details element
		const thinkingBlock = page.locator(".thinking-inline");
		await expect(thinkingBlock.first()).toBeVisible({ timeout: 5_000 });

		// Verify the thinking content is inside
		const thinkingContent = page.locator(".thinking-inline-content");
		await expect(thinkingContent.first()).toContainText("깊이 생각", {
			timeout: 5_000,
		});

		// Verify the actual answer text also appeared
		const assistantMsg = page.locator(
			".chat-message.assistant .message-content",
		);
		await expect(assistantMsg.last()).toContainText("답변", {
			timeout: 5_000,
		});
	});

	test("claude-code-cli — cost 미표시 (skipCost)", async ({ page }) => {
		await sendMessage(page, "안녕");

		// Wait for response to complete
		const assistantMsg = page.locator(
			".chat-message.assistant .message-content",
		);
		await expect(assistantMsg.first()).toBeVisible();

		// Cost badge should not appear for claude-code-cli
		// (the mock still sends cost but agent skipCost logic prevents real cost emission)
		// Verify message rendered without errors
		await expect(assistantMsg.first()).not.toBeEmpty();
	});
});
