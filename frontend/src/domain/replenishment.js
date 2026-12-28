// Quantity precision matches the inventory editor. Keep unknown prices out of the subtotal.
export function replenishment(items) {
  const lines = items.filter(item => (item.isActive ?? item.IsActive) !== false).map(item => {
    const current = Number(item.currentQuantity ?? item.CurrentQuantity);
    const minimum = Number(item.minimumQuantity ?? item.MinimumQuantity);
    const quantity = Math.round((minimum-current)*1000)/1000;
    const cost = Number(item.unitCost ?? item.UnitCost);
    return { item, current, minimum, quantity, cents: cost > 0 && Number.isFinite(cost) ? Math.round(quantity*cost*100) : null };
  }).filter(line => Number.isFinite(line.quantity) && line.quantity > 0)
    .sort((a,b) => Number(a.current>0)-Number(b.current>0) || (b.cents??0)-(a.cents??0));
  return { lines, subtotal: lines.reduce((sum,line)=>sum+(line.cents??0),0),
    unpriced: lines.filter(line=>line.cents===null).length };
}
