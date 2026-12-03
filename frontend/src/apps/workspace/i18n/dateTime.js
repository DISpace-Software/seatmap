import { locale } from "./messages.js";
import { zone } from "../domain/timekeeping.js";

export const clockTime = (value) =>
  new Intl.DateTimeFormat(locale(), {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
