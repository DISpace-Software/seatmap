import { useLayoutEffect, useRef, useState } from 'react';
import { pickupRequest, usePickupData } from './api.js';
import { Confirm, Loading, Problem } from './shared.jsx';
import { dayOffset } from './logic.js';
import { lunchPhoto } from './photo.js';
import { useDraft } from './useDraft.js';

function Preview({ photo, title, onClose, t }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={ref} className="pk-dialog pk-preview" aria-label={title} onCancel={onClose}>
    <div className="pk-row">
      <strong>{title}</strong>
      <button type="button" onClick={onClose}>{t('Затвори', 'Close', 'Закрыть')}</button>
    </div>
    <img alt={title} src={photo} />
  </dialog>;
}

export default function Lunch({ now, config, t, adminFetch, drafts, discard, onSettings }) {
  const today = now.slice(0, 10);
  const [date, setDate] = useState(today);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState('');
  const path = 'lunch/'+date;
  const menu = usePickupData(adminFetch, path);
  const current = menu.data;
  const photo = draft || current?.photo;
  const conflict = message === 'conflict';
  const published = !!current?.published;
  const hasChanges = !!draft && draft !== current?.photo;
  const disabled = busy || !current;
  const remove = t('Изтрий снимката', 'Delete photo', 'Удалить фото');
  const preview = t('Преглед', 'Preview', 'Предпросмотр');
  const title = t('Обедно меню', 'Lunch menu', 'Обеденное меню')+' · '+date.split('-').reverse().join('.');
  const success = { published: t('Публикувано', 'Published', 'Опубликовано'),
    hidden: t('Менюто е скрито.', 'Menu hidden.', 'Меню скрыто.'),
    saved: t('Черновата е запазена.', 'Draft saved.', 'Черновик сохранён.'),
    deleted: t('Снимката е изтрита.', 'Photo deleted.', 'Фото удалено.') };
  useDraft(drafts, busy || hasChanges);

  function choose(value, reload = false) {
    if (!value || busy || (value === date && !reload) || (hasChanges && !window.confirm(discard))) return;
    setDate(value);
    setDraft('');
    setMessage('');
    if (reload) void menu.reload();
  }
  async function prepare(file) {
    if (!file || disabled || conflict) return;
    setBusy(true);
    setMessage('');
    try {
      setDraft(await lunchPhoto(file));
    } catch {
      setMessage(t('Невалидна снимка. Изберете JPG, PNG или WebP.',
        'Could not open photo. Choose a JPG, PNG or WebP.', 'Не удалось прочитать фото. Выберите JPG, PNG или WebP.'));
    } finally { setBusy(false); }
  }
  async function copy() {
    if (disabled || conflict || (hasChanges && !window.confirm(discard))) return;
    setBusy(true);
    setMessage('');
    try {
      const other = await pickupRequest(adminFetch, 'lunch/'+dayOffset(date,-1));
      if (!other.photo) setMessage(t('Няма снимка за предишния ден.', 'No photo for the previous day.', 'За предыдущий день фото нет.'));
      else setDraft(other.photo);
    } catch { setMessage('offline'); } finally { setBusy(false); }
  }
  async function save(nextPublished, deleting = false) {
    if (disabled || conflict) return;
    setModal('');
    setBusy(true);
    setMessage('');
    const body = { date, photo: deleting ? '' : photo, published: nextPublished, revision: current.revision };
    try {
      const updated = await pickupRequest(adminFetch, path, { method: 'PUT', body });
      if (updated.date !== date) throw new Error('Wrong service date');
      menu.replace(updated);
      setDraft('');
      setMessage(deleting ? 'deleted' : nextPublished ? 'published' : published ? 'hidden' : 'saved');
    } catch (error) {
      setMessage(error.status === 409 ? 'conflict' : 'save');
    } finally { setBusy(false); }
  }
  const past = date < today || (date === today && now.slice(11) >= config.lunchEnd);
  return <>
    <div className="pk-dates">
      <input type="date" name="lunchDate" aria-label={t('Дата на обяда', 'Lunch date', 'Дата обеда')}
        value={date} disabled={busy} onChange={event => choose(event.target.value)} />
      {[[today,t('Днес','Today','Сегодня')],[dayOffset(today,1),t('Утре','Tomorrow','Завтра')]].map(([value,label]) =>
        <button type="button" key={value} onClick={() => choose(value)} disabled={busy} aria-pressed={date === value}>{label}</button>
      )}
    </div>
    {menu.error ? <Problem t={t} error={menu.error} retry={menu.reload} /> : !current ? <Loading t={t} /> :
      <div className="pk-lunch" aria-busy={busy}>
        <div className="pk-box pk-photo">
          {photo ? <button type="button" data-pickup-action="preview" onClick={() => setModal('preview')}>
            <img src={photo} alt={title}/><span>{preview}</span>
          </button> : <div className="pk-placeholder">
            <svg width="50" height="50" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="4" y="5" width="24" height="22" rx="4"/><circle cx="11" cy="12" r="2.5"/><path d="m5 23 7-6 4 3 6-7 6 7"/>
            </svg>
            <strong>{t('Добавете снимка на менюто', 'Add a menu photo', 'Добавьте фото меню')}</strong>
            <p>{t('Ясни цени и четлив текст', 'Clear prices and legible text', 'С разборчивым текстом и ценами')}</p>
          </div>}
          <div className="pk-row">
            <label className="pk-upload">
              {photo ? t('Смени снимката','Replace photo','Заменить фото') : t('Качи снимка','Upload photo','Загрузить фото')}
              <input type="file" name="lunchPhoto" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                disabled={disabled || conflict} onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  void prepare(file);
                }} />
            </label>
            <button type="button" data-pickup-action="copy" disabled={disabled || conflict} onClick={copy}>
              {t('От предишния ден','Copy previous day','С прошлого дня')}
            </button>
          </div>
        </div>
        <div className="pk-box pk-publish">
          <div>
            <span className="pk-eyebrow">{title}</span>
            <h2>{hasChanges ? t('Незапазена снимка', 'Unsaved photo', 'Новое фото не сохранено')
              : published ? success.published : photo ? t('Чернова', 'Draft', 'Черновик') : t('Без снимка','No photo','Нет фото')}</h2>
          </div>
          <div className="pk-hours">
            <strong>{config.lunchStart} – {config.lunchEnd}</strong>
            <p>{!config.lunchEnabled ? t('Обедното меню е изключено. Включете го в настройките.',
              'Lunch is off. Enable it in settings.', 'Показ обеда выключен. Включите его в настройках.')
              : past ? t('Часовете за този ден изтекоха.', 'Service hours for this date have ended.', 'Время показа за этот день прошло.')
                : t('Публикуваната снимка се скрива автоматично в края на обяда.',
                  'The published photo hides automatically when lunch ends.', 'Опубликованное фото скрывается автоматически в конце обеда.')}</p>
            <button type="button" onClick={onSettings}>{t('Настройки на обяда', 'Lunch settings', 'Настроить обед')} ›</button>
          </div>
          {published && hasChanges && <p className="pk-help">{t('До обновяването остава старата снимка.',
            'The existing photo stays published until you update it.', 'До обновления будет показываться прежнее фото.')}</p>}
          {message && message !== 'published' && (success[message] ? <p className="pk-notice" role="status">{success[message]}</p>
            : <Problem t={t} error={message} retry={conflict ? () => choose(date,true) : null}/>)}
          <div className="pk-publish-buttons">
            {(!published || hasChanges) && <button type="button" className="pk-main" data-pickup-action="publish"
              disabled={disabled || !photo || conflict} onClick={() => save(true)}>
              {published ? t('Обнови публикацията', 'Update publication', 'Обновить публикацию')
                : t('Публикувай', 'Publish', 'Опубликовать')}
            </button>}
            {(published || hasChanges) && <button type="button" data-pickup-action="hide" disabled={disabled || conflict} onClick={() => save(false)}>
              {published && !hasChanges ? t('Скрий менюто','Hide menu','Скрыть меню')
                : published ? t('Запази и скрий','Save and hide','Сохранить и скрыть') : t('Запази чернова','Save draft','Сохранить черновик')}
            </button>}
            {hasChanges ? <button type="button" disabled={disabled} onClick={() => { setDraft(''); setMessage(''); }}>
              {t('Отмени промяната', 'Discard change', 'Отменить изменение')}
            </button> : photo && <button type="button" className="pk-cancel" data-pickup-action="remove-photo" disabled={disabled || conflict}
              onClick={() => setModal('remove')}>{remove}</button>}
          </div>
        </div>
        {modal === 'preview' && <Preview t={t} photo={photo} title={title} onClose={() => setModal('')} />}
        {modal === 'remove' && <Confirm t={t} title={remove+'?'} onCancel={() => setModal('')} confirmLabel={remove}
          onConfirm={() => save(false,true)}>
          {title}. {t('Снимката ще бъде премахната за тази дата.', 'The photo for this date will be removed.', 'Фото за эту дату будет удалено.')}
        </Confirm>}
      </div>}
  </>;
}
