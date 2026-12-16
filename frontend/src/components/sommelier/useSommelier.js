import { useEffect, useState } from "react";
import { readSelection } from "../../domain/sommelier.js";

export async function readPublic(url, signal) {
  const response = await fetch(url, {
    signal, referrerPolicy: "no-referrer", credentials: "omit", redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new Error("Sommelier unavailable");
  return response.json();
}

export function useSommelier(apiBase, tenant, language) {
  const endpoint = apiBase && apiBase.replace(/\/$/, "") + "/api/v1/restaurants/" + encodeURIComponent(tenant) + "/sommelier";
  const url = endpoint && endpoint + "/menu?" + new URLSearchParams({ language });
  const [loaded, setLoaded] = useState(null);
  const [selected, select] = useState(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    readPublic(url, controller.signal).then(result => {
      const selection = readSelection(result);
      if (selection && !controller.signal.aborted) setLoaded({ url, ...selection });
    }).catch(() => { /* An optional feature must not interrupt menu browsing. */ })
      .finally(() => clearTimeout(timeout));
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [url]);

  if (!loaded || loaded.url !== url) return null;
  function update(selection) {
    setLoaded({ url, ...selection });
    if (selected && !selection.dishes.has(selected)) select(0);
  }
  return { ...loaded, endpoint, language, selected, select, update };
}
