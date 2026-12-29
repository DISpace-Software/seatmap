import { useMemo, useState } from 'react';
import { adminLocalText } from '../../../i18n/adminText.js';
import { periodBounds, previousBounds, reportData, serviceDate } from '../../../domain/reports/operations.js';
import './reports.css';

function Ranking({ title, rows, money, t, costs, staff = false }) {
  const [expanded, setExpanded] = useState(false);
  const max = rows[0]?.[staff ? 'cents' : 'count'] || 1;
  return <section className="rp-surface">
    <h3>{title}<small>{rows.length}</small></h3>
    {!rows.length && <p>{t('Няма платени сметки.', 'No paid bills.', 'Нет оплаченных счетов.')}</p>}
    <ol className="rp-ranking">
      {rows.map((row, i) => <li data-folded={!expanded && i >= 5} key={row.key ?? 'none'}>
        <span className="rp-number">{String(i+1).padStart(2,'0')}</span>
        <div><strong>{row.name || t('Без сервитьор','Unassigned','Без официанта')}</strong>
          <div className="rp-track"><i style={{width: (staff ? row.cents : row.count) / max * 100 + '%'}}/></div>
          <small>{row.count} {staff ? t('сметки','bills','счетов') : t('бр.','units','шт.')}
            {staff && ' · ' + row.tables.size + ' ' + t('маси','tables','столов')}</small>
          {costs?.has(row.key) && <small>{t('Марж','Margin','Маржа')} · {money(row.cents-Math.round(costs.get(row.key)*row.count*100))}</small>}
        </div><b>{money(row.cents)}</b>
      </li>)}
    </ol>
    {rows.length > 5 && <button className="rp-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? t('Скрий','Collapse','Свернуть') : t('Покажи всички','Show all','Показать все')}
    </button>}
  </section>;
}

export default function Reports({ reservations, cancelled, orders, pro, language, today, period, changePeriod,
  loading, stale, refresh, loadCosts, openBill, range, setRange }) {
  const [costs,setCosts] = useState(null);
  const [costState,setCostState] = useState('idle');
  async function showCosts() {
    setCostState('loading');
    try {
      const recipes = await loadCosts();
      setCosts(new Map(recipes.filter(r => (r.status ?? r.Status) === 'Ready' && Number(r.cost ?? r.Cost)>0)
        .map(r => [r.id ?? r.Id, Number(r.cost ?? r.Cost)])));
      setCostState('ready');
    } catch { setCostState('error'); }
  }
  const t = (...labels) => adminLocalText(language, ...labels);
  const [from,to] = range ?? [today.slice(0,7) + '-01',today];
  const [byGuests,setByGuests] = useState(true);
  const [day,setDay] = useState(null);
  const rows = useMemo(() => reservations.concat(cancelled), [reservations,cancelled]);
  const months = useMemo(() => {
    const keys = new Set();
    for (let month=1;month<=Number(today.slice(5,7));month++) keys.add(today.slice(0,5)+String(month).padStart(2,'0'));
    const dates = new Map(rows.map(r => [r.id, r.reservedDate]));
    for (const date of [...dates.values(), ...orders.map(o => serviceDate(o,dates))]) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) keys.add(date.slice(0,7));
    }
    if (/^\d{4}-\d{2}$/.test(period)) keys.add(period);
    return [...keys].sort().reverse();
  }, [rows,orders,today,period]);
  const data = useMemo(() => reportData(rows, pro ? orders : [], periodBounds(period,today,from,to)),
    [rows,orders,pro,period,today,from,to]);
  const comparison = useMemo(() => {
    const bounds = previousBounds(periodBounds(period,today,from,to));
    return bounds && {bounds, prior:reportData(rows,pro ? orders : [],bounds)};
  },[period,today,from,to,rows,orders,pro]);
  const currency = new Intl.NumberFormat(language, { style:'currency', currency:'EUR' });
  const money = cents => currency.format(cents / 100);
  const weekdays = Array.from({length:7}, (_,i) => new Intl.DateTimeFormat(language,{weekday:'short',timeZone:'UTC'}).format(Date.UTC(2026,0,5+i)));
  const peak = Math.max(...data.weekdays);
  const chosen = day ?? data.weekdays.indexOf(peak);
  const labels = {
    guest:t('Онлайн','Online','Онлайн'), staff:t('Екип','Staff','Сотрудники'),
    walkIn:t('Без резервация','Walk-in','Без брони'), waitlist:t('Лист на чакащи','Waitlist','Лист ожидания'),
    unknown:t('Други','Other','Другие')
  };
  const presets = [
    ['today',t('Днес','Today','Сегодня')],['week',t('7 дни','7 days','7 дней')],['month',t('30 дни','30 days','30 дней')],
    ['all',t('Всички периоди','All time','За всё время')],['range',t('По дати','Custom dates','Свои даты')]
  ];
  const entries = [
    ['guests', t('Посетители','Guests served','Гостей'),data.guests,t('Резервации','Reservations','Брони')+' · '+data.parties],
    ['rate',t('Посещаемост','Attendance','Явка'),data.attendance == null ? '—' : data.attendance.toLocaleString(language)+'%',
      t('Неявявания','No-shows','Неявок')+' · '+data.noShows],
    ...(pro ? [
      ['paid',t('Платени сметки','Paid bills','Оплачено'),money(data.paid),t('Сметки','Bills','Счетов')+' · '+data.paidCount],
      ['average',t('Средна сметка','Average bill','Средний чек'),data.paidCount ? money(data.paid/data.paidCount) : '—',t('Само платени','Paid bills only','Только оплаченные')]
    ] : [])
  ];
  function trend(key) {
    if (!comparison) return null;
    const metric = row => {
      if (key==='rate') return row.attendance;
      if (key==='average') return row.paidCount ? row.paid/row.paidCount : null;
      return row[key];
    };
    const prior = metric(comparison.prior);
    const current = metric(data);
    if (prior==null || current==null) return null;
    const points = key==='rate';
    if (!points && prior===0) return null;
    const difference = points ? current-prior : (current-prior)/prior;
    const label = new Intl.NumberFormat(language,{style:points?'decimal':'percent',signDisplay:'exceptZero',maximumFractionDigits:1}).format(difference);
    return <span className="rp-trend"><b data-direction={Math.sign(difference)}>{label}{points && t(' п.п.',' pp',' п.п.')}</b>
      {t('спрямо предходния период','vs previous period','к прошлому периоду')}</span>;
  }
  const badRange = period === 'range' && (!from || !to || from > to);
  return <section className="rp luxury-panel" aria-busy={loading}>
    <header className="rp-head">
      <h2><svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M3 32h30M6 28v-8h5v8m5 0V15h5v13m5 0V9h5v19M4 13l9-7 6 3L30 2m-6 0h6v5"/></svg>
        {t('Отчет на ресторанта','Restaurant report','Отчёт ресторана')}</h2>
      <button onClick={() => window.print()} disabled={badRange || stale || loading}>{t('Печат','Print','Печать')}</button>
    </header>
    <p className="rp-print">{periodBounds(period,today,from,to).filter(Boolean).join(' – ') || t('Всички дати','All dates','Все даты')}</p>
    <div className="rp-controls">
      <div>{presets.slice(0,3).map(([id,label]) => <button key={id} aria-pressed={period===id} onClick={() => {setDay(null); changePeriod(id);}}>{label}</button>)}</div>
      <select aria-label={t('Период','Period','Период')} name="reportsPeriod" value={presets.slice(0,3).some(([id])=>id===period) ? "" : period} onChange={e => {setDay(null); changePeriod(e.target.value);}}>
        <option value="" disabled>{t('Месец или период','Month or range','Месяц или даты')}</option>
        {presets.slice(3).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        {months.map(key => <option key={key} value={key}>{new Intl.DateTimeFormat(language,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T12:00Z'))}</option>)}
      </select>
      {period === 'range' && <><label>{t('От','From','С')}<input type="date" name="reportFrom" value={from} onChange={e=>setRange([e.target.value,to])}/></label>
        <label>{t('До','To','По')}<input type="date" name="reportTo" value={to} onChange={e=>setRange([from,e.target.value])}/></label></>}
    </div>
    {badRange ? <p role="alert">{t('Проверете датите.','Check the date range.','Проверьте даты периода.')}</p> :
      stale ? <p role="alert">{t('Непълни данни.','Incomplete data.','Данные неполные.')} <button onClick={refresh}>{t('Обнови','Retry','Обновить')}</button></p> :
      loading ? <p role="status">{t('Зареждане…','Loading…','Загрузка…')}</p> : <>
      <h3 className="rp-part">{t('Всички резервации','All bookings','Все брони')}</h3>
      <section className="rp-surface rp-bookings">
        <div className="rp-outcomes">
          <span>{t('Всички','All','Все')} <b>{data.totals.total}</b></span>
          <span>{t('Отменени','Cancelled','Отмены')} <b>{data.totals.cancelled}</b></span>
          <span>{t('Неявявания','No-shows','Неявки')} <b>{data.totals.noShows}</b></span>
        </div>
        <table>
          <thead><tr>
            <th>{t('Източник','Source','Источник')}</th>
            <th>{t('Всички','All','Все')}</th>
            <th>{t('Нетно','Net','Итого')}</th>
            <th>{t('Гости','Guests','Гости')}</th>
            <th>{t('Отменени','Cancelled','Отмены')}</th>
          </tr></thead>
          <tbody>{[...Object.entries(data.channels),['total',data.totals]].map(([key,row])=>
            key==='unknown' && !row.total ? null : <tr key={key} data-bookings={key}>
              <th scope="row">{labels[key] || t('Общо','Total','Всего')}</th>
              <td>{row.total}</td><td>{row.bookings}</td><td>{row.guests}</td><td>{row.cancelled}</td>
            </tr>)}</tbody>
        </table>
        <p>{t('По дата на посещение. Нетно и гости са без отменени и неявявания. Онлайн включва сайта и приложението.',
          'By scheduled date. Net bookings and guests exclude cancellations and no-shows. Online includes web and app.',
          'По дате визита. «Итого» и гости — без отмен и неявок. Онлайн включает сайт и приложение.')}</p>
      </section>
      <h3 className="rp-part">{t('Реални посещения','Recorded visits','Фактические посещения')}</h3>
      <div className="rp-summary">{entries.map(([key,label,value,caption]) => <div data-report={key} key={key}>
        <span>{label}</span><strong>{value}</strong><small>{caption}</small>{trend(key)}</div>)}</div>
      <div className="rp-outcomes">
        <span>{t('Посетени резервации','Attended bookings','Пришли по брони')} <b>{data.visits}</b></span>
        <span>{t('Гости с резервация','Booked guests served','Гости по брони')} <b>{data.guests-data.sources.walkIn.guests}</b></span>
        <span>{t('Гости без резервация','Walk-in guests','Гости без брони')} <b>{data.sources.walkIn.guests}</b></span>
        <span>{t('Резервации без отметка','Unmarked bookings','Брони без отметки')} <b>{data.totals.bookings-data.visits}</b></span>
      </div>
      <p>{t('Явката включва само посетени резервации и неявявания. Бъдещите резервации не са посещения.',
        'Attendance uses attended bookings and no-shows only. Future bookings do not count as visits.',
        'Явка рассчитана по визитам с бронью и неявкам. Будущие брони не считаются визитами.')}</p>
      <h3 className="rp-part">{t('Анализ по периоди и източници','Period and source analysis','Аналитика по периодам и источникам')}</h3>
      <section className="rp-surface rp-bookings">
        <h3>{t('Резервации без отменени и неявявания','Bookings excluding cancellations and no-shows','Брони без отмен и неявок')}</h3>
        {comparison ? <>
          <p>{t('Спрямо','Compared with','Сравнение с периодом')} {comparison.bounds.join(' – ')}</p>
          <table><thead><tr><th>{t('Източник','Source','Источник')}</th><th>{t('Преди','Previous','Было')}</th><th>{t('Сега','Current','Стало')}</th><th>Δ</th></tr></thead>
            <tbody>{[...Object.keys(data.channels),'total'].map(key=>{
              const count = report => (key==='total' ? report.totals : report.channels[key]).bookings;
              const before=count(comparison.prior), now=count(data);
              if(key==='unknown' && !before && !now) return null;
              return <tr key={key}><th scope="row">{labels[key] || t('Общо','Total','Всего')}</th>
                <td>{before}</td><td>{now}</td><td>{now>before?'+':''}{now-before}</td></tr>;
            })}</tbody>
          </table>
        </> : <p>{t('Изберете период за сравнение.','Choose a date range to compare.','Выберите период для сравнения.')}</p>}
        {data.monthly.size>0 && <details open={!comparison}>
          <summary>{t('По месеци с резервации','Months with bookings','По месяцам с бронями')}</summary>
          <table><thead><tr><th>{t('Месец','Month','Месяц')}</th><th>{t('Нетно','Net','Итого')}</th><th>{t('Гости','Guests','Гости')}</th><th>{t('Посетени','Attended','Пришли')}</th></tr></thead>
            <tbody>{Array.from(data.monthly.keys()).sort().reverse().map(month=>{
              const row=data.monthly.get(month);
              return <tr key={month}><th scope="row">{month}</th><td>{row.bookings}</td><td>{row.guests}</td><td>{row.attended}</td></tr>;
            })}</tbody>
          </table>
        </details>}
      </section>
      {comparison && <details className="rp-compare">
        <summary>{t('Предходен период','Previous period','Предыдущий период')} · {comparison.bounds.join(' – ')}</summary>
        {['guests','parties',...(pro ? ['paid','paidCount'] : [])].map((key,i) => {
          const before = comparison.prior[key];
          const delta = data[key]-before;
          const fmt = n => key === 'paid' ? money(n) : n;
          return <div key={key}>
            <span>{[t('Гости','Guests','Гости'),t('Резервации','Reservations','Брони'),t('Платено','Paid','Оплачено'),t('Платени сметки','Paid bills','Оплаченные счета')][i]}</span>
            <span>{fmt(before)} → {fmt(data[key])}</span>
            <b>{delta > 0 ? '+' : ''}{fmt(delta)}</b>
          </div>;
        })}
      </details>}
      <div className="rp-grid">
        <section className="rp-surface">
          <h3>{t('Посетители по дни','Guests by weekday','Гости по дням недели')}</h3>
          <div className="rp-bars">
            {weekdays.map((label,i) => <button key={i} aria-pressed={chosen===i} onClick={() => setDay(i)}>
              <b>{data.weekdays[i]}</b><span><i style={{height: data.weekdays[i]/(peak || 1)*100+'%'}}/></span>{label}
            </button>)}
          </div>
          <p aria-live="polite">{peak ? <>{weekdays[chosen]} · {data.weekdays[chosen]} / {data.guests} · {Math.round(100*data.weekdays[chosen]/data.guests)}%</> :
            t('Няма отбелязани посещения.','No recorded visits.','Нет отмеченных визитов.')}</p>
        </section>
        <section className="rp-surface">
          <h3>{t('Посещения по източник','Visits by source','Визиты по источникам')}<button className="rp-switch" onClick={()=>setByGuests(!byGuests)}>
            {byGuests ? t('Гости','Guests','Гости') : t('Резервации','Reservations','Брони')} ⇄</button></h3>
          {Object.values(data.sources).filter(row => row.key !== 'unknown' || row.parties).map(row => {
            const count = byGuests ? row.guests : row.parties;
            const share = count / ((byGuests ? data.guests : data.parties) || 1);
            return <div key={row.key} className="rp-source" data-channel={row.key}>
              <span>{labels[row.key]}</span><b>{count}</b><small>{Math.round(share*100)}%</small>
              <div className="rp-track"><i style={{width:share*100+'%'}}/></div>
            </div>;
          })}
        </section>
      </div>
      {pro && <>
        <div className="rp-outcomes">
          <span>{t('Отворени','Open','Открытые')} · {data.openCount} <b>{money(data.open)}</b></span>
          <span>{t('Приключени без статус Paid','Closed without Paid status','Закрытые без отметки об оплате')} · {data.closedCount} <b>{money(data.closed)}</b></span>
        </div>
        <p>{t('По дата на резервацията или създаване на сметката в София. Само сметки в залата, без поръчки за вкъщи.',
          'By reservation date or bill creation date in Sofia. Dining room only, excluding pickup.',
          'По дате брони, а если её нет — по дате открытия счёта в Софии. Только зал, без самовывоза.')}</p>
        {data.mismatches > 0 && <details className="rp-compare" data-report-discrepancies="">
          <summary>{t('Сметки с разлика','Bills with discrepancies','Чеки с расхождениями')} · {data.mismatches}</summary>
          {data.discrepancies.map(row=><div key={row.id}>
            <span>#{row.id} · {row.table}</span>
            <span>{t('Артикули','Items','Позиции')} · {money(row.lines)}</span>
            <span>{t('Сметка','Bill','Чек')} · {money(row.billed)}</span>
            <b>{money(row.billed-row.lines)}</b>
            <button type="button" onClick={()=>openBill(row.id)}>{t('Отвори','Open','Открыть')} ↗</button>
          </div>)}
        </details>}
        <div className="rp-grid">
          <Ranking title={t('Сервитьори','Waiters','Официанты')} rows={data.waiters} money={money} t={t} staff />
          <Ranking costs={costs} title={t('Продадени артикули','Items sold','Проданные позиции')} rows={data.products} money={money} t={t}/>
        </div>
        {data.products.length > 0 && <div className="rp-cost">
          <button disabled={costState==='loading'} onClick={showCosts}>{t('Изчисли маржа','Estimate margins','Рассчитать маржу')}</button>
          <p>{t('Продажби минус текуща себестойност по рецепта. Без други разходи.','Sales less current recipe cost. Excludes other expenses.','Продажи за вычетом текущей себестоимости по рецепту. Прочие расходы не учтены.')}</p>
          {costState==='error' && <p role="alert">{t('Грешка при зареждане','Could not load costs','Не удалось загрузить себестоимость')}</p>}
          {costs && <p role="status">{t('С изчислен марж','Items with estimated margin','Маржа рассчитана для позиций')} · {data.products.filter(row=>costs.has(row.key)).length} / {data.products.length}</p>}
        </div>}
      </>}
    </>}
  </section>;
}
