import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pickupRequest, usePickupData } from './api.js';
import { Confirm, Loading, Problem } from './shared.jsx';
import { dayOffset } from './logic.js';
import { lunchPhoto } from './photo.js';
import { useDraft } from './useDraft.js';
import { lunchDish, lunchFields, lunchRow, maxDishes } from './lunchEditor.js';
import LunchDishes from './LunchDishes.jsx';
import './lunch-editor.css';

const formatDate = date => date.split('-').reverse().join('.');

function ImagePane({ photo, title, mark }) {
  return <span className="pk-photo-art">
    <img alt={title} src={photo}/>
    {mark != null && <span className="pk-highlight" aria-hidden="true" style={{ top: (mark * 100) + '%' }}/>}
  </span>;
}

function Preview({ photo, title, mark, onClose, t }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    node.querySelector('.pk-highlight')?.scrollIntoView({block:'center'});
    return () => node.close();
  }, []);
  return <dialog ref={ref} className="pk-dialog pk-preview" aria-label={title} onCancel={onClose}>
    <div className="pk-row">
      <strong>{title}</strong>
      <button type="button" onClick={onClose}>{t('Затвори', 'Close', 'Закрыть')}</button>
    </div>
    <ImagePane {...{ photo, title, mark }}/>
  </dialog>;
}

export default function Lunch({ now, config, t, adminFetch, drafts, discard, onSettings, language }) {
  const today = now.slice(0, 10);
  const [date, setDate] = useState(today);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState('');
  const [mark, setMark] = useState(null);
  const [anchors, setAnchors] = useState(null);
  const [progress, setProgress] = useState(0);
  const original = useRef(null);
  const scanning = useRef(null);
  const nextRow = useRef(0);
  const editor = useRef(null);
  const path = 'lunch/' + date;
  const menu = usePickupData(adminFetch, path);
  const current = menu.data;
  // A legacy server would silently drop a structured list and publish the photo alone.
  const supported = Array.isArray(current?.dishes);
  const saved = useMemo(() => ({
    photo: current?.photo || '', reviewed: !!current?.reviewed,
    rows: supported ? current.dishes.map((row, i) => lunchRow({
      ...row, y: anchors?.revision === current.revision ? anchors?.positions[i] : null,
    }, 'saved-' + i, language)) : [],
  }), [current, supported, language, anchors]);
  const form = draft || saved;
  const { photo, rows, reviewed, scannedDate } = form;
  const dictionary = usePickupData(adminFetch, supported && rows.length && !reviewed ? 'lunch-dictionary' : null);
  const mismatch = !!scannedDate && scannedDate !== date;
  const invalid = rows.flatMap((row, i) => Object.values(lunchFields(row)).some(Boolean) ? [i + 1] : []);
  const conflict = message === 'conflict';
  const published = !!current?.published;
  const hasChanges = !!draft;
  const disabled = !!busy || !current || conflict;
  const blockWrite = disabled || invalid.length > 0 || (mismatch && !form.dateAccepted);
  const remove = t('Изтрий снимката', 'Delete photo', 'Удалить фото');
  const title = t('Обедно меню', 'Lunch menu', 'Обеденное меню') + ' · ' + formatDate(date);
  const success = {
    published: t('Публикувано', 'Published', 'Опубликовано'),
    hidden: t('Менюто е скрито.', 'Menu hidden.', 'Меню скрыто.'),
    saved: t('Черновата е запазена.', 'Draft saved.', 'Черновик сохранён.'),
    deleted: t('Снимката е изтрита.', 'Photo deleted.', 'Фото удалено.'),
  };
  useDraft(drafts, !!busy || hasChanges);

  useEffect(() => () => scanning.current?.abort(), [adminFetch]);

  function reset() {
    original.current = null;
    setDraft(null);
    setMark(null);
    setMessage('');
  }
  function showResult() {
    // Saving a full lunch menu can leave its success or conflict message several screens above the user.
    requestAnimationFrame(() => {
      const top = editor.current?.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight * 0.75) editor.current?.scrollIntoView({ block: 'start' });
    });
  }
  function choose(value, reload = false) {
    if (!value || busy || (value === date && !reload) || (hasChanges && !window.confirm(discard))) return;
    reset();
    setAnchors(null);
    setDate(value);
    if (reload) void menu.reload(true);
  }
  function changeRows(next) {
    setDraft({ ...form, rows: next, reviewed: false });
    setMessage('');
  }
  function edit(index, key, value) {
    changeRows(rows.map((row, i) => i === index ? { ...row, [key]: value, [key+'Flag']: false } : row));
  }
  function add() {
    if (disabled || rows.length >= maxDishes) return;
    changeRows([...rows, lunchRow({}, 'manual-' + nextRow.current++, language)]);
    requestAnimationFrame(() => editor.current?.querySelector('[data-lunch-row="' + (rows.length + 1) + '"] textarea')?.focus());
  }
  function removeRow(index) {
    if (disabled) return;
    setModal('');
    setMark(null);
    changeRows(rows.filter((_, i) => i !== index));
  }
  async function prepare(file) {
    if (disabled || ((rows.length || hasChanges) && !window.confirm(t(
      'Новата снимка ще замени снимката и списъка в черновата. Продължавате ли?',
      'Replace the draft photo and clear its dishes?',
      'Заменить фото и очистить список блюд в черновике?')))) return;
    setBusy('photo');
    setMessage('');
    try {
      const image = file ? await lunchPhoto(file) : (await pickupRequest(adminFetch, 'lunch/' + dayOffset(date, -1))).photo;
      if (!image) {
        setMessage(t('Няма снимка за предишния ден.', 'No photo for the previous day.', 'За предыдущий день фото нет.'));
        return;
      }
      original.current = file;
      setMark(null);
      setDraft({ photo: image, rows: [], reviewed: false });
    } catch {
      setMessage(file ? t('Невалидна снимка. Изберете JPG, PNG или WebP.',
        'Could not open photo. Choose a JPG, PNG or WebP.', 'Не удалось прочитать фото. Выберите JPG, PNG или WebP.') : 'offline');
    } finally { setBusy(''); }
  }

  async function scan() {
    if (disabled || !supported || !photo || (rows.length && !window.confirm(t(
      'Да заменя ли текущите ястия с ново разпознаване?', 'Replace the current list with a new scan?',
      'Заменить текущий список результатом нового распознавания?')))) return;
    const controller = new AbortController();
    scanning.current = controller;
    const { signal } = controller;
    setBusy('scan');
    setMessage('');
    setProgress(0);
    try {
      const { scanLunch } = await import('./ocr/scan.js');
      if (signal.aborted) return;
      const result = await scanLunch(original.current || photo, n => {
        if (!signal.aborted) setProgress(Math.round(n));
      }, signal);
      if (signal.aborted) return;
      if (!result?.dishes?.length) {
        setMessage(t('Не открих ястия. Добавете ги ръчно или сменете снимката.',
          'No dishes found. Add them manually or replace the photo.',
          'Блюда не найдены. Добавьте их вручную или замените фото.'));
      } else if (result.dishes.length > maxDishes) {
        setMessage(t('Открити са над 80 ястия. Изберете друга снимка.',
          'More than 80 dishes detected. Choose a different photo.', 'Найдено более 80 блюд. Выберите другое фото.'));
      } else {
        const batch = nextRow.current++;
        const found = result.dishes.map((item, i) => lunchRow(item, 'scan-' + batch + '-' + i, language));
        setDraft({ photo, rows: found, reviewed: false, scannedDate: result.date });
        setMark(found[0].y);
      }
    } catch {
      if (!signal.aborted) setMessage(t('Неуспешно разпознаване. Опитайте отново или въведете ястията ръчно.',
        'Could not read the photo. Try again or add dishes manually.',
        'Не удалось распознать фото. Повторите попытку или введите блюда вручную.'));
    } finally {
      if (scanning.current === controller) {
        scanning.current = null;
        setBusy('');
        showResult();
      }
    }
  }

  async function save(nextPublished, deleting = false) {
    if (blockWrite || (nextPublished && (!photo || (rows.length && !reviewed)))) return;
    setModal('');
    setBusy('save');
    setMessage('');
    const body = { date, photo: deleting ? '' : photo, published: nextPublished, revision: current.revision };
    if (supported) {
      body.dishes = deleting ? [] : rows.map(lunchDish);
      body.reviewed = !deleting && !!rows.length && reviewed;
    }
    try {
      const updated = await pickupRequest(adminFetch, path, { method: 'PUT', body });
      if (updated.date !== date || (body.dishes?.length && updated.dishes?.length !== body.dishes.length)) {
        setMessage('conflict');
        return;
      }
      menu.replace(updated);
      setAnchors(deleting ? null : { revision: updated.revision, positions: rows.map(row => row.y) });
      setDraft(null);
      setMark(null);
      if (deleting) original.current = null;
      setMessage(deleting ? 'deleted' : nextPublished ? 'published' : published ? 'hidden' : 'saved');
    } catch (error) {
      setMessage(error.status === 409 ? 'conflict' : 'save');
    } finally { setBusy(''); showResult(); }
  }

  const past = date < today || (date === today && now.slice(11) >= config.lunchEnd);
  const selected = typeof modal === 'number' ? rows[modal] : null;
  const removeDish = t('Изтрий ястие', 'Remove dish', 'Удалить блюдо');
  return <>
    <div className="pk-dates">
      <input type="date" name="lunchDate" aria-label={t('Дата на обяда', 'Lunch date', 'Дата обеда')}
        value={date} disabled={!!busy} onChange={event => choose(event.target.value)} />
      {[[today,t('Днес','Today','Сегодня')],[dayOffset(today,1),t('Утре','Tomorrow','Завтра')]].map(([value,label]) =>
        <button type="button" key={value} onClick={() => choose(value)} disabled={!!busy} aria-pressed={date === value}>{label}</button>
      )}
      <button type="button" className="pk-time-link" onClick={onSettings}>
        {config.lunchStart} – {config.lunchEnd} · {t('Настройки', 'Settings', 'Настройки')} ›
      </button>
    </div>
    {menu.error ? <Problem t={t} error={menu.error} retry={menu.reload} /> : !current ? <Loading t={t} /> :
      <div className="pk-lunch" aria-busy={!!busy}>
        <div className="pk-box pk-photo">
          {photo && supported && (busy === 'scan' ?
            <div className="pk-scanning">
              <strong role="status">{t('Разпознаване', 'Reading photo', 'Распознавание')} · {progress}%</strong>
              <button type="button" data-pickup-action="cancel-scan" onClick={() => {
                scanning.current?.abort(); scanning.current = null; setBusy('');
              }}>{t('Спри', 'Stop', 'Остановить')}</button>
              <progress max={100} value={progress}/>
            </div> :
            <button type="button" data-pickup-action="recognize" disabled={disabled}
              className={rows.length ? '' : 'pk-main'} onClick={scan}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4M7 9h10M7 12h10M7 15h6"/>
              </svg>
              {rows.length ? t('Разпознай отново','Scan again','Распознать заново') :
                t('Разпознай ястията','Recognize dishes','Распознать блюда')}
            </button>)}
          {photo ? <button type="button" data-pickup-action="preview" onClick={() => setModal('preview')}>
            <ImagePane {...{ photo, title, mark }}/>
            <span>{t('Увеличи снимката', 'Enlarge photo', 'Увеличить фото')}</span>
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
                disabled={disabled} onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void prepare(file);
                }} />
            </label>
            <button type="button" data-pickup-action="copy" disabled={disabled} onClick={() => prepare(null)}>
              {t('От предния ден','Previous day','Фото прошлого дня')}
            </button>
          </div>
        </div>
        <div className="pk-box pk-publish" ref={editor}>
          <div>
            <span className="pk-eyebrow">{title}</span>
            <h2>{hasChanges ? t('Незапазени промени', 'Unsaved changes', 'Изменения не сохранены')
              : published ? success.published : photo ? t('Чернова', 'Draft', 'Черновик') : t('Без снимка','No photo','Нет фото')}</h2>
          </div>
          {(!config.lunchEnabled || past || !photo) && <p className="pk-help">
            {!config.lunchEnabled ? t('Обедното меню е изключено. Включете го в настройките.',
              'Lunch is off. Enable it in settings.', 'Показ обеда выключен. Включите его в настройках.')
              : past ? t('Часовете за този ден изтекоха.', 'Service hours for this date have ended.', 'Время показа за этот день прошло.')
                : t('Публикуваната снимка се скрива автоматично в края на обяда.',
                  'The published photo hides automatically when lunch ends.', 'Опубликованное фото скрывается автоматически в конце обеда.')}
          </p>}
          {published && hasChanges && <p className="pk-help">{t('До обновяването остава старото меню.',
            'The existing menu stays published until you update it.', 'До обновления будет показываться прежнее меню.')}</p>}
          {mismatch && <div className="pk-date-warning" role="alert">
            <strong>{t('Дата на снимката', 'Date on photo', 'Дата на фото')} · {formatDate(scannedDate)}</strong>
            <label className="pk-review">
              <input type="checkbox" name="acceptLunchDate" disabled={disabled} checked={!!form.dateAccepted}
                onChange={e => setDraft({ ...form, dateAccepted: e.target.checked, reviewed: false })}/>
              {t('Потвърждавам избраната дата', 'Use the selected date', 'Подтверждаю выбранную дату')} {formatDate(date)}
            </label>
          </div>}
          {message && message !== 'published' && (success[message] ? <p className="pk-notice" role="status">{success[message]}</p>
            : <Problem t={t} error={message} retry={conflict ? () => choose(date,true) : null}/>)}
          {rows.length > 4 && (!published || hasChanges) && <button className="pk-review-link" type="button" onClick={() => {
            const target = editor.current.querySelector('[aria-invalid=true],.pk-review input:not(:checked),.pk-publish-buttons');
            target?.scrollIntoView({block:'center'});
          }}>
            {invalid.length ? t('Към първата грешка','First error','К первой ошибке') :
              t('Към потвърждението','Go to confirmation','К подтверждению')} ↓
          </button>}
          {photo && supported && <LunchDishes {...{ t, rows, disabled, invalid, reviewed }}
            names={dictionary.data?.names} onAdd={add} onEdit={edit} onRemove={setModal} onMark={setMark}/>}
          {!!rows.length && <label className="pk-review">
            <input type="checkbox" name="lunchReviewed" checked={reviewed} disabled={blockWrite}
              onChange={e => setDraft({ ...form, reviewed: e.target.checked })}/>
            {t('Проверих датата, ястията, грамажа и цените.', 'I checked the date, dishes, weights and prices.',
              'Я проверил дату, блюда, вес и цены.')}
          </label>}
          <div className="pk-publish-buttons">
            {(!published || hasChanges) && <button type="button" className="pk-main" data-pickup-action="publish"
              disabled={blockWrite || !photo || (!!rows.length && !reviewed)} onClick={() => save(true)}>
              {published ? t('Обнови публикацията', 'Update publication', 'Обновить публикацию')
                : t('Публикувай', 'Publish', 'Опубликовать')}
            </button>}
            {(published || hasChanges) && <button type="button" data-pickup-action="hide" disabled={blockWrite} onClick={() => save(false)}>
              {published && !hasChanges ? t('Скрий менюто','Hide menu','Скрыть меню')
                : published ? t('Запази и скрий','Save and hide','Сохранить и скрыть') : t('Запази чернова','Save draft','Сохранить черновик')}
            </button>}
            {hasChanges ? <button type="button" disabled={disabled} onClick={() => { if (window.confirm(discard)) reset(); }}>
              {t('Отмени промените', 'Discard changes', 'Отменить изменения')}
            </button> : photo && <button type="button" className="pk-cancel" data-pickup-action="remove-photo" disabled={disabled}
              onClick={() => setModal('remove')}>{remove}</button>}
          </div>
          {rows.length > 3 && <button type="button" className="pk-review-link"
            onClick={() => editor.current?.closest('.pk-admin')?.scrollIntoView({ block: 'start' })}>
            ↑ {t('Към началото на менюто', 'Back to the top of the menu', 'К началу меню')}
          </button>}
        </div>
        {modal === 'preview' && <Preview {...{ photo, title, mark, t }} onClose={() => setModal('')} />}
        {modal === 'remove' && <Confirm t={t} title={remove+'?'} onCancel={() => setModal('')} confirmLabel={remove}
          onConfirm={() => save(false,true)}>
          {title}. {t('Снимката и ястията ще бъдат премахнати за тази дата.', 'The photo and dishes for this date will be removed.',
            'Фото и блюда за эту дату будут удалены.')}
        </Confirm>}
        {selected && <Confirm t={t} title={removeDish+'?'} onCancel={() => setModal('')} confirmLabel={removeDish}
          onConfirm={() => removeRow(modal)}>{selected.name || '№ ' + (modal + 1)}</Confirm>}
      </div>}
  </>;
}
