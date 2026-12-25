// Standalone UI-free regression. Respond exclusively with an in-memory fixture; no page gets external network access.
const {chromium}=require(process.env.NAIA_PLAYWRIGHT);
const path=require('node:path');
(async()=>{
const ctx=await chromium.launchPersistentContext(path.join(__dirname,'browser-check','fixture'),{executablePath:path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),headless:true,chromiumSandbox:true,acceptDownloads:false,serviceWorkers:'block',permissions:[],locale:'ko-KR',args:['--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-quic','--mute-audio','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
try{
 const p=ctx.pages()[0]||await ctx.newPage()
 await ctx.route('**/*',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<title>Naia test</title><p>한국어 읽기</p>'}))
 await p.goto('https://fixture.invalid/',{waitUntil:'domcontentloaded',timeout:10000});
 if(await p.title()!=='Naia test'||await p.locator('body').innerText()!=='한국어 읽기')throw Error('fixture failure');
 console.log('PASS offline fixture',ctx.browser().version());
}finally{await ctx.close()}
})().catch(e=>{console.error(e.message.slice(0,130));process.exitCode=1})