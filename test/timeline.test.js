const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {openTimeline} = require("../src/timeline");
const {createInsights} = require("../src/insights");
test("BlackBox persists across abrupt close, bounded, clear leaves unrelated data",async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"nova-history-"));
 let time=Date.now(), db=openTimeline(folder);
 t.after(()=>{try{db.close()}catch{} fs.rmSync(folder,{recursive:true,force:true})});
 const init=()=>createInsights({db,now:()=>time,power:{getSystemIdleTime:()=>0,isOnBatteryPower:()=>false},run:async()=>JSON.stringify({processes:[],disks:[]})});
 const api=init();
 assert.ok(db.prepare("PRAGMA max_page_count").get().max_page_count<=51200);
 db.exec("CREATE TABLE unrelated(n); INSERT INTO unrelated VALUES (1)");
 await api.request("record");
 for(let i=0;i<20;i++){time+=5000;api.tick({time,cpu:i,ram:45});}
 await new Promise(resolve=>setImmediate(resolve));
 db.close(); db=openTimeline(folder);
 const next=init();
 const state=await next.request("refresh");
 assert.equal(state.marks.at(-1).reason,"ended");
 assert.equal(state.marks.at(-1).n,20);
 await next.request("clear");
 assert.equal((await next.request("refresh")).marks.length,0);
 assert.equal(db.prepare("SELECT n FROM unrelated").get().n,1);
 next.close();
});
test("2.1 journal preserves original bytes on read-only startup",async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),"nova-upgrade-"));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const core=require("../src/core");
  const file=path.join(folder,"changes.json");
  const raw='[{"id":"game","uid":"94040d27-2153-42d2-b2be-451b766e7cab","before":null,"value":1,"state":"undone","date":1}]\r\n';
  fs.writeFileSync(file,raw);
  const store=core.store(folder);
  await core.journal({},store).recover();
  assert.equal(fs.readFileSync(file,"utf8"),raw);
});
