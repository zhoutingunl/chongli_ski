import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';

const manifest=JSON.stringify({name:'ridge-release-fixture',version:'1.26.10'},null,2)+'\n';
const lockfile=JSON.stringify({name:'ridge-release-fixture',version:'1.26.10',lockfileVersion:3,
  packages:{'':{name:'ridge-release-fixture',version:'1.26.10'}}},null,2)+'\n';

test('release bumps once per pair and rolls back a failed build',t=>{
  const root=mkdtempSync(path.join(tmpdir(),'ridgeline-release-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const releases=path.join(root,'releases');
  const put=(name,contents)=>writeFileSync(path.join(root,name),contents);
  const read=name=>readFileSync(path.join(root,name),'utf8');
  mkdirSync(path.join(root,'scripts'));
  copyFileSync(new URL('../scripts/release.mjs',import.meta.url),path.join(root,'scripts/release.mjs'));
  put('package.json',manifest);
  put('package-lock.json',lockfile);
  put('scripts/build-standalone.cjs',`
    const fs=require('node:fs'),path=require('node:path');
    const [dest,stamp]=process.argv.slice(2);
    const {version}=require('../package.json');
    fs.writeFileSync(path.join(dest,'chongli-ridgeline_'+stamp+'.html'),version);
  `);
  put('scripts/build-xiaohongshu.mjs',`
    import {readFileSync,writeFileSync} from 'node:fs';
    const [dest,reuse]=process.argv.slice(2);
    if(reuse && readFileSync(reuse,'utf8')!=='reusable')throw Error('XHS build failed');
    const {version}=JSON.parse(readFileSync('package.json','utf8'));
    writeFileSync(dest,version);
  `);
  // Start in a failed build to verify it doesn't consume the next version or expose a partial pair.
  const release=(...args)=>spawnSync(process.execPath,['scripts/release.mjs',...args],{cwd:root,encoding:'utf8'});
  put('invalid.zip','invalid');
  const failed=release('--reuse-xhs-assets','invalid.zip');
  assert.notEqual(failed.status,0);
  assert.match(failed.stderr,/XHS build failed/);
  assert.equal(read('package.json'),manifest);
  assert.equal(read('package-lock.json'),lockfile);
  assert.deepEqual(readdirSync(releases),[]);

  put('valid.zip','reusable');
  for(const [version,args] of [['1.26.11',['--reuse-xhs-assets','valid.zip']],['1.26.12',[]]]){
    const result=release(...args);
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(read('package.json')).version,version);
    const lock=JSON.parse(read('package-lock.json'));
    assert.equal(lock.version,version);
    assert.equal(lock.packages[''].version,version);
    const folder=readdirSync(releases).find(name=>name.startsWith(version+'-'));
    assert.match(folder,/^\d+\.\d+\.\d+-\d{8}_\d{6}$/);
    const stamp=folder.split('-')[1];
    assert.equal(read(`releases/${folder}/chongli-ridgeline_${stamp}.html`),version);
    assert.equal(read(`releases/${folder}/山脊之间-小红书小工具-${version}.zip`),version);
  }
  assert.equal(readdirSync(releases).length,2);
});
