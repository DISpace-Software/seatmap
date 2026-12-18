import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../../config/api';

export async function pickupRequest(adminFetch, path, { method = 'GET', body, signal } = {}) {
  const response = await adminFetch(`${API_BASE_URL}/api/pickup/${path}`, {
    method, signal: signal || AbortSignal.timeout?.(30000), cache: 'no-store',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(new Error('Pickup request failed'), { code: result?.code, status: response.status });
  }
  return result;
}

// A changed date, session, or successful write must win over any earlier read.
export function usePickupData(adminFetch, path, { interval = 0, refresh = 0, paused = false } = {}) {
  const [snapshot, setSnapshot] = useState(null);
  const reading = useRef(null);
  const replace = useCallback(data => {
    reading.current?.abort();
    reading.current = null;
    const updated = Date.now();
    setSnapshot(previous => ({
      adminFetch, path, updated,
      data: typeof data === 'function' ? data(previous?.data) : data,
    }));
  }, [adminFetch, path]);
  const reload = useCallback(async force => {
    if (!path || (interval && document.hidden)) return;
    if (reading.current && force !== true) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const data = await pickupRequest(adminFetch, path, { signal: controller.signal });
      if (reading.current === controller) replace(data);
    } catch (error) {
      if (reading.current !== controller) return;
      const forbidden = [401, 403].includes(error.status);
      setSnapshot(previous => ({
        adminFetch, path, error: forbidden ? 'forbidden' : 'offline',
        // Keep a photo draft mounted if a manual settings refresh loses connectivity.
        ...(!forbidden && (interval || path === 'settings') && previous?.adminFetch === adminFetch && previous.path === path
          ? { data: previous.data, updated: previous.updated } : {}),
      }));
    } finally {
      clearTimeout(timer);
      if (reading.current === controller) reading.current = null;
    }
  }, [adminFetch, path, interval, replace]);

  useEffect(() => {
    if (!path || paused) return;
    void reload();
    const timer = interval ? window.setInterval(reload, interval) : null;
    // Never rebase an open settings/photo draft on a newer server revision.
    const onVisible = () => void reload();
    if (interval) document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      reading.current?.abort();
      reading.current = null;
    };
  }, [reload, path, interval, refresh, paused]);
  const current = snapshot?.adminFetch === adminFetch && snapshot.path === path ? snapshot : null;
  return { data: current?.data, updated: current?.updated, error: current?.error, reload, replace };
}
