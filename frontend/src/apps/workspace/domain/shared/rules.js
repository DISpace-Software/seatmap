/** Reject the whole command before its working copy can be committed. */
export const requireValue = (condition, message) => {
  if (!condition) throw Error(message);
};
export const number = (n, min = 0) =>
  Number.isFinite(Number(n)) && Number(n) >= min;
export const cents = (n) => Math.round(Number(n) * 100) / 100;
