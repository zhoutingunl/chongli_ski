import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes,createCipheriv} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import {base85Alphabet} from './xhs-preview-codec.mjs';

const [zip,local,shared,tokenFile]=process.argv.slice(2);
if(!zip||!local||!!shared!==!!tokenFile||local==='-'&&!shared)throw Error('Usage: build-xhs-preview.mjs <zip> <local.html or -> [<shared.html> <token file>]');
const root=fileURLToPath(new URL('../',import.meta.url));
const source=await readFile(zip);
const compiled=await build({
  absWorkingDir:root,entryPoints:['scripts/xhs-preview-runtime.js'],bundle:true,format:'iife',
  target:['safari13','chrome80'],platform:'browser',minify:true,write:false,legalComments:'inline'
});
const code=compiled.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
function encode85(bytes){
  const alphabet=base85Alphabet, size=Math.ceil(bytes.length/4)*5;
  const out=Buffer.allocUnsafe(size);
  for(let i=0,j=0;i<bytes.length;i+=4,j+=5){
    let n=(bytes[i]*16777216+(bytes[i+1]??0)*65536+(bytes[i+2]??0)*256+(bytes[i+3]??0));
    for(let k=4;k>=0;k--){out[j+k]=alphabet.charCodeAt(n%85);n=Math.floor(n/85);}
  }
  return out.toString('ascii');
}
function html(bytes,nonce){
  const shell=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>山脊之间 · 小红书轻量预览</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<style>body{margin:0;background:#162732;color:#edf3f6;font:16px/1.65 system-ui,sans-serif} #ridge-preview-message{box-sizing:border-box;padding:14vh 7vw;max-width:560px;margin:auto} #ridge-preview-message h1{font-size:29px;margin:.3em 0} #ridge-preview-message p{color:#bcd0dc;margin:.5em 0}</style></head>
<body><main id="ridge-preview-message"><small>山脊之间 / 小红书轻量版</small><h1>正在准备滑雪</h1><p id="ridge-preview-status" role="status">读取单文件里的雪道和模型。</p></main>
${nonce?'':`<script type="application/octet-stream" id="ridge-preview-data" data-iv="">${bytes.toString('base64')}</script><script>${code}</script></body></html>`}`;
  if(!nonce)return shell;
  const encoded=encode85(bytes),n=encoded.length;
  const header=shell+`<script type="application/octet-stream" id="ridge-preview-data" data-iv="${nonce}" data-offset="0000000000" data-size="${n}" data-bytes="${bytes.length}"></script><script>${code}</script><script type="application/octet-stream" id="ridge-preview-embedded">`;
  const offset=String(Buffer.byteLength(header)).padStart(10,'0');
  return header.replace('data-offset="0000000000"','data-offset="'+offset+'"')+encoded+'</script></body></html>';
}
if(local!=='-')await writeFile(local,html(source,''),{flag:'wx'});
if(shared){
  const key=randomBytes(32),iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([c.update(source),c.final(),c.getAuthTag()]);
  await writeFile(shared,html(encrypted,iv.toString('base64url')),{flag:'wx'});
  await writeFile(tokenFile,key.toString('base64url')+'\n',{flag:'wx',mode:0o600});
}
console.log(JSON.stringify({zipBytes:source.byteLength,local:path.basename(local),shared:shared?path.basename(shared):null}));
