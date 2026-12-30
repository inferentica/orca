import {createRequire} from 'node:module'
import fs from 'node:fs'
import {execFileSync as exec} from 'node:child_process'
import crypto from 'node:crypto'
const root=process.cwd(), temp=process.env.RUNNER_TEMP,out=temp+'/results'
const {_electron}=createRequire(root+'/package.json')('playwright-core')
const A='aaaaaaaa-0000-4000-8000-000000000001', B='bbbbbbbb-0000-4000-8000-000000000002'
const host=root+'/native/orca-terminal-host/.build/darwin-arm64/orca-terminal-host'
const hash=crypto.createHash('sha256').update(fs.readFileSync(host)).digest('hex')
let name,run,page,app,build
const log=(...args)=>console.log(name,JSON.stringify(args).replaceAll(run,'<fixture>').replaceAll(root,'<repo>').replaceAll(temp,'<temp>'))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const starts = () => (fs.existsSync(run + '/starts.jsonl') ? fs.readFileSync(run + '/starts.jsonl', 'utf8').trim().split('\n').map(JSON.parse) : [])
const rpc = (method, params) => page.evaluate(([m, p]) => window.api.runtime.call({ method: m, params: p }), [method, params])
const wt = () => page.evaluate(() => window.__store.getState().activeWorktreeId ?? Object.values(window.__store.getState().worktreesByRepo).flat()[0]?.id)
const wait = async (f, ms = 25000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw Error('timeout ' + name); await page.waitForTimeout(200) } }
const seen = () => page.evaluate(() => [...document.querySelectorAll('[data-terminal-account-refusal],[data-terminal-error-toast]')].map((e) => ({ kind: e.dataset.terminalAccountRefusal ?? 'CARD', surface: e.dataset.surface, text: e.innerText, buttons: [...e.querySelectorAll('button')].map((x) => x.innerText), leaf: e.closest('[data-leaf-id]')?.dataset.leafId, w: e.clientWidth, h: e.clientHeight, shown: e.checkVisibility() })))
const shot = async (n) => { fs.mkdirSync(out, { recursive: true }); await page.screenshot({ path: `${out}/${n}.png`, timeout: 15000 }); return n }
const steps = {
  async open() {
    await page.waitForFunction(() => window.__store?.getState().workspaceSessionReady)
    await page.evaluate(async (p) => { const r = await window.api.repos.add({ path: p }); const s = window.__store.getState(); await s.fetchRepos({ runtimeEnvironmentId: null, throwOnError: true }); await s.updateRepo(r.repo.id, { externalWorktreeVisibility: 'show' }); await s.fetchWorktrees(r.repo.id); s.setActiveWorktree(window.__store.getState().worktreesByRepo[r.repo.id][0].id) }, run + '/project')
    return wt()
  },
  async agent(name) {
    const n = starts().length
    const r=await rpc('agent.launch',{agent:name,surface:'terminal',target:{kind:'existing',worktree:'path:'+run+'/project'},presentation:'focused'})
    log('launch rpc',r.ok,r.error,r.result?.outcome?.paneKey)
    if(!r.ok)throw Error('launch failed')
    await wait(()=>starts().length>n,12000);await delay(2400)
    const id=await page.evaluate(()=>window.__store.getState().activeTabId)
    return { tab: id, start: starts().at(-1), session: await page.evaluate((t) => [...window.__store.getState().agentStatusByPaneKey].filter(([k]) => k.startsWith(t)).map(([, v]) => [v.state, v.providerSession]), id) }
  },
  split: (dir = 'vertical') => page.evaluate((d) => { const s = window.__store.getState(); const m = window.__paneManagers.get(s.activeTabId); m.splitPane(m.getActivePane().id, d); return m.getPanes().map((p) => p.leafId) }, dir),
  tab: (id) => page.evaluate((id) => { window.__store.getState().setActiveTab(id) }, id),
  select: (p, id) => rpc('accounts.selectData', { provider: p, accountId: id }),
  remove: (p, id) => rpc('accounts.removeData', { provider: p, accountId: id }),
  sleep: async () => { const w = await wt(); const r = await rpc('worktree.sleep', { worktree: 'id:' + w }); await page.waitForTimeout(1500); return r },
  wake: async () => { const w = await wt(); await page.evaluate((w) => { const s = window.__store.getState(); s.setActiveWorktree(null); s.setActiveWorktree(w) }, w); await page.waitForTimeout(3000); return seen() },
  seen, starts, shot,
  theme: async (t) => { await page.evaluate((t) => window.__store.getState().updateSettings({ theme: t }), t); await page.waitForTimeout(700) },
  set: async (j) => { await page.evaluate((j) => window.__store.getState().updateSettings(JSON.parse(j)), j); await page.waitForTimeout(700) },
  async retry(ms = 4000) { const n = starts().length; await page.locator('[data-terminal-account-refusal] button:visible').first().click(); const during = await seen(); await page.waitForTimeout(+ms); return { during: during.map((x) => x.buttons), newStarts: starts().slice(n), after: await seen() } },
  reload: async () => { await page.reload(); await page.waitForFunction(() => window.__store?.getState().workspaceSessionReady, null, { timeout: 30000 }); await page.waitForTimeout(4000); return seen() },
  tabs: () => page.evaluate(() => { const s = window.__store.getState(); return (s.tabsByWorktree[s.activeWorktreeId] ?? []).map((t) => ({ id: t.id, title: t.title, agent: t.launchAgent, ptys: s.ptyIdsByTabId[t.id], leaves: Object.keys(s.terminalLayoutsByTabId[t.id]?.ptyIdsByLeafId ?? {}), starts: Object.entries(s.terminalPaneStartsByPaneKey??{}).filter(([k]) => k.startsWith(t.id)).map(([, v]) => [v.status, v.reason]) })) }),
  records: () => page.evaluate(() => Object.entries(window.__store.getState().sleepingAgentSessionsByPaneKey??{}).map(([k, r]) => ({ k, agent: r.agent, origin: r.origin, account: r.launchConfig?.agentEnv?.ORCA_DATA_ACCOUNT_ID, session: r.providerSession?.id }))),
  type: async (text) => { await page.keyboard.type(text); await page.keyboard.press('Enter'); await page.waitForTimeout(800); return page.evaluate(() => { const s = window.__store.getState(); return window.__paneManagers.get(s.activeTabId)?.getPanes().map((p) => { const b = p.terminal.buffer.active; return Array.from({ length: Math.min(b.length, 12) }, (_, i) => b.getLine(i)?.translateToString(true)).filter(Boolean) }) }) },
  rpc: (m, p) => rpc(m, JSON.parse(p ?? '{}')),
}
const services=new Map()
function snapshot(){
 const rows=exec('/bin/ps',['-axo','pid=,ppid=,lstart=,comm='],{encoding:'utf8'}).trim().split('\n')
 return rows.map(r=>r.trim().match(/^(\d+)\s+(\d+)\s+(.{24})\s+(.+)$/)).filter(Boolean).map(m=>({pid:+m[1],parent:+m[2],born:m[3],cmd:m[4]}))
}
function proof(){
 const live=exec('/usr/sbin/lsof',['-nP','-Fpcfn',host],{encoding:'utf8'}),procs=snapshot()
 const pids=[]
 for(const item of live.split(/\n(?=p\d+\n)/)){
  if(!item.includes('ftxt')||!item.includes('n'+host))continue
  const p=procs.find(x=>x.pid===Number(item.split('\n')[0].slice(1)))
  if(!p)continue
  const parent=procs.find(x=>x.pid===p.parent)
  if(parent&&parent.pid!==app.process().pid&&parent.cmd.includes('Electron'))services.set(parent.pid,parent.born)
  services.set(p.pid,p.born); pids.push([p.pid,p.parent,p.born])
 }
 log('live mapping',hash,pids)
 if(!pids.length)throw Error('missing terminal host')
}
async function dismiss(){
 for(let i=0;i<4;i++){
 await page.evaluate(()=>{for(const b of document.querySelectorAll('button'))if(b.checkVisibility()&&/^(Keep Minimal|Stay in terminal|Got it|Dismiss|Skip|Not now|Later|No thanks)$/i.test(b.textContent.trim()))b.click()})
 await delay(320)
 }
}
async function start(version='head'){
 if(build!==version){
  if(build)fs.renameSync('out',temp+'/'+build)
  fs.renameSync(temp+'/'+version,'out'); build=version
 }
 const home=run+'/home'
 const env={HOME:home,USERPROFILE:home,PS1:'$ ',XDG_DATA_HOME:home+'/.local/share',XDG_STATE_HOME:home+'/.local/state',APPDATA:home+'/appdata',TMPDIR:run+'/tmp/',XDG_CONFIG_HOME:home+'/.config',XDG_CACHE_HOME:home+'/.cache',XDG_RUNTIME_DIR:run+'/run',CLAUDE_CONFIG_DIR:home+'/.claude',CODEX_HOME:home+'/.codex',SHELL:'/bin/zsh',USER:process.env.USER,LANG:'en_US.UTF-8',TERM:'xterm-256color',RIG_RUN:run,PATH:run+'/bin:'+process.env.PATH,ORCA_E2E_USER_DATA_DIR:run+'/profile',ORCA_E2E_HOME_DIR:home,ORCA_BACKGROUND_LAUNCH:'1',ORCA_E2E_HEADLESS:'1',ORCA_DISABLE_MACOS_LOGIN_SHELL:'1',ORCA_TELEMETRY_DISABLED:'1',NODE_ENV:'development',DO_NOT_TRACK:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
 app=await _electron.launch({executablePath:root+'/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',args:[root,'-ApplePersistenceIgnoreState','YES','--password-store=basic','--use-mock-keychain','--disable-background-networking'],env,timeout:38000})
 log('launch',version,app.process().pid)
 page=await app.firstWindow({timeout:25000})
 page.setDefaultTimeout(7000)
 await page.setViewportSize({width:1366,height:807})
 await page.waitForFunction(()=>window.__store?.getState().workspaceSessionReady,null,{timeout:25000})
 await delay(2000);await page.keyboard.press('Escape')
 await dismiss()
}
async function stop(cold=true){
 if(app){
  try{proof()}catch(e){log('proof error',e.message)}
  const child=app.process()
  await Promise.race([app.close().catch(()=>{}),delay(12000)])
  if(child.exitCode==null&&child.signalCode==null)child.kill('SIGKILL')
  log('quit',child.exitCode,child.signalCode)
  app=null;page=null;await delay(800)
 }
 for(const [pid,t] of services){
  if(!snapshot().some(p=>p.pid===pid&&p.born===t))continue
  log('survived',pid)
  if(cold)process.kill(pid,'SIGKILL')
 }
 if(cold){await delay(1200);log('still alive',snapshot().filter(p=>services.get(p.pid)===p.born).map(p=>p.pid));services.clear()}
}
const providers=['opencode','devin','muse']
const programs=['opencode','opencode2','devin','muse']
async function inspect(label){
 log(label,await steps.tabs(),await seen(),await steps.records(),starts(),await page.locator('[data-terminal-sleeping-pane]:visible').count())
}
async function activate(id){
 await steps.tab(id);await delay(1200)
 const target=page.locator('[data-terminal-sleeping-pane]:visible').first()
 if(await target.count()){await target.click();log('clicked sleep overlay');await delay(3000)}
}
async function trial(label,fn,version='head'){
 name=label;run=process.env.HOME+'/'+label
 exec('/bin/bash',[temp+'/check/seed.sh',run])
 try{
  await start(version);await steps.open();await delay(2000);await dismiss()
  await fn()
 }catch(e){
  log('error',e.stack?.slice(0,900))
  if(fs.existsSync(run+'/calls'))log('calls',fs.readFileSync(run+'/calls','utf8').slice(-300))
  if(page){log('buffers',await page.evaluate(()=>[...window.__paneManagers.values()].map(m=>m.getPanes().map(p=>{const b=p.terminal.buffer.active;return Array.from({length:Math.min(b.length,18)},(_,i)=>b.getLine(i)?.translateToString(true)).filter(Boolean)}))).catch(()=>[]));await inspect('error').catch(()=>{});log('screen',await page.locator('body').innerText({timeout:1500}).then(t=>t.slice(-550)).catch(()=>''))}
 }finally{
  await stop()
  if(fs.existsSync(run+'/hooks.log'))log('hooks',fs.readFileSync(run+'/hooks.log','utf8'))
 }
}
const launch=async a=>{const t=await steps.agent(a);log('start',t);return t.tab}
async function workspace(kind){
 const tab=await launch('opencode')
 if(kind==='split'){log('split',await rpc('terminal.split',{terminal:handle('opencode'),direction:'vertical'}));await delay(2700);await inspect('before split sleep')}
 log('select B',await steps.select('opencode',B))
 const other=(await steps.tabs()).find(t=>t.id!==tab).id
 await activate(other)
 log('sleep',await steps.sleep());await inspect('asleep')
 const file=run+'/profile/managed-data-accounts/opencode/accounts.json',saved=fs.readFileSync(file)
 if(kind==='unreadable'||kind==='external')fs.writeFileSync(file,'{')
 else log('remove',await steps.remove('opencode',A))
 await steps.wake();await inspect('before click')
 await clickTab(tab);await activate(tab);await delay(2200);await dismiss();await inspect('wake')
 if((await seen()).some(x=>x.shown)){
 await shot(kind)
 await steps.theme('light');await delay(1200);await shot(kind+'-light');log('light',await seen());await steps.theme('dark')
 }
 if(kind==='unreadable'||kind==='external'){
  const focus=()=>page.evaluate(()=>{const e=document.activeElement;return [e.tagName,e.className,e.getAttribute('role'),e===document.querySelector('[data-terminal-account-refusal] button'),document.hasFocus()]})
  const btn=page.locator('[data-terminal-account-refusal] button:visible').first()
  await btn.focus();log('keyboard before',await focus())
  await page.keyboard.press('Enter');await delay(6500);log('keyboard failed',await focus(),await seen(),starts())
  fs.writeFileSync(file,saved)
  if(kind==='external'){
   const reply=await rpc('session.tabs.activate',{worktree:'id:'+await wt(),tabId:tab,leafId:starts()[0].pane.split(':')[1],notifyClients:false,navigation:'caller',intent:'user'})
   log('external',reply.ok,reply.error)
   await delay(4000);await inspect('external settled');log('external ping',await steps.type('hello'));return
  }
  if(!await btn.evaluate(e=>e===document.activeElement))await btn.focus()
  await page.keyboard.press('Space');await delay(4500)
  log('keyboard result',await focus());await inspect('repaired')
 }else if(kind==='split'){
  const leaf=page.locator('[data-leaf-id]:visible').filter({hasNot:page.locator('[data-terminal-account-refusal]')}).last()
  if(await leaf.count())await leaf.click()
  await delay(2400);log('shell',await steps.type('echo ready'));await inspect('after shell');await shot('split-after')
 }else{
  await stop();await start();await activate(tab);await inspect('restart')
 }
}
async function clickTab(tab){
 const t=page.locator('[data-tab-id="'+tab+'"]:visible').first()
 log('click',tab,await t.count())
 if(await t.count())await t.click()
 else await steps.tab(tab)
 await delay(1800)
}
const handle=a=>fs.readFileSync(run+'/'+a+'.handle','utf8').trim()
for(const k of ['removed','unreadable'])await trial(k,()=>workspace(k))
async function cli(from,args){
 const {execFile}=await import('node:child_process')
 const env={PATH:run+'/bin:'+process.env.PATH,HOME:run+'/home',APPDATA:run+'/home/appdata',USERPROFILE:run+'/home',ORCA_USER_DATA_PATH:run+'/profile',ORCA_BACKGROUND_LAUNCH:'1',ORCA_TELEMETRY_DISABLED:'1'}
 return new Promise(resolve=>execFile(process.execPath,[root+'/out/cli/index.js','orchestration',...args,...(from?['--from',from]:[]),'--json'],{cwd:run+'/project',env,timeout:105000},(err,stdout,stderr)=>{
 const text=(stdout||stderr).slice(0,1600);log('cli',args[0],text,err?.code,err?.signal)
 try{resolve(JSON.parse(stdout))}catch{resolve({})}
 }))
}
for(const provider of ['opencode','muse','devin'])await trial('follow-'+provider,async()=>{
 const sender=provider==='devin'?'muse':'devin'
 await launch(sender);const from=handle(sender)
 const res=await cli(from,['worker-start','--agent',provider,'--worktree','current','--spec','Read the blue note','--timeout-ms','45000'])
 await delay(4000);await inspect('started')
 const to=res.result?.terminal??handle(provider)
 const workerTab=starts().find(x=>x.agent===provider)?.pane.split(':')[0]
 const data=JSON.stringify(res),dispatch=data.match(/ctx_[a-z0-9]+/)?.[0],task=data.match(/task_[a-z0-9]+/)?.[0]
 if(!dispatch||!task)throw Error('no fixture dispatch')
 await cli(to,['send','--type','worker_done','--subject','Blue','--body','Read the note. It was blue. Complete.','--task-id',task,'--dispatch-id',dispatch,'--outcome','succeeded'])
 await delay(6500)
 await cli(null,['worker-release','--dispatch',dispatch])
 await delay(3000);await inspect('released')
 if((await steps.tabs()).some(t=>t.id===workerTab)){
 await page.evaluate(t=>window.__store.getState().closeTab(t),workerTab).catch(e=>log('close',e.message));await delay(2500)
 }
 log('selection',await steps.select(provider,B));log('removal',await steps.remove(provider,A))
 await cli(from,['send','--to','dispatch:'+dispatch,'--type','handoff','--subject','Note','--body','Read again'])
 await delay(4000);await inspect('follow');log('answer',await page.locator('body').innerText().then(x=>x.slice(-280)))
})
process.exit()
