import { useState, useCallback, useEffect, useRef } from "react";
import { API_BASE_URL } from "../../../config/api";
import { adminLocalText } from "../../../i18n/adminText.js";
import { getValue } from "../../../admin/api/wireValue.js";

const endpoint = API_BASE_URL + "/api/customers";

// Keep private history and notes in memory only while the directory is open.
// A response belonging to a previous tab/session must never repopulate it.
export function useCustomerCrm(enabled, request, language, reloadReservations) {
  const [profiles, setProfiles] = useState([]);
  const [status, setStatus] = useState("idle");
  const session = useRef(null);
  const read = useRef(null);
  const load = useCallback(async () => {
    if (!session.current) return;
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setStatus("loading");
    try {
      const response = await request(endpoint, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      // During a rolling release an older API may still report bookings as visits.
      if (!Array.isArray(data) || data.some(row => !Number.isInteger(getValue(row, "crmRevision")))) throw new Error();
      if (!controller.signal.aborted) {
        setProfiles(data);
        setStatus("ready");
      }
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  }, [request]);
  useEffect(() => {
    if (!enabled) return;
    session.current = {};
    load();
    return () => {
      session.current = null;
      read.current?.abort();
      setProfiles([]);
      setStatus("idle");
    };
  }, [enabled, load]);

  async function save(customer, { isVip, staffNote, crmRevision }) {
    const current = session.current;
    const failure = adminLocalText(language, "Промените не са запазени. Опитайте отново.", "Changes were not saved. Try again.", "Не удалось сохранить изменения. Попробуйте ещё раз.");
    if (!current || !customer.hasCrm) throw new Error(failure);
    let response;
    try {
      response = await request(endpoint + "/" + customer.profileId + "/crm", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isVip, staffNote, crmRevision }),
      });
    } catch {
      throw new Error(failure);
    }
    if (response.status === 404) {
      throw new Error(adminLocalText(language, "Профилът вече не е наличен. Копирайте текста преди затваряне.", "Profile unavailable. Copy your draft before closing.", "Карточка недоступна. Скопируйте черновик перед закрытием."));
    }
    if (response.status === 409) {
      if (current === session.current) await load();
      throw new Error(adminLocalText(language, "Друг администратор промени профила. Проверете последната версия.", "Another administrator changed this profile. Review the latest version.", "Другой администратор изменил карточку. Сверьте данные с последней версией."));
    }
    if (!response.ok) throw new Error(failure);
    const saved = await response.json();
    if (saved.id !== customer.profileId || !Number.isInteger(saved.crmRevision)) throw new Error(failure);
    if (current === session.current) {
      read.current?.abort();
      setStatus("ready");
      setProfiles(rows => rows.map(row => getValue(row, "id") === saved.id && getValue(row, "crmRevision") < saved.crmRevision
        ? { ...row, ...saved } : row));
      if (customer.isVip !== saved.isVip) void reloadReservations({ silent: true });
    }
    return saved;
  }

  return { profiles, status, load, save };
}
