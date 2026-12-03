import test from 'node:test';
import assert from 'node:assert/strict';
import { sortTasks, isOverdue, taskPriorities } from '../domain/taskPriority.js';
import { execute } from '../application/execute.js';
import { seed } from '../data/seed.js';
const manager = { name:'Елена', role:'manager' };
test('priority and deadline ordering keep completed tasks last without mutating input', () => {
 const tasks=[{id:'low',priority:'low',due:'2026-12-01',status:'new'},{id:'done',priority:'urgent',due:'2026-11-01',status:'done'},{id:'normal',priority:'normal',due:'2026-12-04',status:'new'},{id:'urgent',priority:'urgent',due:'2026-12-05',status:'blocked'}];
 const before=structuredClone(tasks);
 assert.deepEqual(sortTasks(tasks).map(t=>t.id),['urgent','normal','low','done']);
 assert.deepEqual(sortTasks(tasks,'due').map(t=>t.id),['low','normal','urgent','done']);
 assert.deepEqual(tasks,before);
});
test('overdue uses calendar dates and excludes completed or undated work', () => {
 assert.equal(isOverdue({due:'2026-12-02',status:'blocked'},'2026-12-03'),true);
 for (const task of [{due:'2026-12-03',status:'new'},{due:'2026-12-01',status:'done'},{status:'new'}]) assert.equal(isOverdue(task,'2026-12-03'),false);
});
test('all four priorities survive creation and subsequent editing', () => {
 for (const priority of taskPriorities) {
  const initial=seed('casa');
  const payload={title:'Priority check',owner:initial.people[0].name,department:'Зал',due:'2026-12-04',priority};
  const created=execute(initial,{type:'task.create',payload},manager);
  assert.equal(created.tasks[0].priority,priority);
  const changed=execute(created,{type:'task.update',payload:{...payload,id:created.tasks[0].id,priority:'low'}},manager);
  assert.equal(changed.tasks[0].priority,'low');
 }
});
test('invalid priority is rejected atomically and employees cannot edit priority', () => {
 const initial=seed('casa'), before=structuredClone(initial),task=initial.tasks[0];
 for (const priority of ['critical','__proto__','constructor']) {
  for (const type of ['task.create','task.update']) assert.throws(()=>execute(initial,{type,payload:{...task,priority}},manager),/приоритет/);
 }
 assert.deepEqual(initial,before);
 assert.throws(()=>execute(initial,{type:'task.update',payload:{...task,priority:'urgent'}},{name:task.owner,role:'staff'}));
});
test('legacy normal priorities retain their place between high and low', () => {
 const tasks=['low','normal','high','urgent'].map(priority=>({priority,status:'new',due:'2026-12-04'}));
 assert.deepEqual(sortTasks(tasks).map(t=>t.priority),taskPriorities);
});
