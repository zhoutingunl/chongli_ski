import {parseCompanionRig} from '../packed-companion.js';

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

export async function loadCompanionAsset(id){
  return parseCompanionRig(id,await requestRig(id));
}
