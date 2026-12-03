import test from 'node:test';
import assert from 'node:assert/strict';
import {execute} from '../application/execute.js';
import {seed} from '../data/seed.js';
const file={id:'f',name:'instructions.pdf',mime:'application/pdf',size:5,data:'data:application/pdf;base64,JVBERi0='};
test('task attachments and description survive creation and edit without losing other fields',()=>{
 const s=seed('casa'),actor={name:'Елена',role:'manager'};
 const payload={title:'Delivery',description:'Check temperature',owner:s.people[0].name,department:'Кухня',due:'2026-12-04',attachments:[file]};
 const created=execute(s,{type:'task.create',payload},actor);
 assert.deepEqual(created.tasks[0].attachments,[file]);
 const updated=execute(created,{type:'task.update',payload:{...payload,id:created.tasks[0].id,attachments:[]}},actor);
 assert.deepEqual(updated.tasks[0].attachments,[]); assert.equal(updated.tasks[0].description,'Check temperature');
});
test('unsafe and excessive attachment payloads are rejected atomically',()=>{
 const s=seed('casa'),before=structuredClone(s),actor={name:'Елена',role:'manager'};
 for(const attachments of [[{...file,mime:'text/html'}],Array(4).fill(file),[{...file,size:3000000}],[{...file,data:'javascript:alert(1)'}]]) {
  assert.throws(()=>execute(s,{type:'task.create',payload:{title:'X',owner:s.people[0].name,attachments}},actor));
 }
 assert.deepEqual(s,before);
});
