import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export default function Dialog({ title, close, children, page }: {
  page?: boolean; title: string; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog className={page ? 'reviewPage' : undefined} ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <header role="none">{page ? <h1>{title}</h1> : <h2>{title}</h2>}<button aria-label="Close" onClick={close}><X /></button></header>
    {children}
  </dialog>;
}

export function download(data: string, name: string) {
  const href = URL.createObjectURL(new Blob([data], { type: name.endsWith('.html') ? 'text/html;charset=utf-8' : 'application/json' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
