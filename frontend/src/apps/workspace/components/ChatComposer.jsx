import React, { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n/messages.js';
import { Icon } from './ui.jsx';

// Owns browser media resources. A generation token invalidates pending permission
// requests and FileReader callbacks when the user cancels or changes conversation.
export function ChatComposer({ text, setText, attachment, setAttachment, links, send, thread }) {
  const [picker, setPicker] = useState(false);
  const [linkType,setLinkType] = useState('task');
  const [linkQuery,setLinkQuery] = useState('');
  const [phase, setPhase] = useState('idle');
  const [seconds, setSeconds] = useState(0);
  const [voice, setVoice] = useState(null);
  const [error, setError] = useState('');
  const recorder = useRef(null), stream = useRef(null), generation = useRef(0);
  function release() { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; }
  function cancel() {
    generation.current++;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    release(); setPhase('idle'); setVoice(null); setSeconds(0);
  }
  useEffect(() => () => {
    generation.current++;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stream.current?.getTracks().forEach(t => t.stop());
  }, []);
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    const limit = setTimeout(() => recorder.current?.state === 'recording' && recorder.current.stop(), 60000);
    return () => { clearInterval(timer); clearTimeout(limit); };
  }, [phase]);
  async function record() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('Микрофон недоступен. Используйте HTTPS и современный браузер.'); return; }
    const token = ++generation.current;
    setPhase('requesting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== generation.current) { media.getTracks().forEach(t => t.stop()); return; }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(media, { ...(mimeType ? {mimeType} : {}), audioBitsPerSecond:24000 });
      recorder.current = rec;
      const chunks = []; const started = Date.now();
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onerror = () => { if(token === generation.current) { cancel(); setError('Не удалось записать голос. Попробуйте ещё раз.'); } };
      rec.onstop = () => {
        if (token !== generation.current) return; release();
        setPhase('processing');
        const blob = new Blob(chunks, { type:rec.mimeType });
        if (!blob.size || blob.size > 750000) { setPhase('idle'); setError('Запись слишком большая или пустая. Запишите короче.'); return; }
        const reader = new FileReader();
        reader.onload = () => { if(token === generation.current) { setVoice({data:reader.result,seconds:Math.min(60,Math.max(1,Math.round((Date.now()-started)/1000)))}); setPhase('preview'); } };
        reader.onerror = () => { if(token === generation.current) { setPhase('idle');setError('Не удалось записать голос. Попробуйте ещё раз.'); } };
        reader.readAsDataURL(blob);
      };
      setSeconds(0);setPhase('recording');rec.start();
    } catch { if(token === generation.current) { release();setPhase('idle');setError('Разрешите доступ к микрофону и попробуйте снова.'); } }
  }
  const busy = ['requesting','recording','processing'].includes(phase);
  const canSend = !busy && Boolean(text.trim() || attachment || voice);
  function submit(e) { e.preventDefault(); if(canSend && send(voice)) { setVoice(null);setPhase('idle');setPicker(false);setError(''); } }
  return <form className="chat-composer" onSubmit={submit}>
    {error && <p role="alert" className="chat-record-error">{tr(error)}</p>}
    {busy && <div className="chat-recording" role="status"><span className="record-dot"/>{tr(phase === 'requesting' ? 'Ожидание микрофона…' : phase === 'processing' ? 'Подготовка записи…' : 'Запись')} {phase === 'recording' && `0:${String(seconds).padStart(2,'0')} / 1:00`}{phase === 'recording' && <button type="button" onClick={()=>recorder.current.stop()}>{tr('Остановить')}</button>}<button type="button" onClick={cancel}>{tr('Отмена')}</button></div>}
    {voice && <div className="chat-voice-preview"><audio controls src={voice.data} aria-label={tr('Прослушать запись')}/><button type="button" className="icon-button" aria-label={tr('Удалить запись')} onClick={cancel}><Icon name="close"/></button></div>}
    {attachment && <div className="chat-selected-link"><Icon name="doc" size={16}/><span>{links.find(x=>`${x.type}:${x.id}`===attachment)?.title}</span><button type="button" aria-label={tr('Убрать вложение')} onClick={()=>setAttachment('')}>×</button></div>}
    <textarea aria-label={tr('Сообщение')} placeholder={tr(thread ? 'Ответить в обсуждении…' : 'Написать команде…')} value={text} onChange={e=>setText(e.target.value)} maxLength={4000} rows={2} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(canSend)e.currentTarget.form.requestSubmit();}}}/>
    {picker && <div className="chat-attachment-picker" id="chat-attachment-picker">
      <div className="chat-attachment-tabs">{['task','shift','document'].map(type=><button type="button" key={type} aria-pressed={linkType===type} onClick={()=>setLinkType(type)}><Icon name={{task:'board',shift:'calendar',document:'doc'}[type]} size={16}/>{tr({task:'Задачи',shift:'График',document:'Документы'}[type])}</button>)}</div>
      <input type="search" aria-label={tr('Поиск вложений')} placeholder={tr('Поиск вложений')} value={linkQuery} onChange={e=>setLinkQuery(e.target.value)}/>
      <div className="chat-attachment-results">{links.filter(x=>x.type===linkType && x.title.toLowerCase().includes(linkQuery.toLowerCase())).map(x=><button key={x.id} type="button" onClick={()=>{setAttachment(`${x.type}:${x.id}`);setPicker(false);}}><Icon name={{task:'board',shift:'calendar',document:'doc'}[x.type]} size={16}/><span>{x.title}</span><Icon name="plus" size={14}/></button>)}{!links.some(x=>x.type===linkType && x.title.toLowerCase().includes(linkQuery.toLowerCase())) && <p>{tr('Нет доступных объектов')}</p>}</div>
    </div>}
    <div className="chat-compose-actions"><div className="row"><button type="button" className="icon-button" aria-label={tr('Прикрепить')} aria-expanded={picker} aria-controls="chat-attachment-picker" onClick={()=>setPicker(!picker)}><ChatGlyph type="clip"/></button><button type="button" className="icon-button" aria-label={tr('Записать голосовое')} disabled={busy || Boolean(voice)} onClick={record}><ChatGlyph type="mic"/></button></div><button className="button primary" disabled={!canSend} type="submit"><ChatGlyph type="send"/>{tr('Отправить')}</button></div>
    <small>{tr('Enter — отправить · Shift+Enter — новая строка')}</small><small className="chat-local-note">{tr('Локальный прототип: сообщения сохраняются только в этом браузере.')}</small>
  </form>;
}
function ChatGlyph({type}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{type==='clip' ? <path d="m21 11-9 9a6 6 0 0 1-8-8L14 2a4 4 0 0 1 6 6L10 18a2 2 0 0 1-3-3l9-9"/> : type==='mic' ? <><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></> : <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>}</svg>;
}
