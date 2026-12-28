import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesHistory, pickupTotals } from '../../components/admin/pickup/history.js';

test('closed pickup totals exclude declined orders and unknown timings',()=>{
  const item = {key:'menu:1',quantity:2,name:'Pizza'};
  const row = {status:'completed',totalMinor:829,items:[item]};
  const totals = pickupTotals([row,{...row, status:'declined'},
    {...row,items:[{...item,name:null}],acceptedAtUtc:'2026-11-02T23:50:00Z',readyAtUtc:'2026-11-03T00:15:00Z'}]);
  assert.deepEqual(totals,{total:1658,count:2,declined:1,unknown:2,timed:1,minutes:25,
    dishes:[{key:'menu:1',name:'Pizza',count:2}]});
  assert.equal(pickupTotals([row]).minutes,null);
});
test('photo lunch line positions are local to one order',()=>{
  const rows=['Soup','Cake','SOUP'].map(name=>({status:'completed',totalMinor:100,items:[{name,key:'lunch:0',quantity:1}]}));
  assert.deepEqual(pickupTotals(rows).dishes.map(d=>d.count),[2,1]);
});
test('pickup search handles formatted phones and archived order numbers',()=>{
  assert.equal(matchesHistory({phone:'+359 888-000-111'},'888000'),true);
  assert.equal(matchesHistory({number:'P1234'},'#p1234'),true);
  assert.equal(matchesHistory({number:'P1234'},'undefined'),false);
});
