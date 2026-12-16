import { useLayoutEffect, useRef } from "react";

export default function CasaDialog({ label, className, onClose, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    // The top layer keeps the underlying navigation inert and restores focus on close.
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => dialog.close?.();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`casa-dialog ${className}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}
