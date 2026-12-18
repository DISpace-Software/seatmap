import { useEffect } from 'react';

export function useDraft(drafts, active) {
  useEffect(() => {
    if (!active) return;
    const token = Symbol();
    drafts.add(token);
    const protect = event => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protect);
    return () => {
      drafts.delete(token);
      window.removeEventListener('beforeunload', protect);
    };
  }, [active, drafts]);
}
