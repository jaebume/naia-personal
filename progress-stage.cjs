const ts=require("./shell/node_modules/typescript");
const fs=require("node:fs"),path=require("node:path");
const dir=path.resolve("./progress-release/pc/agent/dist/main");
for(const name of ["adapters/turn-progress","adapters/grpc/grpc-server","app/chat-turn-handler","adapters/app-tool-executor","adapters/budgeted-conversation","adapters/codex-app-server-provider","adapters/conversation-log-store","adapters/grpc/grpc-codec","adapters/naia-memory","adapters/reloadable-memory","adapters/protocol","domain/chat","adapters/claude-code-provider","adapters/openai-compat-provider","composition/index"]){
 const src=fs.readFileSync("./agent/src/main/"+name+".ts","utf8");
 const out=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},reportDiagnostics:true});
 if(out.diagnostics?.length)throw Error(JSON.stringify(out.diagnostics));
 const dest=path.join(dir,name+".js");
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.writeFileSync(dest,out.outputText);
}
const compose='scripts/builds/compose-agent-deps.mjs';
const dest=path.resolve(dir,'../..',compose);
fs.mkdirSync(path.dirname(dest),{recursive:true});
fs.copyFileSync(path.resolve('agent',compose),dest);
