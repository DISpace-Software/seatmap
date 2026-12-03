import React, { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n/messages.js';
import { validateTaskFiles } from '../domain/taskFiles.js';

export function TaskFiles({ files = [], onChange, onBusyChange }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function pick(event) {
    const selected = [...event.target.files]; event.target.value = '';
    setBusy(true); onBusyChange?.(true); setError('');
    try {
      if (files.length + selected.length > 3) throw Error();
      const next = [...files];
      for (const file of selected) {
        if (file.size > 2 * 1024 * 1024) throw Error();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const mime = new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-' ? 'application/pdf' : [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v) ? 'image/png' : bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? 'image/jpeg' : null;
        if (!mime) throw Error();
        const data = await new Promise((resolve,reject) => { const r = new FileReader(); r.onload=()=>resolve(r.result); r.onerror=reject; r.readAsDataURL(new Blob([bytes],{type:mime})); });
        next.push({id:crypto.randomUUID(),name:file.name,mime,size:file.size,data});
      }
      validateTaskFiles(next);
      if (alive.current) onChange(next);
    } catch { if (alive.current) setError(tr('До 3 файлов: PDF, JPEG, PNG. Не более 2 MB суммарно.')); }
    finally { if (alive.current) { setBusy(false); onBusyChange?.(false); } }
  }
  function download(f) {
    const bytes = Uint8Array.from(atob(f.data.split(',')[1]), c=>c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes],{type:f.mime}));
    const a = document.createElement('a'); a.href=url; a.download=f.name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  return <section aria-label={tr('Вложения задачи')}>
    <h3>{tr('Документы и фотографии')}</h3>
    <p className="hint">{tr('До 3 файлов: PDF, JPEG, PNG. Не более 2 MB суммарно.')}</p>
    {files.map(f=><div key={f.id} className="row between"><button type="button" onClick={()=>download(f)} title={f.name}>📎 {f.name} · {Math.ceil(f.size/1024)} KB</button>{onChange && <button type="button" aria-label={`${tr('Удалить вложение')}: ${f.name}`} disabled={busy} onClick={()=>onChange(files.filter(x=>x.id!==f.id))}>×</button>}</div>)}
    {onChange && <label className="field"><span>{tr('Прикрепить файл')}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png" multiple disabled={busy || files.length>=3} onChange={pick}/></label>}
    {busy && <p role="status">{tr('Загрузка файлов…')}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
