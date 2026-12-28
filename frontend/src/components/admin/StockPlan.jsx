import { replenishment } from '../../domain/replenishment.js';
import { adminLocalText } from '../../i18n/adminText.js';
import { formatEuroAmount } from '../../admin/presentation/formatters.js';

export function StockPlan({ items, language }) {
  const { lines, subtotal, unpriced } = replenishment(items);
  const t = (...labels)=>adminLocalText(language,...labels);
  const number = new Intl.NumberFormat(language);
  const money = cents => formatEuroAmount(cents/100);
  const atMinimum = items.filter(item=>Number(item.currentQuantity ?? item.CurrentQuantity)===Number(item.minimumQuantity ?? item.MinimumQuantity));
  if (!lines.length && !atMinimum.length) return <p className="work-note">{t('Няма позиции под минимума.','No items below minimum.','Нет позиций ниже минимума.')}</p>;
  return <section className="stock-plan">
    <header>
      <div><h3>{t('До минимума','Restock to minimum','Закупить до минимума')} · {lines.length}</h3>
        <small>{t('Оценка по единична цена','Estimate at unit cost','Оценка по учётной цене')}</small></div>
      <strong>{!lines.length || unpriced===lines.length ? '—' : money(subtotal)}</strong>
    </header>
    {unpriced>0 && <p>{t('Изключени от сумата без цена','Excluded from estimate due to missing price','Без цены, исключены из суммы')} · {unpriced}</p>}
    {lines.map(({item,current,minimum,quantity,cents})=>{
      const unit = item.unit || item.Unit;
      const name = item.name || item.Name;
      return <article key={item.id ?? item.Id}>
        <div><b>{name}</b>
          <small>{t('Наличност','On hand','В наличии')} {number.format(current)} / {number.format(minimum)} {unit}</small>
          {minimum>0 && <div className="stock-track"><i style={{width:Math.max(0,Math.min(100,current/minimum*100))+'%'}}/></div>}
        </div>
        <div><b>+{number.format(quantity)} {unit}</b>
          <small>{cents===null ? t('Без цена','No price','Нет цены') : money(cents)}</small></div>
      </article>;
    })}
    {atMinimum.length>0 && <details>
      <summary>{t('Точно на минимума','At minimum','Ровно на минимуме')} · {atMinimum.length}</summary>
      {atMinimum.map(item=><p key={item.id ?? item.Id}>{item.name || item.Name} · {item.currentQuantity ?? item.CurrentQuantity} {item.unit || item.Unit}</p>)}
    </details>}
  </section>;
}
