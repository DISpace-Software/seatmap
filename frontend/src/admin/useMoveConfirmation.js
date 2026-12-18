import { useEffect, useRef, useState } from 'react';
import { needsGuestMoveConfirmation } from '../domain/adminMap/shiftSchedule.js';

export function useMoveConfirmation() {
  const [request, setRequest] = useState(null);
  const pending = useRef(null);

  useEffect(() => () => {
    pending.current?.(false);
    pending.current = null;
  }, []);

  function confirmMove(reservation, target) {
    if (!needsGuestMoveConfirmation(reservation, target)) return true;
    return ask({ reservation, target });
  }

  function ask(details) {
    if (pending.current) return false;
    return new Promise(resolve => {
      pending.current = resolve;
      setRequest(details);
    });
  }

  function finish(accepted) {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(accepted);
  }

  return { request, confirmMove, confirmSameTime: (target, conflict) => ask({ target, conflict }), finish };
}
