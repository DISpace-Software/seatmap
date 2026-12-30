import { useEffectEvent, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Catalog } from "./OrderViews";
import { lunchTimes, totals, changed } from "./model";
import "./group.css";

const storage = "casa.pickup.group.v1";
function storageKey(id){
  return id && id !== "new" ? storage+"."+id : storage;
}
const minutes = s => Number(s.slice(0,2))*60 + Number(s.slice(3));
function session(invite) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(invite)) || sessionStorage.getItem(storage));
    if (saved?.id && (!invite || saved.id === invite || invite === "new")) return saved;
  } catch { /* Continue without restoration. */ }
  return { id: invite && invite !== "new" ? invite : undefined, secret: crypto.randomUUID(), fresh: true };
}

export default function Group({ pickup, t, busy, setBusy }) {
  const { catalog:data, endpoint, language, invite, open, order } = pickup;
  const tr = (bg,en,ru) => language === "en" ? en : language === "ru" ? ru : bg;
  const [auth,setAuth] = useState(() => session(invite));
  const [group,setGroup] = useState(null);
  const [error,setError] = useState("");
  const [clock,setClock] = useState(Date.now);
  const [duration,setDuration] = useState(15);
  const [only,setOnly] = useState(false);
  const [qr,setQr] = useState(false);
  const [copied,setCopied] = useState(false);
  const [mode,setMode] = useState("");
  const [lines,setLines] = useState([]);
  const [note,setNote] = useState("");
  const [phone,setPhone] = useState("");
  const request = useRef(null);
  const scroll = useRef(null);
  const join = !!auth.id;
  const expiredSlot = group && !group.placed && (group.date !== data.date || !data.slots.includes(group.slot));
  const lunch = !!data.lunch?.dishes.length;
  const slots = (only ? lunchTimes(data) : data.slots).filter(s =>
    minutes(s)-minutes(data.now) > duration + (data.leadMinutes ?? 30) + 5);
  const link = location.origin + "/#group/" + auth.id;
  const ready = group?.people.filter(p=>p.items.length) || [];
  const me = group?.people.find(p=>p.mine);
  const left = group ? Math.max(0, Math.ceil((Date.parse(group.deadline) - clock - group.offset)/1000)) : 0;
  const locked = group?.locked || !left;
  const summary = totals(ready.flatMap(p=>p.items),group?.discount || 0);
  const mine = totals(lines,0);
  const over = group?.budget > 0 && mine.subtotalMinor > group.budget;
  const canLunch = lunch && lunchTimes(data).includes(group?.slot);
  const stale = lines.some(line=>changed(line,data));
  const nameLabel = tr("Вашето име","Your name","Ваше имя");
  const errors = {
    NAME_TAKEN:tr("Името е заето. Добавете фамилия.","Name taken. Add a surname.","Имя занято. Добавьте фамилию."),
    GROUP_FULL:tr("До 30 души, 40 ястия и 20 порции от вид.","Limit of 30 people, 40 dishes, 20 of each.","До 30 человек, 40 блюд и 20 порций каждого."),
    GROUP_CLOSED:tr("Изборът приключи","Selection closed","Приём завершён"),
    ORDER_NOT_FOUND:tr("Невалидна или изтекла покана","Invalid or expired invitation","Ссылка недействительна или устарела"),
    INVALID_ORDER:tr("Проверете данните","Check your details","Проверьте данные"),
    BUDGET:tr("Над бюджета","Over budget","Превышен бюджет"),
  };

  function show(next) {
    setMode(next);
    scroll.current?.scrollTo(0,0);
  }
  async function send(action, fields={}) {
    if (request.current && action === "read") return;
    if (action !== "read") {setBusy(true);setError("");}
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      const res = await fetch(endpoint + "/groups" + (["create","checkout"].includes(action)?"/orders":""), {
        method:"POST", credentials:"omit", cache:"no-store", referrerPolicy:"no-referrer", redirect:"error",
        headers:{"Content-Type":"application/json"}, signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(12000)]),
        body:JSON.stringify({action,id:auth.id,secret:auth.secret,version:group?.version || 0,...fields})
      });
      const result = await res.json();
      if(ctrl.signal.aborted) return;
      if(!res.ok) {setError(errors[result.code] || t.changed);return;}
      if(action === "create" || action === "join"){
        const next = {id:result.id,secret:auth.secret};
        setAuth(next);
        try { sessionStorage.setItem(storage,JSON.stringify(next));sessionStorage.setItem(storageKey(next.id),JSON.stringify(next)); } catch { /* Session only. */ }
      }
      if(action==="read" && error===t.failure) setError("");
      setGroup({...result,offset:Date.parse(result.now)-Date.now()});
      setClock(Date.now());
      if(action !== "read") show("");
      if(result.token && !order){
        try { sessionStorage.removeItem(storage); } catch { /* No storage. */ }
        pickup.remember({id:null,token:result.token});
        open("status");
      }
    } catch {if(!ctrl.signal.aborted) setError(t.failure);}
    finally {
      if(request.current === ctrl) {
        request.current=null;
        if(action !== "read") setBusy(false);
      }
    }
  }
  const pollGroup = useEffectEvent(()=>send("read"));
  useEffect(()=>{
    if(auth.fresh || group?.placed) return;
    const tick = ()=>{if(!document.hidden) pollGroup();};
    const first = setTimeout(tick,0);
    const poll = setInterval(tick,5000);
    const timer = setInterval(()=>setClock(Date.now()),1000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{
      clearTimeout(first);clearInterval(poll);clearInterval(timer);
      document.removeEventListener("visibilitychange",tick);
      request.current?.abort();request.current=null;
    };
  },[auth,group?.placed]);
  function reset(){
    try {sessionStorage.removeItem(storageKey(auth.id));sessionStorage.removeItem(storage);} catch { /* No storage. */ }
    if(location.hash.startsWith("#group/")) history.replaceState(history.state,"",location.pathname+location.search);
    setGroup(null);setAuth(session(""));setError("");setPhone("");show("");
  }
  function start(e){
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    send(join ? "join":"create",{...f,budget:Math.round(Number(f.budget||0)*100),minutes:duration,lunchOnly:only});
  }
  function edit(){
    setLines(me.items.map(i=>({...i,date:group.date,revision:me.revision})));
    setNote(me.note);
    show(group.lunchOnly?"lunch":"menu");
  }
  function change(line,quantity){
    setLines(old=>old.flatMap(i=>i.key!==line.key?[i]:quantity?[{...i,quantity}]:[]));
  }
  function save(){
    send("save",{items:lines.map(({key,quantity,priceMinor})=>({key,quantity,priceMinor})),note,
      revision:mine.hasLunch?data.lunch?.revision:null});
  }
  async function copy(){
    try {await navigator.clipboard.writeText(link);setCopied(true);}
    catch {scroll.current?.querySelector('[aria-label="URL"]')?.select();}
  }
  async function share(){
    try {
      if(navigator.share) await navigator.share({title:group.title,url:link});
      else {await navigator.clipboard.writeText(link);setCopied(true);}
    } catch(e){if(e.name!=="AbortError") setQr(true);}
  }
  return <>
    <div ref={scroll} className="pk-scroll pg-body">
      {!group && auth.fresh && <form className="pg-card" onSubmit={start}>
        <h3>{join?tr("Присъедини се","Join group","Присоединиться"):t.together}</h3>
        {join && <p>{tr("Организаторът вижда името, избора и бележката ви.","The organizer sees your name, dishes and note.","Организатор увидит ваше имя, блюда и комментарий.")}</p>}
        <label>{nameLabel}<input name="name" required minLength={2} maxLength={48} autoComplete="given-name"/></label>
        {!join && <>
          <label>{tr("Име на групата","Group name","Название группы")}<input name="title" required minLength={2} maxLength={48}
            defaultValue={tr("Обяд в офиса","Office lunch","Обед в офисе")}/></label>
          {lunch && <label>{t.menu}<select value={only?"lunch":"all"} onChange={e=>setOnly(e.target.value==="lunch")}>
            <option value="all">{t.all}</option><option value="lunch">{t.lunch}</option></select></label>}
          <div className="pg-pair">
            <label>{tr("Време за избор","Time to choose","Время на выбор")}<select value={duration} onChange={e=>setDuration(+e.target.value)}>
              {[5,10,15,20,30,45,60,90,120].map(v=><option key={v} value={v}>{v} {tr("мин","min","мин")}</option>)}</select></label>
            <label>{tr("Вземане днес","Pickup today","Забрать сегодня")}<select required name="slot">
              {slots.map(v=><option key={v}>{v}</option>)}</select></label>
          </div>
          <label>{tr("Бюджет на човек преди отстъпка (€)","Per person before discount (€)","Лимит на человека до скидки (€)")}
            <input name="budget" type="number" min=".01" max="10000" step=".01" inputMode="decimal" placeholder={tr("Без лимит","No limit","Без лимита")}/></label>
          {!slots.length && <p>{t.noSlots}</p>}
        </>}
        <button className="pk-primary" disabled={busy||(!join&&!slots.length)}>{join?tr("Влез","Join","Войти"):tr("Създай група","Create group","Создать группу")}</button>
      </form>}
      {!group && !auth.fresh && <p>{error?<button onClick={()=>send("read")}>{t.retry}</button>:t.loading}</p>}
      {group && <>
        <div className="pg-head">
          <div><h3>{group.title}</h3><span>{t.day(group.date)} · {group.slot} {group.budget>0 && " · ≤ "+t.money(group.budget)}</span></div>
          <b>{!locked && <small>{tr("Остават","Time left","Осталось")} </small>}{group.placed?t.status:locked?errors.GROUP_CLOSED:Math.floor(left/60)+":"+String(left%60).padStart(2,"0")}</b>
        </div>
        {expiredSlot && <p className="pk-warning">{tr("Часът е изтекъл. Създайте нова група.","Pickup time unavailable. Create a new group.","Время выдачи недоступно. Создайте новую группу.")}</p>}
        {mode && !locked ? <>
          <div className="pg-actions">
            <button onClick={()=>show("")}>← {t.group}</button>
            {!group.lunchOnly && <button aria-pressed={mode==="menu"} onClick={()=>show("menu")}>{t.menu}</button>}
            {canLunch && <button aria-pressed={mode==="lunch"} onClick={()=>show("lunch")}>{t.lunch}</button>}
          </div>
          <label>{t.note}<input maxLength={120} value={note} onChange={e=>setNote(e.target.value)}/></label>
          {lines.map(i=><div key={i.key} className="pg-line"><span>{i.quantity} × {i.name}</span><button onClick={()=>change(i,0)}>{t.remove}</button></div>)}
          {mode==="lunch" && !canLunch?<p>{t.changed}</p>:<Catalog key={mode} {...{t,data,lines,change}} lunch={mode==="lunch"} add={i=>setLines(old=>[...old,i])}/>}
        </> : <>
          {group.host && !locked && <>
            <div className="pg-actions">
              <button onClick={share}>{copied?"✓":tr("Покани","Invite","Пригласить")} ↗</button>
              <button onClick={()=>setQr(!qr)}>QR · {tr("Линк","Link","Ссылка")}</button>
              <button disabled={busy} onClick={()=>{if(confirm(tr("Спиране на избора?","End selection now?","Завершить выбор блюд?")))send("lock");}}>{tr("Спри избора","End selection","Закрыть сбор")}</button>
            </div>
            {qr && <div className="pg-card"><QRCodeSVG value={link} marginSize={4} size={180}/>
              <input aria-label="URL" readOnly value={link} onFocus={e=>e.target.select()}/>
              <button onClick={copy}>{copied?"✓":tr("Копирай линка","Copy link","Скопировать ссылку")}</button></div>}
          </>}
          {group.host && <p>{tr("Готови","Ready","Готовы")} · {ready.length} / {group.people.length}</p>}
          {group.people.map(p=><article key={p.name} className="pg-card">
            <div className="pg-line"><strong>{p.name}</strong><b>{p.items.length?"✓ "+t.money(totals(p.items,0).subtotalMinor):locked?"—":tr("Избира…","Choosing…","Выбирает…")}</b></div>
            {p.items.map(i=><span key={i.key}>{i.quantity} × {i.name}</span>)}
            {p.note && <small>{p.note}</small>}
            {p.mine && !locked && <button className="pk-primary" disabled={busy||expiredSlot} onClick={edit}>{tr("Избери ястия","Choose dishes","Выбрать блюда")}</button>}
          </article>)}
          {group.placed ? <p>{tr("Поръчката е изпратена","Order sent","Заказ отправлен")} ✓</p> :
            group.host && ready.length>0 && <form className="pg-card" onSubmit={e=>{e.preventDefault();
              if(confirm(tr("Изпращане само на готовите порции?","Send ready portions only?","Отправить только готовые порции?")))send("checkout",{phone,total:summary.totalMinor});}}>
              <label>{t.phone}<input type="tel" required minLength={7} maxLength={32} value={phone} onChange={e=>setPhone(e.target.value)}/></label>
              {group.discount>0 && <p>{t.discount} · −{group.discount}%</p>}
              <p>{tr("Едно плащане за цялата група.","One payment for the entire group.","Одна оплата за всю группу.")}</p>
              <strong>{t.total} · {t.money(summary.totalMinor)}</strong>
              {order?<button type="button" onClick={()=>open("status")}>{t.status}</button>:<button className="pk-primary" disabled={busy||expiredSlot}>{t.send}</button>}
            </form>}
        </>}
      </>}
      {(group || error) && !mode && <button className="pk-link" disabled={busy} onClick={()=>{if(group?.placed||confirm(tr("Напускане на групата? Достъпът ще бъде загубен.","Forget access on this device?","Забыть доступ к группе на этом устройстве?")))reset();}}>{tr("Нова група","New group","Новая группа")}</button>}
    </div>
    {error && <p className="pk-warning" role="alert">{error}</p>}
    {mode && !locked && <div className="pk-footer"><button className="pk-primary" disabled={busy || expiredSlot || over || stale || (!lines.length&&!me.items.length)} onClick={save}>
      {over?errors.BUDGET:stale?t.changed:!lines.length?t.clear:tr("Готово","Done","Готово")} · {t.money(mine.subtotalMinor)}</button></div>}
  </>;
}
