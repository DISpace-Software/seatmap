import { useState } from 'react';
import { pickupRequest } from './api.js';
import { Problem } from './shared.jsx';
import { useDraft } from './useDraft.js';

const fields = ['lunchEnabled', 'lunchStart', 'lunchEnd', 'pickupEnabled', 'pickupStart', 'pickupEnd',
  'leadMinutes', 'discountPercent', 'revision'];

export default function Settings({ adminFetch, settings, t, zone, now, drafts, discard }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const values = draft || settings.data;
  const dirty = draft && fields.some(key => String(draft[key]) !== String(settings.data[key]));
  useDraft(drafts, !!dirty || busy);
  const conflict = message === 'conflict';

  function change(event) {
    const {name, type, value, checked} = event.target;
    setDraft({...values, [name]: type === 'checkbox' ? checked : value});
    if (!conflict) setMessage('');
  }
  async function save(event) {
    event.preventDefault();
    if (!dirty || busy || conflict) return;
    const body = Object.fromEntries(fields.map(key => [key, values[key]]));
    body.discountPercent = Number(body.discountPercent);
    body.leadMinutes = Number(body.leadMinutes);
    setBusy(true);
    setMessage('');
    try {
      const updated = await pickupRequest(adminFetch, 'settings', {method: 'PUT', body});
      settings.replace({...settings.data, ...updated});
      setMessage('saved');
      setDraft(null);
    } catch (error) {
      setMessage(error.status === 409 ? 'conflict' : 'save');
    } finally { setBusy(false); }
  }
  function reload() {
    if (dirty && !window.confirm(discard)) return;
    setDraft(null);
    setMessage('');
    void settings.reload();
  }
  const invalidWindow = key => !values[key+'Start'] || values[key+'Start'] >= values[key+'End'];
  const noOverlap = values.lunchEnabled && values.pickupEnabled &&
    (values.lunchStart >= values.pickupEnd || values.lunchEnd <= values.pickupStart);
  const windows = [
    ['lunch', t('Обедно меню', 'Lunch menu', 'Обеденное меню'),
      t('Показва публикуваната снимка за деня, дори без поръчки за вкъщи.',
        'Show the published photo for the day, even when pickup is off.',
        'Показывать опубликованное фото дня, даже если самовывоз выключен.')],
    ['pickup', t('Поръчки за вкъщи', 'Pickup orders', 'Самовывоз'),
      t('Гостите избират час за вземане днес и плащат на място.',
        'Guests choose a time for today and pay on collection.',
        'Гости выбирают время на сегодня и платят при получении.')],
  ];
  return <form className="pk-settings" onSubmit={save} aria-busy={busy}>
    <p className="pk-help">{t('Местно време', 'Local time', 'Местное время')} · {now.slice(11)} · {zone}</p>
    <div className="pk-windows">
      {windows.map(([key, title, help]) => <fieldset key={key} className="pk-box" disabled={busy}>
        <label className="pk-toggle">
          <strong>{title}</strong>
          <input type="checkbox" role="switch" checked={values[key+'Enabled']} name={key+'Enabled'} onChange={change}/>
        </label>
        <p className="pk-help">{help}</p>
        <div className="pk-pair">
          {['Start','End'].map(side => <label key={side}>
            {side === 'Start' ? t('От', 'From', 'С') : t('До', 'Until', 'До')}
            <input type="time" required value={values[key+side]} onChange={change} name={key+side}
              aria-label={title+' · '+(side === 'Start' ? t('От', 'From', 'С') : t('До', 'Until', 'До'))}/>
          </label>)}
        </div>
        {invalidWindow(key) && <p className="pk-late">{t('Краят трябва да е след началото в същия ден.',
          'End time must be later on the same day.', 'Укажите время окончания позже начала в тот же день.')}</p>}
      </fieldset>)}
      <fieldset className="pk-box pk-terms" disabled={busy}>
        <div className="pk-pair">
          <label>{t('Подготовка, мин', 'Prep time, min', 'Подготовка, мин')}
            <input type="number" inputMode="numeric" name="leadMinutes" min="10" max="180" required value={values.leadMinutes} onChange={change}/>
          </label>
          <label>{t('Отстъпка, %', 'Discount, %', 'Скидка, %')}
            <input type="number" inputMode="numeric" name="discountPercent" min="0" max="50" required value={values.discountPercent} onChange={change}/>
          </label>
        </div>
        <p className="pk-help">{t(
          'Подготовка 10–180 мин. Отстъпка 0–50% върху цялата поръчка, включително обяда. За поръчка от снимката часовете трябва да съвпадат.',
          'Allow 10–180 minutes for prep. A 0–50% discount applies to the whole order, including lunch. Photo orders require overlapping service hours.',
          'Подготовка 10–180 минут. Скидка 0–50% действует на весь заказ, включая обед. Заказать с фото можно только в общие часы обеда и самовывоза.')}</p>
      </fieldset>
    </div>
    {noOverlap && <p className="pk-late" role="status">{t(
      'Часовете не се застъпват. Гостите могат да видят снимката, но не и да поръчат обяд.',
      'These hours do not overlap. Guests can see the photo but cannot order lunch.',
      'Часы не пересекаются. Гости увидят фото, но заказать обед не смогут.')}</p>}
    {message === 'saved' ? <p role="status" className="pk-notice">{t('Настройките са запазени.', 'Settings saved.', 'Настройки сохранены.')}</p>
      : message && <Problem error={message} retry={conflict ? reload : null} t={t}/>}
    <div className="pk-row pk-actions">
      <button type="button" disabled={busy} onClick={reload}>{t('Презареди', 'Reload', 'Обновить')}</button>
      <button className="pk-main" data-pickup-action="save-settings" type="submit"
        disabled={!dirty || busy || conflict || invalidWindow('lunch') || invalidWindow('pickup')}>
        {busy ? '…' : t('Запази настройките', 'Save settings', 'Сохранить настройки')}
      </button>
    </div>
  </form>;
}
