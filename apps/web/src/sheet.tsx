import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './ui';

const QUERY = '(max-width: 880px)';

function useMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const change = () => setMobile(mq.matches);
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, []);
  return mobile;
}

/** Popup, das bündig über der unteren Leiste hochklappt. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <>
      <div className='sheet-bg' onClick={onClose} />
      <div className='sheet' role='dialog' aria-label={title}>
        <div className='sheet-h'>
          <b>{title}</b>
          <button type='button' className='ghost' onClick={onClose}>
            Fertig
          </button>
        </div>
        <div className='sheet-body'>{children}</div>
      </div>
    </>
  );
}

/** Filter: am Desktop unverändert in der Seite, auf dem Handy hinter einem Knopf mit der Zahl der aktiven Filter. */
export function FilterSheet({ count, children }: { count: number; children: ReactNode }) {
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  if (!mobile) return <>{children}</>;
  return (
    <>
      <button type='button' className='ghost fbtn' aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name='sliders' size={16} /> Filter{count > 0 ? ` (${count})` : ''}
      </button>
      {open && (
        <Sheet title='Filter' onClose={() => setOpen(false)}>
          {children}
        </Sheet>
      )}
    </>
  );
}
