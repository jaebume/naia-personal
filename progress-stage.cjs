const ts=require("./shell/node_modules/typescript");
const fs=require("node:fs"),path=require("node:path");
const dir=path.resolve("./progress-release/pc/agent/dist/main");
for(const name of ["adapters/codex-app-server-provider","adapters/grpc/grpc-codec","adapters/grpc/grpc-server","adapters/protocol","adapters/turn-progress","app/chat-turn-handler","domain/chat"]){
 const src=fs.readFileSync("./agent/src/main/"+name+".ts","utf8");
 const out=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},reportDiagnostics:true});
 if(out.diagnostics?.length)throw Error(JSON.stringify(out.diagnostics));
 const dest=path.join(dir,name+".js");
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.writeFileSync(dest,out.outputText);
}
