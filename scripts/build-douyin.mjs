import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {companionIds} from '../src/pet-config.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const repoFile=name=>path.join(root,name);
const source=name=>readFile(repoFile(name),'utf8');
const {version}=JSON.parse(await source('package.json'));
const slug=version.replaceAll('.','_');
const assetZip=process.argv[2]&&path.resolve(process.argv[2]);
if(!assetZip)throw Error('Usage: npm run release:douyin -- path/to/xhs-asset-package.zip [output-directory]');
const output=path.resolve(process.argv[3]||repoFile('releases/douyin_'+slug+'_landscape'));
const releaseName='ridgeline_douyin_'+slug+'_landscape.zip';
const validator=path.join(process.env.CODEX_HOME||path.join(homedir(),'.codex'),'skills/interactive-space/scripts/h5-validator');
await stat(validator);
await stat(output).then(()=>{throw Error('Output exists; choose a new output directory: '+output);},
  error=>{if(error.code!=='ENOENT')throw error;});
await mkdir(path.dirname(output),{recursive:true});
const job=await mkdtemp(path.join(path.dirname(output),'.building-douyin-'));
const stage=path.join(job,'content'),deliver=path.join(job,'deliver');
const run=(executable,args,options={})=>execFileSync(executable,args,{stdio:'inherit',...options});
const audit=(target,...args)=>run(process.execPath,[validator,'--max-size','8388608','--required','index.html',...args,'--',target]);
const localModules={
  'platform.js':'src/douyin/platform.js',
  'dom-markup.js':'src/douyin/dom-markup.js',
  'companion-asset.js':'src/douyin/companion-asset.js',
};
const offline={
  name:'interactive-space-offline',
  setup(b){
    b.onResolve({filter:/^three$/},()=>({path:repoFile('node_modules/three/src/Three.js')}));
    b.onResolve({filter:/^\.\/(?:platform|dom-markup|companion-asset)\.js$/},args=>({path:repoFile(localModules[args.path.slice(2)])}));
    b.onResolve({filter:/^\.\/edition\.js$/},()=>({path:'edition',namespace:'interactive-space'}));
    b.onLoad({filter:/^edition$/,namespace:'interactive-space'},()=>({contents:'export const isDouyin=true;'}));
    // Packed pet rigs contain embedded buffers. Only relative image assets
    // should reach the renderer. Do not include Three's network loaders.
    b.onLoad({filter:/[\\/]three[\\/]src[\\/]loaders[\\/](?:FileLoader|ImageBitmapLoader)\.js$/},args=>{
      const basename=path.basename(args.path);
      const contents=basename==='FileLoader.js'
        ? "import {Loader} from './Loader.js'; export class FileLoader extends Loader { setResponseType(){return this;} load(url,done,progress,fail){ const error=new Error('资源不在离线包内'); if(fail)fail(error); else throw error; } }"
        : "import {ImageLoader} from './ImageLoader.js'; export class ImageBitmapLoader extends ImageLoader { setOptions(){return this;} }";
      return {contents,resolveDir:path.dirname(args.path)};
    });
  }
};

// Only reuse the baked assets. The app, styles and bridge are compiled here
// from the current source, not carried over from the Xiaohongshu edition.
const extractAssets=String.raw`
import pathlib, re, stat, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    root = pathlib.Path(sys.argv[2])
    files = set()
    for entry in z.infolist():
        name = entry.filename
        if entry.is_dir(): continue
        if not (name.startswith('assets/') or name.startswith('chongli-') or name == 'favicon.svg'): continue
        assert all(re.fullmatch(r'[a-zA-Z0-9_.-]+', p) and p not in ('.','..') for p in name.split('/')), name
        assert stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG), name
        assert name.casefold() not in files, name
        files.add(name.casefold())
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(z.read(entry))
`;

try{
  await Promise.all([mkdir(stage),mkdir(deliver)]);
  run('python3',['-c',extractAssets,assetZip,stage]);
  for(const id of await readdir(path.join(stage,'assets/pets'))){
    if(!companionIds.includes(id))await rm(path.join(stage,'assets/pets',id),{recursive:true});
  }
  for(const id of companionIds){
    const file=path.join(stage,'assets/pets',id,'rig.js'),packet=await readFile(file,'utf8');
    const prefix='window.ridgelinePetAsset('+JSON.stringify(id)+',';
    if(!packet.startsWith(prefix)||!packet.trimEnd().endsWith(');'))throw Error('Invalid packed companion '+id);
    const value=packet.trimEnd().slice(prefix.length,-2);
    JSON.parse(value);
    await writeFile(file,'window.ridgelineRigs=window.ridgelineRigs||{};\nwindow.ridgelineRigs['+JSON.stringify(id)+']='+value+';\n');
  }
  const scripts=['./assets/geo/mountain-data.js','./assets/geo/horizon-data.js',
    ...companionIds.map(id=>'./assets/pets/'+id+'/rig.js'),'./app.js'];
  let html=(await source('index.html'))
    .replace(/<html\b/,'<html data-douyin')
    .replace(/^.*(?:rel="canonical"|property="og:).*\n/gm,'')
    .replace('<title>山脊之间 · 万龙与云顶滑雪</title>','<title>山脊之间</title>')
    .replace('<span id="lobby-name">山脊之间<small>RIDGELINE</small></span>','<span id="lobby-name">崇礼滑雪</span>')
    .replace('<h1 id="lobby-title">万龙<span>·</span>云顶</h1>','<h1 id="lobby-title">山脊之间</h1>')
    .replace(/<p class="lobby-english"[^>]*>.*?<\/p>/,'<p class="lobby-english" hidden></p>')
    .replace('<span>KM / H</span>','<span>公里／小时</span>')
    .replace('<section id="overlay" hidden','<section id="overlay" class="screen" aria-hidden="true" hidden')
    .replace('<div class="overlay-inner">','<div class="overlay-inner modal-card">')
    .replace('</body>','<div id="orientation-hint" role="status"><div><strong>请横屏滑雪</strong><p>把手机横过来即可开始或继续。</p></div></div>\n</body>')
    .replace(/<button[^>]+data-act="fullscreen"[^>]*><\/button>/,'<button data-act="fullscreen" hidden disabled></button>')
    .replace(/<main id="home">[\s\S]*?<\/main>/,home=>home.replace(/<button\b/g,'<button data-start-ready disabled'))
    .replace('<div class="departure-resort">','<p id="boot-status" role="status">正在准备滑雪，请稍候。</p><div class="departure-resort">')
    .replace('</head>',[
      '  <meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; frame-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'">',
      '  <link rel="stylesheet" href="./app.css">',
      ...scripts.map(file=>'  <script defer src="'+file+'"></script>'),'</head>'
    ].join('\n'))
    .replace('<script type="module" src="/src/main.js"></script>','');
  if(/type="module"|https?:\/\//.test(html)||!html.includes('./app.js'))throw Error('Unexpected HTML template');
  const css=(await Promise.all(['src/style.css','src/lobby.css','src/trail-map.css','src/douyin/style.css'].map(source))).join('\n')
    .replace(/url\((['"]?)\/assets\//g,'url($1./assets/');
  await Promise.all([
    writeFile(path.join(stage,'index.html'),html),writeFile(path.join(stage,'app.css'),css),
    copyFile(repoFile('node_modules/three/LICENSE'),path.join(stage,'three_license.txt')),
    copyFile(repoFile('public/RidgeTitle-OFL.txt'),path.join(stage,'font_license.txt')),
    build({
      absWorkingDir:root,entryPoints:['src/main.js'],outfile:path.join(stage,'app.js'),
      bundle:true,format:'iife',target:['ios13.4','chrome119'],supported:{destructuring:true},minify:true,lineLimit:3200,
      legalComments:'inline',loader:{'.css':'empty'},plugins:[offline],
      banner:{js:await source('src/xhs/compat.js')},
      define:{'import.meta.env.BASE_URL':'"./"','process.env.NODE_ENV':'"production"'},
    })
  ]);
  audit(stage);
  const zip=path.join(deliver,releaseName);
  console.log('ZIP working directory:',stage);
  console.log('zip -q -9 -r -X '+JSON.stringify(zip)+' .');
  run('zip',['-q','-9','-r','-X',zip,'.'],{cwd:stage});
  run('unzip',['-tq',zip]);
  audit(zip,'--output',path.join(job,'verify_zip'));
  run('python3',['-c',`
from PIL import Image, ImageOps
import sys
with Image.open(sys.argv[1]) as source:
    ImageOps.fit(source.convert('RGB'), (300,300), Image.Resampling.LANCZOS).save(sys.argv[2], quality=90, optimize=True)
`,repoFile('docs/media/icon.jpg'),path.join(deliver,'ridgeline_icon.jpg')]);
  await rename(deliver,output);
  console.log(path.join(output,releaseName));
  console.log(path.join(output,'ridgeline_icon.jpg'));
}finally{
  await rm(job,{recursive:true,force:true});
}
