import { ChatComposer } from "./ChatComposer.jsx";
import React, { useState, useRef, useEffect } from 'react';
import { channelsFor } from '../domain/chat.js';
import { tr, locale } from '../i18n/messages.js';
import { demoText } from '../i18n/demoText.js';
import { Icon, Avatar } from './ui.jsx';

export function Chat({ state, actor, dispatch, open, navigate, visible: isVisible = true }) {
  const feed = useRef(null);
  const followLatest = useRef(true);
  const channels = channelsFor(state, actor);
  const [selected, setSelected] = useState(channels[0]?.id);
  const [thread, setThread] = useState(null);
  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState('');
  const [search, setSearch] = useState('');
  const [pinned, setPinned] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState('');
  const [drafts, setDrafts] = useState({});
  const channel = channels.find(c => c.id === selected) || channels[0];
  const messages = (state.chatMessages || []).filter(m => m.channel === channel?.id);
  const links = [
    ...state.tasks.filter(t => channel?.members.every(n => n === t.owner || state.people.some(p => p.name === n && p.role === 'Управляющий'))).map(t => ({type:'task', id:t.id, title:demoText(t,'title')})),
    ...(state.schedule || []).map(s => ({type:'shift', id:s.id, title:`${state.people.find(p => p.id === s.person)?.name || ''} · ${s.date} · ${s.start}–${s.end}`})),
    ...state.documents.map(d => ({type:'document', id:d.id, title:demoText(d,'title')})),
  ];
  useEffect(() => {
    if (isVisible && followLatest.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [state.chatMessages?.length, selected, thread, isVisible]);
  function changeChannel(id) {
    followLatest.current = true;
    setDrafts(d => ({...d, [channel.id]:{text,attachment}}));
    setSelected(id); setText(drafts[id]?.text || ''); setAttachment(drafts[id]?.attachment || '');
    setThread(null); setSearch(''); setPinned(false); setEditing(null);
  }
  function linked(link) {
    const item = links.find(x => x.type === link.type && x.id === link.id);
    if (!item) return <span>{tr('Объект недоступен')}</span>;
    return <button type="button" className="chat-link" onClick={() => link.type === 'shift' ? navigate('schedule') : open(link.type === 'task' ? 'task' : 'document', link.id)}><Icon name={link.type === 'task' ? 'board' : link.type === 'shift' ? 'calendar' : 'doc'} size={18}/><span>{item.title}</span><Icon name="chevron" size={14}/></button>;
  }
  function renderMessage(m) {
    const replies = messages.filter(x => x.parent === m.id).length;
    return <article className={`chat-message ${m.author === actor.name ? "chat-message-own" : ""} ${m.deleted ? "chat-message-deleted" : ""}`} key={m.id}>
      <Avatar name={m.author}/><div className="chat-message-body"><header><strong>{m.author}</strong><time dateTime={m.at}>{new Date(m.at).toLocaleString(locale(), {day:'2-digit', month:'2-digit', hour:'2-digit',minute:'2-digit'})}</time>{m.edited && <small>{tr('Изменено')}</small>}{m.pinned && <span>📌</span>}</header>
      {m.deleted ? <p className="muted">{tr('Сообщение удалено')}</p> : editing === m.id ? <form onSubmit={e => {e.preventDefault(); if(dispatch('chat.edit',{channel:channel.id,id:m.id,text:editText})) setEditing(null);}}><textarea aria-label={tr('Изменить сообщение')} value={editText} maxLength={4000} onChange={e=>setEditText(e.target.value)}/><button type="submit">{tr('Сохранить')}</button><button type="button" onClick={()=>setEditing(null)}>{tr('Отмена')}</button></form> : <p>{m.text}</p>}
      {m.link && linked(m.link)}
      {m.voice && <audio className="chat-voice" controls preload="metadata" src={m.voice.data} aria-label={tr("Голосовое сообщение")}/>}
      <footer>{!m.deleted && <button aria-pressed={m.reactions.includes(actor.name)} onClick={()=>dispatch('chat.react',{channel:channel.id,id:m.id})}>👍 {m.reactions.length || ''}</button>}{!m.parent && <button onClick={()=>{setThread(m.id);setPinned(false);setSearch('');}}>{tr('Ответы')} {replies || ''}</button>}{!m.deleted && (actor.role === 'manager' || m.author === actor.name) && <details className="chat-message-menu"><summary aria-label={tr('Действия с сообщением')}>•••</summary><div>{!m.deleted && actor.role === 'manager' && <button onClick={()=>dispatch('chat.pin',{channel:channel.id,id:m.id})}>{tr(m.pinned ? 'Открепить' : 'Закрепить')}</button>}{!m.deleted && m.author === actor.name && <button onClick={()=>{setEditing(m.id);setEditText(m.text);}}>{tr('Изменить')}</button>}{!m.deleted && (m.author === actor.name || actor.role === 'manager') && <button className="chat-delete" onClick={()=>{if(window.confirm(tr('Удалить сообщение? Это действие нельзя отменить.'))) {if(dispatch('chat.delete',{channel:channel.id,id:m.id})) setEditing(null);}}}>{tr('Удалить сообщение')}</button>}</div></details>}</footer>
      </div></article>;
  }
  if (!channel) return <p>{tr('Нет доступных групп')}</p>;
  const visible = messages.filter(m => thread ? m.id === thread || m.parent === thread : !m.parent).filter(m => (!pinned || m.pinned) && (!search || `${m.text} ${m.author}`.toLowerCase().includes(search.toLowerCase())));
  return <section className="chat-shell">
    <aside className="chat-channels"><div className="row between"><h2>{tr('Группы')}</h2>{actor.role === 'manager' && <button className="icon-button" aria-label={tr('Создать группу')} onClick={()=>setCreating(!creating)}>+</button>}</div>
      {creating && <form className="chat-group-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(dispatch('chat.channel',{name:f.get('name'),members:f.getAll('member')}))setCreating(false);}}><input name="name" aria-label={tr('Название группы')} placeholder={tr('Название группы')} maxLength={60} required/>{state.people.filter(p=>p.name!==actor.name).map(p=><label key={p.id}><input type="checkbox" name="member" value={p.name}/>{p.name} · {tr(p.department)}</label>)}<button type="submit">{tr('Создать группу')}</button></form>}
      <nav aria-label={tr('Группы')}>{channels.map(c=><button key={c.id} aria-current={c.id===channel.id ? 'page' : undefined} onClick={()=>changeChannel(c.id)}><span className="chat-channel-symbol"><Icon name={c.name === 'Кухня' ? 'kitchen' : c.name === 'Бар' ? 'bar' : c.name === 'Общий' ? 'message' : 'team'} size={18}/></span><span className="chat-channel-copy"><strong>{c.system ? tr(c.name) : c.name}</strong><span>{(()=>{const last=(state.chatMessages || []).filter(m=>m.channel===c.id && !m.parent).at(-1);return last ? (last.deleted ? tr('Сообщение удалено') : last.text || tr(last.voice ? 'Голосовое сообщение' : 'Прикрепить')) : tr('Начните обсуждение');})()}</span></span><small>{c.members.length}</small></button>)}</nav>
    </aside>
    <div className="chat-conversation"><header className="chat-header"><div><h2># {channel.system ? tr(channel.name) : channel.name}</h2><details><summary>{tr('Участники')} · {channel.members.length}</summary><p>{channel.members.join(', ')}</p></details></div><button aria-pressed={pinned} onClick={()=>{setPinned(!pinned);setThread(null);}}>📌 {tr('Закреплённые')}</button></header>
      <input className="chat-search" type="search" aria-label={tr('Поиск сообщений')} placeholder={tr('Поиск сообщений')} value={search} onChange={e=>setSearch(e.target.value)}/>
      {thread && <div className="chat-thread"><strong>{tr('Обсуждение')}</strong><button onClick={()=>setThread(null)}>{tr('Вернуться в группу')}</button></div>}
      <div ref={feed} className="chat-messages" onScroll={e=>{const el=e.currentTarget;followLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<70;}} aria-label={tr('Сообщения')}>{visible.length ? visible.map((m,i)=><React.Fragment key={m.id}>{(i===0 || new Date(visible[i-1].at).toLocaleDateString(locale()) !== new Date(m.at).toLocaleDateString(locale())) && <div className="chat-day-divider"><span>{new Date(m.at).toLocaleDateString(locale(),{day:'numeric',month:'long'})}</span></div>}{renderMessage(m)}</React.Fragment>) : <div className="chat-empty"><Icon name="message" size={32}/><h3>{tr(search || pinned ? 'Сообщений не найдено' : 'Начните обсуждение')}</h3><p>{tr('Прикрепите задачу, смену или документ — контекст останется рядом с сообщением.')}</p></div>}</div>
      {isVisible && <ChatComposer key={`${channel.id}:${thread || 'main'}`} {...{text,setText,attachment,setAttachment,links,thread}} send={voice=>{
        const link=links.find(x=>`${x.type}:${x.id}`===attachment);
        followLatest.current=true;
        const sent=dispatch('chat.send',{channel:channel.id,text,parent:thread,voice,link:link ? {type:link.type,id:link.id} : null});
        if(sent){setText('');setAttachment('');} return sent;
      }}/>}

    </div>
  </section>;
}
