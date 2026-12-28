import test from 'node:test';
import assert from 'node:assert/strict';
import { periodBounds, reportData, averageFeedback, serviceDate } from '../reports/operations.js';

test('Sofia service date and inclusive reporting periods', () => {
  assert.deepEqual(periodBounds('week','2026-01-03'),['2025-12-28','2026-01-03']);
  assert.deepEqual(periodBounds('2024-02'),['2024-02-01','2024-02-29']);
  assert.equal(serviceDate({createdAtUtc:'2025-12-31T22:30:00Z'},new Map()),'2026-01-01');
  assert.equal(averageFeedback([{foodRating:5,serviceRating:null},{}]),'5.0');
  assert.equal(averageFeedback([]),'—');
});

test('attendance separates walk-ins, no-shows, unknown outcomes and blocks', () => {
  const rows = [{isArrived:true,bookingOrigin:'waitlist'},{isWalkIn:true,hasCompletedVisit:true},
    {isNoShow:true,status:'Cancelled'},{status:'Cancelled'},{},{isHallBlock:true}];
  const r = reportData(rows.map((row,id)=>({id,guestCount:3,reservedDate:'2026-01-01',...row})),[],['','']);
  assert.deepEqual([r.guests,r.visits,r.sources.waitlist.parties,r.noShows,r.cancelled,r.unmarked],[6,1,1,1,1,1]);
});

test('only paid bills contribute sales, cancelled lines and service requests are excluded', () => {
  const orders = ['Paid','Completed','Open','Cancelled'].map(status=>({status,totalPrice:4.20,reservationId:1,
    items:[{name:'Tea',quantity:2,unitPrice:2.1},{status:'Cancelled'},{kind:'WaiterCall'}]}));
  const r = reportData([{id:1,reservedDate:'2026-01-01'}],orders,['2026-01-01','2026-01-01']);
  assert.deepEqual([r.paid,r.closed,r.open,r.products.length,r.products[0].count,r.mismatches],[420,420,420,1,2,0]);
});

import { previousBounds, portionLimit } from '../reports/operations.js';
test('comparison windows do not overlap and account for leap years', () => {
  assert.deepEqual(previousBounds(['2024-03-01','2024-03-07']),['2024-02-23','2024-02-29']);
  assert.equal(previousBounds(['','']),null);
  assert.equal(previousBounds(['2026-01-02','2026-01-01']),null);
});
test('portion forecast aggregates repeated lines and handles fractional units', () => {
  const items = [{id:1,name:'A',currentQuantity:0.3},{id:2,name:'B',currentQuantity:12}];
  const lines = [{inventoryItemId:'1',quantity:0.04},{inventoryItemId:1,quantity:0.06},{inventoryItemId:2,quantity:2}];
  assert.deepEqual(portionLimit(items,lines),{portions:3,name:'A'});
  assert.equal(portionLimit([],lines),null);
  assert.equal(portionLimit(items,[]),null);
});

test('report links to the paid bill whose total differs from its active lines', () => {
  const bill={id:81,tableLabel:'7',status:'Paid',reservationId:1,totalPrice:15,
    items:[{unitPrice:3,quantity:4,name:'Tea'},{unitPrice:3,quantity:1,status:'Cancelled'}]};
  const data=reportData([{id:1,reservedDate:'2026-01-01'}],[bill,{...bill,id:82,status:'New'}],['','']);
  assert.deepEqual(data.discrepancies,[{id:81,table:'7',lines:1200,billed:1500}]);
});

test('booking totals retain unmarked reservations and separate completed visits, walk-ins and outcomes',()=>{
  const rows = [{hasCompletedVisit:true},{},{isWalkIn:true,isArrived:true},{status:'Cancelled'},
    {status:'Cancelled',isNoShow:true},{bookingOrigin:'staff',isArrived:true},{isHallBlock:true}];
  const r = reportData(rows.map((row,id)=>({id,guestCount:3,reservedDate:'2026-01-01',bookingOrigin:'guest',...row})),[],['','']);
  assert.deepEqual(r.totals,{total:5,bookings:3,guests:9,attended:2,cancelled:1,noShows:1});
  assert.equal(r.channels.guest.bookings,2);
  assert.equal(r.channels.staff.attended,1);
  assert.equal(r.guests,9);
});
