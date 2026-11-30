// Browser-only preview wrapper around the exact ZIP entries.
// The XHS app/world and all model/texture bytes are sourced from that ZIP.
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {base85Alphabet} from './xhs-preview-codec.mjs';

const utf8=new TextDecoder();
const types={js:'text/javascript;charset=utf-8',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg',
  png:'image/png',gif:'image/gif',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',css:'text/css'};
const status=document.getElementById('ridge-preview-status');
const input=document.getElementById('ridge-preview-data');
const decode64=s=>{
  const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
};
function decode85(encoded,out,offset){
  const digits=new Uint8Array(128);
  for(let i=0;i<85;i++)digits[base85Alphabet.charCodeAt(i)]=i;
  for(let i=0,j=offset;i<encoded.length;i+=5,j+=4){
    let n=0;
    for(let k=0;k<5;k++)n=n*85+digits[encoded[i+k]];
    out[j]=n>>>24;out[j+1]=n>>>16;out[j+2]=n>>>8;out[j+3]=n;
  }
}
const localUrl=()=>location.href.split('#')[0];
async function readStream(offset,length,size){
  const bytes=new Uint8Array(length/5*4);
  const block=160*1024;
  let cursor=0,done=0;
  async function read(start,total){
    const first=offset+start,last=first+total-1;
    for(let trial=0;trial<5;trial++){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),42000);
      try{
        const res=await fetch(localUrl(),{headers:{Range:'bytes='+first+'-'+last},signal:controller.signal});
        if(res.status===200)throw new Error('CDN did not honor Range');
        if(res.status!==206||!res.headers.get('Content-Range')?.startsWith('bytes '+first+'-'+last+'/'))throw new Error('Unexpected range');
        const ascii=new Uint8Array(await res.arrayBuffer());
        if(ascii.length!==total)throw new Error('Incomplete range');
        decode85(ascii,bytes,start/5*4);
        done+=total;status.textContent='正在加载雪道和模型 '+Math.floor(100*done/length)+'%';
        return;
      }catch(error){
        if(error.message==='CDN did not honor Range')throw error;
        if(trial===4){
          if(total>40*1024){
            const split=Math.floor(total/10)*5;
            await read(start,split);await read(start+split,total-split);return;
          }
          throw error;
        }
        await new Promise(r=>setTimeout(r,450*(trial+1)));
      }finally{
        clearTimeout(timer);controller.abort();
      }
    }
  }
  async function worker(){
    while(cursor<length){
      const start=cursor;cursor+=block;
      await read(start,Math.min(block,length-start));
    }
  }
  try{
    await Promise.all(Array.from({length:8},worker));
  }catch(error){
    cursor=length;
    status.textContent='正在重试完整下载，请稍候。';
    const response=await fetch(localUrl());
    if(!response.ok)throw error;
    const all=new Uint8Array(await response.arrayBuffer());
    if(all.length<offset+length)throw error;
    decode85(all.subarray(offset,offset+length),bytes,0);
  }
  return bytes.subarray(0,size);
}
function showIssue(text){
  document.querySelector('#ridge-preview-message h1').textContent='暂时无法打开';
  status.textContent=text;
}
async function start(){
  const encrypted=Boolean(input.dataset.iv);
  let token;
  if(encrypted){
    token=new URLSearchParams(location.hash.slice(1)).get('review');
    if(!token){
      if(input.dataset.offset&&/^https?:$/.test(location.protocol))window.stop();
      showIssue('请用企业微信群里收到的完整预览链接打开。');
      return;
    }
    if(!window.crypto?.subtle){
      showIssue('此浏览器不支持打开预览，请复制群里的完整链接到系统浏览器。');
      return;
    }
  }
  let bytes;
  if(input.dataset.offset){
    const length=Number(input.dataset.size),size=Number(input.dataset.bytes);
    if(/^https?:$/.test(location.protocol)){
      window.stop();
      await new Promise(r=>requestAnimationFrame(r));
      bytes=await readStream(Number(input.dataset.offset),length,size);
    }else{
      if(document.readyState==='loading')await new Promise(r=>document.addEventListener('DOMContentLoaded',r,{once:true}));
      bytes=new Uint8Array(length/5*4);
      const embedded=document.getElementById('ridge-preview-embedded');
      decode85(new TextEncoder().encode(embedded.textContent),bytes,0);
      embedded.remove();bytes=bytes.subarray(0,size);
    }
  }else{
    await new Promise(r=>requestAnimationFrame(r));
    bytes=decode64(input.textContent.trim());
  }
  if(encrypted){
    try{
      const key=await crypto.subtle.importKey('raw',decode64(token),'AES-GCM',false,['decrypt']);
      bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode64(input.dataset.iv)},key,bytes));
    }catch{
      showIssue('预览链接不完整或已失效，请从企业微信群重新打开完整链接。');
      return;
    }
  }
  input.remove();
  const files=unzipSync(bytes);
  bytes=null;
  mount(files);
}
function mount(files){
  const urls=new Map();
  const base=new URL('./',document.baseURI);
  function asset(value){
    const original=String(value);
    if(/^(?:data:|blob:|#)/i.test(original))return original;
    let full;
    try{full=new URL(original,document.baseURI);}catch{return original;}
    if(full.protocol!==base.protocol||full.host!==base.host||!full.pathname.startsWith(base.pathname))return original;
    let key;
    try{key=decodeURIComponent(full.pathname.slice(base.pathname.length));}catch{return original;}
    if(!files[key])return original;
    if(!urls.has(key)){
      const type=types[key.split('.').pop()]||'application/octet-stream';
      urls.set(key,URL.createObjectURL(new Blob([files[key]],{type})));
      delete files[key];
    }
    return urls.get(key);
  }
  // A key can already have been turned into a blob on the first request.
  const resolve=value=>{
    const original=String(value);
    const r=asset(original);
    if(r!==original||!urls.size)return r;
    try{
      const url=new URL(original,document.baseURI);
      if(url.protocol===base.protocol&&url.host===base.host&&url.pathname.startsWith(base.pathname)){
        const key=decodeURIComponent(url.pathname.slice(base.pathname.length));
        return urls.get(key)||r;
      }
    }catch{}
    return r;
  };
  const css=text=>String(text).replace(/url\(\s*(["']?)([^"'()]+)\1\s*\)/g,(m,q,url)=>{
    const next=resolve(url.trim());return next===url.trim()?m:'url("'+next+'")';
  });
  const markup=text=>String(text)
    .replace(/\b(src|srcset|href|poster)=(["'])([^"']+)\2/gi,(m,k,q,v)=>{
      const next=resolve(v);return next===v?m:k+'='+q+next+q;
    })
    .replace(/\bstyle=(["'])([\s\S]*?)\1/gi,(_,q,v)=>'style='+q+css(v).replace(/url\("([^"]+)"\)/g,'url($1)')+q);
  function setter(proto,key,convert){
    const descriptor=Object.getOwnPropertyDescriptor(proto,key);
    if(descriptor?.set&&descriptor.configurable)Object.defineProperty(proto,key,{
      ...descriptor,set(value){descriptor.set.call(this,convert(value));}
    });
  }
  setter(HTMLImageElement.prototype,'src',resolve);
  setter(HTMLScriptElement.prototype,'src',resolve);
  setter(Element.prototype,'innerHTML',markup);
  const nativeSet=Element.prototype.setAttribute;
  Element.prototype.setAttribute=function(name,value){
    const key=String(name).toLowerCase();
    if(key==='style')value=css(value);
    if(key==='src'||key==='srcset'||key==='href'||key==='poster')value=resolve(value);
    return nativeSet.call(this,name,value);
  };
  const html=utf8.decode(files['index.html']);
  const styles=utf8.decode(files['app.css']);
  delete files['index.html'];delete files['app.css'];
  const body=html.match(/<body>([\s\S]*?)<\/body>/i);
  if(!body)throw Error('Invalid embedded XHS page');
  const sheet=document.createElement('style');sheet.textContent=css(styles);document.head.append(sheet);
  const icon=document.createElement('link');icon.rel='icon';icon.type='image/svg+xml';icon.href=resolve('./favicon.svg');
  document.head.append(icon);
  document.body.innerHTML=body[1].replace(/<script\b[^>]*><\/script>/gi,'');
  window.ridgelineLocalPreview=true;
  const app=document.createElement('script');
  app.src=resolve('./app.js');
  document.body.appendChild(app);
}
start().catch(error=>{
  console.error('Preview package failed',error);
  if(document.getElementById('ridge-preview-status'))showIssue('预览文件未能读取完整，请刷新重试。');
});
