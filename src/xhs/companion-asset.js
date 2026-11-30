import {TextureLoader} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {inflateSync} from 'three/addons/libs/fflate.module.js';

// Only the chosen companion's classic script runs. This works without
// fetch/XHR, WASM, Worker or a GLB file in the upload ZIP.
const requests=new Map();
window.ridgelinePetAsset=(id,data)=>requests.get(id)?.accept(data);

function requestRig(id){
  if(requests.has(id))return requests.get(id).promise;
  const job={};
  job.promise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const timer=setTimeout(failed,14000);
    function clean(){clearTimeout(timer);script.remove();requests.delete(id);}
    function failed(){clean();reject(new Error('Companion data could not load'));}
    job.accept=data=>{clean();resolve(data);};
    script.src='./assets/pets/'+id+'/rig.js';
    script.onerror=failed;script.onload=()=>{if(requests.get(id)===job)failed();};
    document.head.appendChild(script);
  });
  requests.set(id,job);
  return job.promise;
}

function decode(packet){
  const [sourceSize,total,parts]=packet;
  const encoded=new Uint8Array(total);
  let start=0;
  for(const source of parts){
    const part=atob(source);
    for(let i=0;i<part.length;i++)encoded[start++]=part.charCodeAt(i);
  }
  if(start!==total)throw Error('Incomplete companion data');
  const source=inflateSync(encoded,{out:new Uint8Array(sourceSize)});
  const metadataEnd=4+new DataView(source.buffer,source.byteOffset,source.byteLength).getUint32(0,true);
  const [doc,table,binarySize]=JSON.parse(new TextDecoder().decode(source.subarray(4,metadataEnd)));
  const json=JSON.stringify(doc);
  const text=encodeASCII(json);
  const docSize=(text.length+3)&~3,offset=28+docSize;
  const buffer=new ArrayBuffer(offset+binarySize),bytes=new Uint8Array(buffer),h=new DataView(buffer);
  h.setUint32(0,0x46546c67,true);h.setUint32(4,2,true);h.setUint32(8,buffer.byteLength,true);
  h.setUint32(12,docSize,true);h.setUint32(16,0x4e4f534a,true);
  bytes.fill(32,20,20+docSize);bytes.set(text,20);
  h.setUint32(20+docSize,binarySize,true);h.setUint32(24+docSize,0x004e4942,true);
  start=metadataEnd;
  for(const [dest,n,codec,cols,...scales] of table){
    if(codec){
      const count=n/codec;
      const out=new Float32Array(buffer,offset+dest,count);
      if(codec===1){
        for(let i=0,j=0;i<count;i++,j=(j+1)%cols)out[i]=scales[j]+scales[j+cols]*source[start+i];
      }else{
        const hi=start+count;
        for(let i=0,j=0;i<count;i++,j=(j+1)%cols)
          out[i]=scales[j]+scales[j+cols]*(source[start+i]+256*source[hi+i]);
      }
    }else bytes.set(source.subarray(start,start+n),offset+dest);
    start+=n;
  }
  return buffer;
}

function encodeASCII(str){
  // GLTF JSON chunk may contain non-ASCII node names / credits.
  str=str.replace(/[^\x00-\x7f]/g,letter=>'\\u'+('000'+letter.charCodeAt(0).toString(16)).slice(-4));
  const out=new Uint8Array(str.length);
  for(let i=0;i<str.length;i++)out[i]=str.charCodeAt(i);
  return out;
}
export async function loadCompanionAsset(id){
  const rig=await requestRig(id);
  const loader=new GLTFLoader();
  loader.register(parser=>{
    // ImageBitmapLoader would use fetch even for same-origin image URLs.
    parser.textureLoader=new TextureLoader(parser.options.manager);
    return {name:'RIDGELINE_local_textures'};
  });
  return loader.parseAsync(decode(rig),'./assets/pets/'+id+'/');
}
