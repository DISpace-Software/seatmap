export const orderTotal = (o) =>
  Math.round(
    (o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.delivery) * 100,
  ) / 100;
