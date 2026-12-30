import { useMemo, useState } from 'react';
import { usePickupData } from './api.js';
import { dayOffset, euros } from './logic.js';
import { declineReasons, matchesHistory, pickupTotals } from './history.js';
import { Loading, Problem } from './shared.jsx';
import './history.css';

function Receipt({ row, t, money, formatter }) {
  const done = row.status === 'completed';
  const label = done ? t('Предадена','Collected','Выдан') : t('Отказана','Declined','Отклонён');
  const stages = [
    [t('Получена','Received','Получен'),row.createdAtUtc],
    [t('Приета','Accepted','Принят'),row.acceptedAtUtc],
    [t('Готова','Ready','Готов'),row.readyAtUtc],
    [label,row.closedAtUtc],
  ];
  return <details className="ph-ticket" data-state={row.status}>
    <summary>
      <span><b>#{row.number}</b>{row.groupSize>0 && <small>{t('Група','Group','Группа')} · {row.groupSize}</small>}<small>{row.date.split('-').reverse().join('.')} · {row.time}</small></span>
      <span>{row.guestName || t('Анонимизиран архив','Anonymized archive','Обезличенный архив')}<small>{row.phone}</small></span>
      <span className="ph-status">{label}</span>
      <strong>{row.needsPricing ? '—' : money(row.totalMinor)}</strong>
    </summary>
    <div className="ph-body">
      <div>
        {row.items.map((item,i)=><div className="ph-line" key={i}>
          <span>{item.quantity} × {item.name || item.key}</span>
          <b>{item.priceMinor == null ? '—' : money(item.quantity*item.priceMinor)}</b>
        </div>)}
        {row.discountMinor>0 && !row.needsPricing && <div className="ph-line"><span>{t('Отстъпка','Discount','Скидка')}</span>−{money(row.discountMinor)}</div>}
        <div className="ph-line"><b>{t('Общо','Total','Итого')}</b>
          <b>{row.needsPricing ? t('Без крайна цена','No final price','Цена не согласована') : money(row.totalMinor)}</b></div>
        {row.email && <small>{row.email}</small>}
      </div>
      <div>
        {stages.map(([name,time])=><div key={name} className="ph-line"><span>{name}</span>
          <time dateTime={time || undefined}>{time ? formatter.format(new Date(time)) : '—'}</time></div>)}
        {!done && <strong>{t('Причина','Reason','Причина')} · {Object.hasOwn(declineReasons,row.declineReason)
          ? t(...declineReasons[row.declineReason]) : t('Не е посочена','Not specified','Не указана')}</strong>}
      </div>
    </div>
  </details>;
}

export default function History({ adminFetch, now, zone, language, t, stats }) {
  const today = now.slice(0,10);
  const [range,setRange] = useState([dayOffset(today,-6),today]);
  const [from,to] = range;
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('');
  const [limit,setLimit] = useState(25);
  const valid = from.length===10 && to.length===10 && from <= to && Date.parse(to)-Date.parse(from) < 366*86400000;
  const feed = usePickupData(adminFetch,valid ? 'orders/history?from='+from+'&to='+to : null);
  const rows = useMemo(() => [...(feed.data || [])].sort((a,b)=>
    (b.date+b.time+b.number).localeCompare(a.date+a.time+a.number)),[feed.data]);
  const summary = useMemo(()=>pickupTotals(rows),[rows]);
  const results = rows.filter(row=>(!status || row.status===status) && matchesHistory(row,query));
  const money = n=>euros(n,language);
  const formatter = new Intl.DateTimeFormat(language,{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const groups = rows.filter(r=>r.groupSize>0 && r.status==='completed');
  const people = groups.reduce((n,r)=>n+r.groupSize,0);
  const groupTotal = groups.reduce((n,r)=>n+r.totalMinor,0);
  const metrics = [
    [t('Стойност на предадените','Collected value','Сумма выданных'),money(summary.total)],
    [t('Предадени','Collected','Выдано'),summary.count],
    [t('Средна сметка','Average order','Средний чек'),summary.count ? money(Math.round(summary.total/summary.count)) : '—'],
    [t('Отказани','Declined','Отклонено'),summary.declined],
    ...(groups.length ? [
      [t('Групови поръчки','Group orders','Групповые заказы'),groups.length],
      [t('Участници','Participants','Участники'),people],
      [t('Оборот от групи','Group revenue','Оборот групп'),money(groupTotal)],
      [t('Средно на човек','Per participant','На участника'),money(Math.round(groupTotal/people))],
      [t('Средно на група','Per group','На группу'),money(Math.round(groupTotal/groups.length))],
    ] : []),
  ];
  return <section className="ph">
    <header>
      <h2>{stats ? t('Статистика за вкъщи','Pickup statistics','Статистика самовывоза') : t('История на поръчките','Order history','История заказов')}</h2>
      <button type="button" disabled={!valid} onClick={()=>feed.reload(true)}>{t('Обнови','Refresh','Обновить')} ↻</button>
    </header>
    <div className="ph-controls">
      <div className="ph-quick">
        {[[0,t('Днес','Today','Сегодня')],[-1,t('Вчера','Yesterday','Вчера')],[6,t('7 дни','7 days','7 дней')],[29,t('30 дни','30 days','30 дней')]].map(([days,label])=>{
          const dates = days<0 ? [dayOffset(today,-1),dayOffset(today,-1)] : [dayOffset(today,-days),today];
          return <button key={days} aria-pressed={from===dates[0] && to===dates[1]} onClick={()=>{setRange(dates);setLimit(25);}}>{label}</button>;
        })}
      </div>
      {range.map((value,i)=><label key={i}>{i ? t('До','To','По') : t('От','From','С')}
        <input type="date" min="0001-01-01" max="9999-12-31" name={i?'pickupTo':'pickupFrom'} value={value}
          onChange={event=>{setRange(i ? [from,event.target.value] : [event.target.value,to]);setLimit(25);}}/>
      </label>)}
    </div>
    {!valid ? <p role="alert">{t('Изберете до 366 дни.','Choose up to 366 days.','Проверьте даты. Максимум 366 дней.')}</p>
      : feed.error ? <Problem error={feed.error} retry={feed.reload} t={t}/> : !feed.data ? <Loading t={t}/> : <>
      <p>{t('По дата за вземане. След 30 дни контактите и имената на ястията се скриват.',
        'By scheduled pickup date. Contacts and dish names are hidden after 30 days.',
        'По назначенной дате выдачи. Через 30 дней контакты и названия блюд скрываются.')}</p>
      {stats ? <>
        <div className="ph-metrics">{metrics.map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
        <p>{t('След отстъпки. Плащането не се проследява отделно.','After discounts. Payment is not tracked separately.','После скидок. Оплата отдельно не отслеживается.')}</p>
        <div className="ph-stats">
          <section>
            <h3>{t('Популярни ястия','Most ordered dishes','Популярные блюда')}</h3>
            {summary.dishes.map(dish=><div className="ph-dish" key={dish.key}>
              <span>{dish.name}</span><b>{dish.count}</b>
              <i style={{width:100*dish.count/summary.dishes[0].count+'%'}}/>
            </div>)}
            {!summary.count && <p>{t('Няма предадени поръчки','No collected orders','Нет выданных заказов')}</p>}
            {summary.unknown>0 && <p>{t('Порции без име','Unnamed portions','Порций без названия')} · {summary.unknown}</p>}
          </section>
          <section>
            <h3>{t('Средно време за подготовка','Average preparation time','Среднее время приготовления')}</h3>
            <strong>{summary.minutes == null ? '—' : summary.minutes+' '+t('мин','min','мин')}</strong>
            <p>{t('От приемане до готовност','Accepted to ready','От принятия до готовности')} · {summary.timed} / {summary.count}</p>
          </section>
        </div>
      </> : <>
        <div className="ph-find">
          <input type="search" name="pickupHistorySearch" aria-label={t('Търсене','Search','Поиск')}
            placeholder={t('Номер, име, телефон, имейл','Number, name, phone, email','Номер, имя, телефон, почта')}
            value={query} onChange={event=>{setQuery(event.target.value);setLimit(25);}}/>
          <select aria-label={t('Статус','Status','Статус')} value={status} onChange={event=>{setStatus(event.target.value);setLimit(25);}}>
            <option value="">{t('Всички','All','Все')}</option>
            <option value="completed">{t('Предадени','Collected','Выданные')}</option>
            <option value="declined">{t('Отказани','Declined','Отклонённые')}</option>
          </select>
          <b>{results.length} / {rows.length}</b>
        </div>
        {!results.length && <p>{t('Няма съвпадения','No matching orders','Подходящих заказов нет')}</p>}
        {results.slice(0,limit).map(row=><Receipt key={row.number} row={row} money={money} formatter={formatter} t={t}/>)}
        {results.length>limit && <button onClick={()=>setLimit(limit+25)}>{t('Още','Load more','Показать ещё')}</button>}
      </>}
    </>}
  </section>;
}
