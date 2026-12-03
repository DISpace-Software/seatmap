import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../data/seed.js';
import { execute } from '../application/execute.js';
import { channelsFor } from '../domain/chat.js';
const owner={name:'Елена',role:'manager'}, staff={name:'Мартин',role:'staff'};
const run=(s,type,p,actor=owner)=>execute(s,{type,payload:p},actor);
test('legacy chat channels are scoped and do not mutate snapshots',()=>{
 const s=seed('casa'), before=structuredClone(s);
 assert.equal(channelsFor(s,owner).length,4);
 assert.deepEqual(channelsFor(s,staff).map(c=>c.name),['Общий','Кухня']);
 assert.deepEqual(s,before);
});
test('private membership and message authorship are enforced',()=>{
 let s=run(seed('casa'),'chat.channel',{name:'Private',members:[]});const channel=s.chatChannels.at(-1).id;
 assert.throws(()=>run(s,'chat.send',{channel,text:'x'},staff));
 s=run(s,'chat.send',{channel,text:'private'});
 assert.throws(()=>run(s,'chat.react',{channel,id:s.chatMessages[0].id},staff));
 assert.throws(()=>run(s,'chat.edit',{channel,id:s.chatMessages[0].id,text:'x'},staff));
});
test('threads, edits, pins and reversible reactions retain message identity',()=>{
 let s=run(seed('casa'),'chat.send',{channel:'channel-0',text:'hello'}); const id=s.chatMessages[0].id;
 s=run(s,'chat.send',{channel:'channel-0',text:'reply',parent:id},staff);
 assert.equal(s.chatMessages[1].parent,id);
 s=run(s,'chat.edit',{channel:'channel-0',id,text:'updated'});
 s=run(s,'chat.pin',{channel:'channel-0',id});assert.equal(s.chatMessages[0].pinned,true);
 for(let i=0;i<2;i++)s=run(s,'chat.react',{channel:'channel-0',id},staff);
 assert.equal(s.chatMessages[0].reactions.length,0);
 assert.equal(s.chatMessages[0].text,'updated');
});
test('bad references and empty messages fail atomically',()=>{
 const s=seed('casa'),before=structuredClone(s);
 for(const p of [{text:''},{text:'x',parent:'missing'},{text:'x',link:{type:'task',id:'missing'}}])assert.throws(()=>run(s,'chat.send',{channel:'channel-0',...p}));
 assert.deepEqual(s,before);
});
test('task attachment cannot widen visibility beyond its assignee and managers',()=>{
 let s=seed('casa');const task=s.tasks.find(t=>t.owner==='Мартин');
 assert.throws(()=>run(s,'chat.send',{channel:'channel-0',text:'x',link:{type:'task',id:task.id}}));
 s=run(s,'chat.channel',{name:'Task discussion',members:['Мартин']});
 s=run(s,'chat.send',{channel:s.chatChannels.at(-1).id,link:{type:'task',id:task.id}},staff);
 assert.equal(s.chatMessages[0].link.id,task.id);
});
test('voice-only messages persist, invalid media and oversized recordings are rejected',()=>{
 const s=seed('casa');
 const voice={data:'data:audio/webm;codecs=opus;base64,YQ==',seconds:2};
 const next=run(s,'chat.send',{channel:'channel-0',voice});
 assert.deepEqual(next.chatMessages[0].voice,voice);
 for(const invalid of [{...voice,seconds:61},{...voice,data:'javascript:alert(1)'},{...voice,data:'data:text/html;base64,YQ=='},{...voice,data:'data:audio/webm;base64,'+'A'.repeat(1000101)}])assert.throws(()=>run(s,'chat.send',{channel:'channel-0',voice:invalid}));
 assert.equal(s.chatMessages,undefined);
});
test('deletion removes content and voice, preserves replies, and enforces ownership',()=>{
 let s=run(seed('casa'),'chat.send',{channel:'channel-0',text:'private content',voice:{data:'data:audio/webm;base64,YQ==',seconds:1}});
 const id=s.chatMessages[0].id;
 s=run(s,'chat.send',{channel:'channel-0',parent:id,text:'reply'},staff);
 assert.throws(()=>run(s,'chat.delete',{channel:'channel-0',id},staff));
 s=run(s,'chat.delete',{channel:'channel-0',id});
 assert.equal(s.chatMessages[0].text,''); assert.equal(s.chatMessages[0].voice,null);
 assert.equal(s.chatMessages[1].parent,id);
 assert.throws(()=>run(s,'chat.edit',{channel:'channel-0',id,text:'restore'}));
 s=run(s,'chat.delete',{channel:'channel-0',id:s.chatMessages[1].id},staff);
 assert.ok(s.chatMessages[1].deleted);
});
