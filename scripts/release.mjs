import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args=process.argv.slice(2);
if(args.length&&!(args.length===2&&args[0]==='--reuse-xhs-assets'&&args[1]))
  throw new Error('Usage: npm run release -- [--reuse-xhs-assets PATH_TO_ZIP]');
const reuse=args.length?path.resolve(args[1]):null;
if(reuse&&!statSync(reuse,{throwIfNoEntry:false})?.isFile())throw new Error('Cannot find XHS asset ZIP: '+reuse);

const root=fileURLToPath(new URL('../',import.meta.url));
const releases=path.join(root,'releases'); // Outside dist, which Vite empties when building the web app.
mkdirSync(releases,{recursive:true});
const lock=path.join(releases,'.release-lock');
try{mkdirSync(lock);}catch(error){
  if(error.code==='EEXIST')throw new Error('A release is already running. If it was interrupted, remove the empty releases/.release-lock directory before retrying.');
  throw error;
}

const run=(program,...argv)=>execFileSync(program,argv,{cwd:root,stdio:'inherit'});
const node=process.execPath;
const manifest=path.join(root,'package.json');
const lockfile=path.join(root,'package-lock.json');
let before,stage,published=false;
try{
  before=[readFileSync(manifest),readFileSync(lockfile)];
  const versionArgs=['version','patch','--no-git-tag-version','--ignore-scripts'];
  if(process.env.npm_execpath)run(node,process.env.npm_execpath,...versionArgs);
  else run('npm',...versionArgs);
  const {version}=JSON.parse(readFileSync(manifest,'utf8'));
  const locked=JSON.parse(readFileSync(lockfile,'utf8'));
  if(locked.version!==version||locked.packages?.['']?.version!==version)
    throw new Error('Package and lockfile versions differ');

  const fields=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',
    minute:'2-digit',second:'2-digit',hourCycle:'h23'
  }).formatToParts(new Date()).map(({type,value})=>[type,value]));
  const stamp=`${fields.year}${fields.month}${fields.day}_${fields.hour}${fields.minute}${fields.second}`;
  const output=path.join(releases,`${version}-${stamp}`);
  if(existsSync(output))throw new Error('Release directory already exists: '+output);
  stage=mkdtempSync(path.join(releases,'.building-'));
  const zip=`山脊之间-小红书小工具-${version}.zip`;
  run(node,'scripts/build-standalone.cjs',stage,stamp);
  run(node,'scripts/build-xiaohongshu.mjs',path.join(stage,zip),...(reuse?[reuse]:[]));
  renameSync(stage,output);
  published=true;
  console.log(`\nReleased ${version}:\n${path.join(output,`chongli-ridgeline_${stamp}.html`)}\n${path.join(output,zip)}`);
}finally{
  try{
    if(!published&&before){
      writeFileSync(manifest,before[0]);
      writeFileSync(lockfile,before[1]);
    }
    if(!published&&stage)rmSync(stage,{recursive:true,force:true});
  }finally{rmdirSync(lock);}
}
