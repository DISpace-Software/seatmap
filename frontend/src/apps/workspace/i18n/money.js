import { locale } from "./messages.js";
export const money = (n) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "EUR",
  }).format(n);
