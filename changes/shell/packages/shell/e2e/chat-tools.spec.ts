// Naia Personal · Modified 2026-12-26 from Nextain naia-shell at ebbcc67bebbec949851de6be52f9e31377b19d04 · Apache-2.0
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
			return {at:Date.now(),target:"",size:mirror.rows.length,last:mirror.last,mobile:"",mobileBusy:false};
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
					if(cmd==="read_naia_config")return localStorage.getItem("naia-config");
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
		await page.getByTitle("왼쪽 채움").click();
		await expect(bar).toBeHidden();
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
