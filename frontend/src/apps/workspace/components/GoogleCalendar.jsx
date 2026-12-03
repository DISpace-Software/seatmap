import React from "react";
import { getLanguage } from "../i18n/messages.js";
export function GoogleCalendar() {
  const en = getLanguage() === "en";
  return <details className="surface" style={{ padding: 16, marginBottom: 16 }}>
    <summary style={{ cursor: "pointer", fontWeight: 600 }}>Google Calendar</summary>
    <p>{en ? "Your shifts and approved time off in a separate EKIPO calendar. Personal events are not read; medical documents are never shared." : "Вашите смени и одобрени отсъствия в отделен календар EKIPO. Личните събития не се четат; медицински документи не се споделят."}</p>
    <p className="muted">{en ? "This web preview uses local demo data. Calendar connection is available in the connected mobile app after the administrator completes Google configuration." : "Този уеб преглед използва локални демоданни. Свързването е в мобилното приложение със служебен вход, след като администраторът завърши настройката на Google."}</p>
  </details>;
}
