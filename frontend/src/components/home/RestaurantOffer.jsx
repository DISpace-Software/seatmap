import { useEffect, useState } from "react";
import { normalizeTenantBranding } from "../../config/tenantBranding";
import AfternoonOffer from "./AfternoonOffer";

// Standalone restaurant sites must use the explicit tenant route, never Casa's
// legacy API fallback. A missing configuration or failed request hides the offer.
export default function RestaurantOffer({ tenantId, apiBase, language, onOpenReservation }) {
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    if (!apiBase || !tenantId) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    fetch(`${apiBase.replace(/\/$/, "")}/api/v1/restaurants/${encodeURIComponent(tenantId)}/branding`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Offer unavailable");
        const data = await response.json();
        if (!data || typeof data.name !== "string") throw new Error("Invalid restaurant branding");
        if (!controller.signal.aborted) setLoaded({ tenantId, apiBase, branding: normalizeTenantBranding(data, { tenantId }) });
      })
      .catch(() => { if (!controller.signal.aborted) setLoaded(null); })
      .finally(() => clearTimeout(timeout));
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [tenantId, apiBase]);
  if (!loaded || loaded.tenantId !== tenantId || loaded.apiBase !== apiBase) return null;
  return <AfternoonOffer offer={loaded.branding} language={language} onOpenReservation={onOpenReservation} />;
}
