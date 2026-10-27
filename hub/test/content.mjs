// Whole handoff/recovery flow on scratch folders only. No live hub or trust state.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { contribute, sourceFile } from '../contribute.mjs';
import { fillMissing, sendContent } from '../js/content-sync.js';
import { chromium } from 'playwright-core';
const hub = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(hub, '..');
const exe = process.env.HUBD || join(repo, 'server-cpp', 'build', process.platform === 'win32' ? 'hubd-own.exe' : 'hubd-own');
assert.ok(existsSync(exe), 'build the isolated server first: make -C server-cpp build/hubd-own');
const scratch = join(repo, 'server-cpp', 'build'); mkdirSync(scratch, { recursive: true });
const work = mkdtempSync(join(scratch, 'content-test-'));
const hash = (data) => createHash('sha256').update(data).digest('hex');
const make = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); };
let checks = 0, child;
const check = (condition, message) => { assert.ok(condition, message); checks++; console.log('ok  '+message); };
const port = await new Promise((ok, no) => { const s = createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
const origin = `http://127.0.0.1:${port}`;
const source = join(work,'mac','data'), state = join(work,'mac','state'), spaces = join(work,'mac','workspaces');
const target = join(work,'windows','data'), targetState = join(work,'windows','state'), targetSpaces = join(work,'windows','workspaces');
const handoffEnv = (root, s, ws) => ({ ...process.env, HUB_ROOT:root, HUB_STATE:s, HUB_WORKSPACES:ws, HUBD:exe, PORT:String(port) });
const run = (args, env) => { const r=spawnSync(process.execPath,[join(hub,'handoff.mjs'),...args],{env,encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout; };
const cookie = 'hub_device_'+port+'=test-device.test-credential';
const call = async (path, opts={}) => fetch(origin+path,{...opts,headers:{Cookie:cookie,...opts.headers}});
async function start(root,s,ws) {
  child=spawn(exe,[root,'--www',hub,'--state',s,'--workspaces',ws,'--port',String(port),'--pair-local'],{stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
  for(let i=0;i<100;i++){try{const r=await call('/api/session');if(r.status===200)return;}catch{}if(child.exitCode!==null)throw Error(logs);await new Promise(r=>setTimeout(r,30));}throw Error('startup timeout '+logs);
}
async function stop(){if(!child)return;const c=child;child=null;c.kill();await new Promise(r=>c.once('exit',r));}
try {
  make(join(source,'FRONTPAGE.md'),'# Portable library\n');
  make(join(source,'hub.json'),JSON.stringify({title:'Portable',tags:[{tag:'reading',ts:1,items:[{target:'book.md'}]}]}));
  make(join(source,'notes','notes.json'),JSON.stringify([{id:'n1',doc:'book.md',text:'Keep this note',ts:1}]));
  const book=Buffer.from('# Book\n\nA document available on the phone.\n'), big=Buffer.alloc(5*1024*1024+37,91), largePhone=Buffer.alloc(17*1024*1024+3,23);
  make(join(source,'phone-large.mp3'),largePhone);
  make(join(source,'phone.md'),'# From the phone\n\nKept before the move.\n');make(join(source,'book.md'),book);make(join(source,'large.mp3'),big);make(join(source,'same.md'),'# Already local\n');
  make(join(source,'cancel.md'),'# Cancel me\n');make(join(source,'conflict.md'),'# Expected\n');make(join(source,'empty.txt'),'');
  make(join(source,'older.md'),'# Older\n\nNew words, written after the phone kept its copy.\n');make(join(source,'waiting.md'),'# Waiting\n\nOnly on the computer.\n');
  make(join(source,'site','style.css'),'body {color: teal}');
  const external=join(work,'originals');make(join(external,'linked.md'),'# Linked original\n');
  const secret=join(work,'secret');make(join(secret,'private.md'),'must not travel');
  mkdirSync(spaces,{recursive:true});make(join(spaces,'another','other.md'),'# Other workspace\n');
  make(join(state,'devices.json'),JSON.stringify({devices:[{id:'test-device',name:'Phone',hash:hash('test-credential'),created:'2026-10-27',seen:'2026-10-27'}]}));
  const added=spawnSync(exe,[source,'--www',hub,'--state',state,'--workspaces',spaces,'--add-folder',external,'--name','Originals'],{encoding:'utf8'});
  assert.equal(added.status,0,added.stderr);
  symlinkSync(secret,join(source,'Unregistered'),process.platform==='win32'?'junction':'dir');
  check(sourceFile(source,'Originals/linked.md',state)!==null,'desktop source resolves an approved external folder');
  check(sourceFile(source,'Unregistered/private.md',state)===null,'desktop source refuses unregistered external links');
  check(sourceFile(source,'../secret/private.md',state)===null,'desktop source refuses traversal');
  run(['out',work],handoffEnv(source,state,spaces));
  const archive=join(work,readdirSync(work).find(x=>x.endsWith('.tar')));
  check(statSync(archive).size<100000,'handoff excludes the 5 MB document payload');
  check(existsSync(join(source,'large.mp3')),'handoff leaves source originals in place');
  make(join(target,'same.md'),'# Already local\n');
  const output=run(['in',archive],handoffEnv(target,targetState,targetSpaces));
  check(output.includes('matching local files reused'),'import reuses an identical local file without transfer');
  check(!existsSync(join(target,'book.md')) && !existsSync(join(target,'large.mp3')),'missing payloads are not manufactured during import');
  check(readFileSync(join(target,'notes','notes.json'),'utf8').includes('Keep this note'),'notes travel with workspace metadata');
  check(existsSync(join(targetSpaces,'another','.hub-content.json')),'secondary workspaces receive a catalogue too');
  make(join(target,'conflict.md'),'# Local version must survive\n');
  await start(target,targetState,targetSpaces);
  check((await fetch(origin+'/api/content')).status===401,'file recovery requires a paired device');
  const config=await (await call('/api/config')).json();
  check(config.root===source.replaceAll('\\','/'),'workspace storage identity survives a different destination path');
  const docs=await (await call('/api/docs')).json();
  check(docs.some(d=>d.path==='book.md'&&d.unavailable),'missing documents stay listed as unavailable');
  check((await call('/api/doc?path=book.md')).status===503,'missing documents report waiting for a source, not deletion');
  {
    // An upload stalled half-way (a phone on poor Wi-Fi) holds no lock another device's note waits on.
    const stalled=request(origin+'/api/upload?path=stalled.bin',{method:'POST',headers:{Cookie:cookie,'Content-Length':2*1024*1024}});
    const uploaded=new Promise((ok,no)=>{stalled.on('response',r=>{r.resume();r.on('end',()=>ok(r.statusCode));});stalled.on('error',no);});
    stalled.write(Buffer.alloc(1024*1024,7));await new Promise(r=>setTimeout(r,200));
    const note=await Promise.race([call('/api/notes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({doc:'book.md',heading:'',quote:'',text:'during an upload'})}).then(r=>r.status),new Promise(r=>setTimeout(()=>r('blocked'),5000))]);
    stalled.end(Buffer.alloc(1024*1024,7));
    check(note===200 && await uploaded===200,'a note is saved while another device\'s upload is still being sent');
    await call('/api/file?path=stalled.bin',{method:'DELETE'});
  }
  const pending=await (await call('/api/content')).json();
  check(!pending.files.some(f=>f.path.startsWith('Unregistered/')),'handoff catalogue excludes unregistered link contents');
  check(pending.files.some(f=>f.path==='Originals/linked.md'),'handoff catalogue includes approved external originals');
  const entry=pending.files.find(f=>f.path==='book.md');
  const wrong=await call('/api/content?path=book.md&sha256='+entry.sha256+'&offset=0',{method:'POST',body:Buffer.alloc(book.length,0)});
  check(wrong.status===422 && !existsSync(join(target,'book.md')),'wrong bytes fail checksum and remain invisible');
  check((await call('/api/content?path=../escape&sha256='+entry.sha256+'&offset=0',{method:'POST',body:book})).status===400,'recovery rejects path traversal');
  check((await call('/api/content?path=unknown.md&sha256='+entry.sha256+'&offset=0',{method:'POST',body:book})).status===409,'clients cannot invent new catalogue entries');
  let rejected=0;await fillMissing({call,root:config.root,read:async f=>f.path==='book.md'?new Blob([Buffer.alloc(book.length)]):null,refused:()=>rejected++});
  check(rejected===1 && !existsSync(join(target,'book.md')),'a mismatching cache is rejected without stopping recovery of other clients');
  const browser=await fillMissing({call,root:config.root,read:async f=>f.path==='book.md'?new Blob([book]):null});
  check(browser.sent===1 && readFileSync(join(target,'book.md')).equals(book),'browser-held bytes restore the missing file');
  check((await call('/api/content?path=book.md&sha256='+entry.sha256+'&offset=0',{method:'POST',body:book})).status===409,'a completed request cannot replay over existing content');
  const cancel=pending.files.find(f=>f.path==='cancel.md');
  await call('/api/content?path=cancel.md',{method:'DELETE'});
  check((await call('/api/content?path=cancel.md&sha256='+cancel.sha256+'&offset=0',{method:'POST',body:'# Cancel me\n'})).status===409,'cancelled recovery cannot be resurrected by an old client');
  check(pending.files.some(f=>f.path==='phone.md'),'phone-held document is requested before reader startup');
  let browserProcess;
  for (const options of process.env.HUB_TEST_BROWSER ? [{executablePath:process.env.HUB_TEST_BROWSER}] : [{channel:'chrome'},{channel:'msedge'},{executablePath:'/usr/bin/chromium'},{}]) {
    try { browserProcess=await chromium.launch(options); break; } catch { /* next installed browser */ }
  }
  assert.ok(browserProcess,'install Chrome/Chromium or set HUB_TEST_BROWSER');
  try {
    const context=await browserProcess.newContext({serviceWorkers:'allow'});
    await context.addCookies([{name:'hub_device_'+port,value:'test-device.test-credential',url:origin}]);
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin);
    await page.waitForFunction(()=>document.getElementById('hubTitle')?.textContent==='Portable library');
    await page.evaluate(async root=>{const {idb}=await import('/local.js');await idb.put('docs',{key:root+'|phone.md',root,path:'phone.md',text:'# From the phone\n\nKept before the move.\n',ts:Date.now()});await idb.put('docs',{key:root+'|older.md',root,path:'older.md',text:'# Older\n\nOld words.\n',ts:Date.now()});await idb.put('docs',{key:root+'|phone-large.mp3',root,path:'phone-large.mp3',blob:new Blob([new Uint8Array(17*1024*1024+3).fill(23)]),ts:Date.now()});},config.root);
    await page.reload();
    for(let i=0;i<200 && (!existsSync(join(target,'phone.md'))||!existsSync(join(target,'phone-large.mp3')));i++) await new Promise(r=>setTimeout(r,100));
    check(readFileSync(join(target,'phone.md'),'utf8').includes('Kept before the move'),'the installed reader automatically contributes a kept copy after reload');
    check(readFileSync(join(target,'phone-large.mp3')).equals(largePhone),'old large browser copies recover in chunks without a saved checksum or whole-file hash in browser memory');
    // What was readable before the move still is: a kept copy, though another version than the hub waits for.
    await page.goto(origin+'/?doc=older.md');
    check(await page.waitForFunction(()=>document.body.innerText.includes('Old words'),null,{timeout:10000}).then(()=>true,()=>false) && !existsSync(join(target,'older.md')),'a kept copy of a file still waiting for its source opens as before, and is not offered as its contents');
    await page.goto(origin+'/?doc=waiting.md');
    check(await page.waitForFunction(()=>document.body.innerText.includes('Not here yet') && !document.body.innerText.includes('no longer in the folder'),null,{timeout:10000}).then(()=>true,()=>false),'a file with no copy here says it has not arrived yet, not that it was deleted');
    check(errors.length===0,'reader recovery completes without JavaScript errors');
    await context.close();
  } finally {await browserProcess.close();}
  const large=pending.files.find(f=>f.path==='large.mp3');
  const chunk=await call('/api/content?path=large.mp3&sha256='+large.sha256+'&offset=0',{method:'POST',body:big.subarray(0,4194304)});
  check(chunk.ok && (await chunk.json()).offset===4194304 && !existsSync(join(target,'large.mp3')),'partial chunks remain invisible');
  await stop();await start(target,targetState,targetSpaces);
  let resumed=0;
  const tracked=async(path,opts)=>{if(opts?.method==='POST'&&path.includes('large.mp3'))resumed+=opts.body.size;return call(path,opts)};
  await sendContent(tracked,large,new Blob([big]));
  check(readFileSync(join(target,'large.mp3')).equals(big) && resumed<big.length+4194304,'browser resumes an interrupted transfer from the server offset');
  // Reuse a paired credential in the desktop source's private state, as --pair does.
  make(join(state,'contributors',hash(origin)+'.json'),JSON.stringify({cookie}));
  let desktop;
  await contribute({folder:source,hub:origin,state,once:true,onResult:r=>desktop=r});
  check(desktop.sent>=3,'desktop source supplies CSS, empty files and approved external originals');
  check(readFileSync(join(target,'Originals','linked.md'),'utf8')==='# Linked original\n','registered symlink data is recovered from the original computer');
  check(readFileSync(join(target,'conflict.md'),'utf8')==='# Local version must survive\n','different destination files are never overwritten');
  let repeat;await contribute({folder:source,hub:origin,state,once:true,onResult:r=>repeat=r});
  check(repeat.sent===0,'a repeated contributor pass sends no already-present files');
  check((await (await call('/api/docs')).json()).some(d=>d.path==='book.md'&&!d.unavailable),'a recovered document is listed normally');
  await call('/api/file?path=book.md',{method:'DELETE'});
  check((await call('/api/content?path=book.md&sha256='+entry.sha256+'&offset=0',{method:'POST',body:book})).status===409,'a deleted recovered file cannot be resurrected by a stale client');
  check(readFileSync(join(source,'large.mp3')).equals(big),'desktop contribution never changes source bytes');
  check((await call('/api/upload?path=Originals/new.md',{method:'POST',body:'# No write'})).status===400,'recovered external folders retain their read-only policy');
  await stop();
  const backDir=join(work,'return');mkdirSync(backDir);
  run(['out',backDir],handoffEnv(target,targetState,targetSpaces));
  const backArchive=join(backDir,readdirSync(backDir).find(x=>x.endsWith('.tar')));
  const inode=statSync(join(source,'large.mp3')).ino;
  run(['in',backArchive],handoffEnv(source,state,spaces));
  check(existsSync(join(source,'large.mp3')) && statSync(join(source,'large.mp3')).ino===inode,'return handoff reuses original large files without copying or network transfer');
  check(!existsSync(join(source,'book.md')) && !existsSync(join(source,'cancel.md')),'return handoff does not resurrect deleted or cancelled files from the old source');
  await start(source,state,spaces);
  const backMissing=await (await call('/api/content')).json();
  check(!backMissing.files.some(f=>f.path==='large.mp3'||f.path==='Originals/linked.md'),'return handoff resolves the original computer’s registered links and local data');
  make(join(targetState,'contributors',hash(origin)+'.json'),JSON.stringify({cookie}));
  let backResult;await contribute({folder:target,hub:origin,state:targetState,once:true,onResult:r=>backResult=r});
  check(backResult.sent===1 && readFileSync(join(source,'conflict.md'),'utf8')==='# Local version must survive\n','the former destination can supply its newer version when it becomes a client');
  make(join(source,'.hub-content.json'),'{broken');
  check((await call('/api/content')).status===500,'damaged recovery metadata is reported instead of claiming all files are present');
  await stop();
  const broken=spawnSync(process.execPath,[join(hub,'handoff.mjs'),'out',backDir],{env:handoffEnv(source,state,spaces),encoding:'utf8'});
  check(broken.status!==0 && JSON.parse(readFileSync(join(state,'handoff.json'),'utf8')).holds,'a damaged catalogue blocks export without handing away the source identity');
  console.log(`PASS: ${checks} content handoff/recovery checks`);
} finally {await stop();rmSync(work,{recursive:true,force:true});}
