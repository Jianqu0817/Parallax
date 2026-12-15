import {cpSync,writeFileSync,readFileSync,mkdtempSync,mkdirSync,renameSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {startEndpoint} from "./endpoint.mjs";
import {pdfFixture} from "./pdf.mjs";
import {comparison} from "../contracts/v02.examples.ts";
const version=process.argv[2];
const live=process.argv.includes("--live");
if (live && (version!=="v0.5" || !process.env.PARALLAX_API_KEY)) throw Error("实模桌面检查需指定 v0.5 并配置密钥。");
if(!/^v0\.[2345]$/.test(version)) throw Error("specify v0.2 .. v0.5");
const root=resolve(import.meta.dirname,"..");
const rc2=process.argv.includes("--rc2");
const release = rc2 || process.argv.includes("--release");
const target = rc2?"v1.0.0-rc2":release ? "v" + JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version : version;
const copy=mkdtempSync(join(tmpdir(),"parallax-qa-"));
const data=join(copy,"data");
const evidence=mkdtempSync(join(root,"artifacts",target+"-"+version+"-"));
console.log(evidence);
const endpoint=await startEndpoint();
try{
  cpSync(join(root,"dist",target),copy,{recursive:true});
  const app=join(copy,"resources","app");
  renameSync(join(app,"main.mjs"),join(app,"startup.mjs"));
  cpSync(join(import.meta.dirname,"desktop/version.mjs"),join(app,"main.mjs"));
  mkdirSync(data);
  if(live) cpSync(join(process.env.LOCALAPPDATA,"Parallax","model.json"),join(data,"model.json"));
  else writeFileSync(join(data,"model.json"),JSON.stringify({model:"parallax-test",baseUrl:endpoint.baseUrl}));
  for(const b of comparison.blocks) {
    const lines=Array(b.page-1).fill("Introduction");
    lines.push({stream:"BT /F1 7 Tf 8 50 Td ("+b.text+") Tj ET\n"});
    writeFileSync(join(data,b.title+".pdf"),pdfFixture(lines));
  }
  const { SystemRoot,TEMP,TMP,LOCALAPPDATA,APPDATA,USERPROFILE }=process.env;
  for (let pass=1;pass<=(version==="v0.3" ? 2 : 1);pass++) {
  const {stderr}=await promisify(execFile)(join(copy,"Parallax.exe"),[],{
    cwd:copy,windowsHide:true,timeout:live?150000:45000,env:{SystemRoot,TEMP,TMP,LOCALAPPDATA,APPDATA,USERPROFILE,
      ...(live?{PARALLAX_API_KEY:process.env.PARALLAX_API_KEY}:{}),
      PARALLAX_DATA_DIR:data,PARALLAX_EVIDENCE:evidence,PARALLAX_RC2:rc2?"1":"",PARALLAX_RELEASE:release?"1":"",PARALLAX_TEST:live?"live":version,PARALLAX_PASS:String(pass)}
  });
  if(stderr) console.log(stderr.slice(-1600));
  const result=readFileSync(join(data,"result"),"utf8");
  writeFileSync(join(evidence,"result-"+pass+".txt"),result);
  console.log(result,"回环请求数",endpoint.requests.length);
  if(result!=="ok"){process.exitCode=1;break;}
  }
} finally{
  await endpoint.close();
  rmSync(copy,{recursive:true,force:true,maxRetries:3});
}
