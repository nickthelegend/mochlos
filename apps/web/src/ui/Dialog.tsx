/** Native modal dialog: focus stays inside, Esc and a tap outside close it. A bottom sheet on phones. */
import { useEffect, useRef, type ReactNode } from "react";
import { Close } from "./glyphs";

export function Dialog({ open, onClose, label, title, children }: { open: boolean; onClose: () => void; label: string; title?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => void (document.documentElement.style.overflow = was);
  }, [open]);
  return (
    <dialog ref={ref} className="dlg ui scroll-thin" aria-label={label} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      {open ? (
        <>
          <div className="sticky top-0 z-10 flex h-14 items-center justify-between bg-panel pl-5 pr-2">
            <span className="flex min-w-0 items-center gap-2.5 text-[17px] font-medium">{title ?? label}</span>
            <button type="button" className="grid h-11 w-11 place-items-center rounded-full text-t2 hover:text-t1" aria-label="Close" onClick={onClose}>
              <Close size={20} />
            </button>
          </div>
          {children}
        </>
      ) : null}
    </dialog>
  );
}
