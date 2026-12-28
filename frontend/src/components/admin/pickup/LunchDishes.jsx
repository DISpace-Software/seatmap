import { useMemo, useRef, useState } from 'react';
import { suggestName } from './ocr/match.js';
import { lunchFields, maxDishes } from './lunchEditor.js';

function Dish({ t, row, index, names, onChange, onRemove, onMark, disabled }) {
  const nameInput = useRef(null);
  const [expanded, setExpanded] = useState(!!row.description);
  const errors = lunchFields(row);
  const offer = useMemo(() => names?.length ? suggestName(row.name, names) : '', [row.name, names]);
  const serial = String(index + 1).padStart(2, '0');
  const field = (key, label) => ({
    'data-dish-field': key, 'aria-label': label + ' ' + serial,
    'data-uncertain': !!row[key + 'Flag'], 'aria-invalid': errors[key],
    autoComplete: 'off', disabled, value: row[key], onChange: e => onChange(key, e.target.value),
  });
  const mark = () => onMark(row.y);
  return <article className="pk-dish-editor" data-lunch-row={index + 1} onFocus={mark} onPointerEnter={mark}>
    <div className="pk-dish-meta">
      <b>{serial}</b>
      <input {...field('category', t('Категория', 'Category', 'Категория'))}
        placeholder={t('Категория', 'Category', 'Категория')} maxLength={80}/>
      <button type="button" disabled={disabled} data-pickup-action="remove-dish" onClick={onRemove}
        aria-label={t('Изтрий ястие', 'Remove dish', 'Удалить блюдо') + ' ' + serial}>×</button>
    </div>
    <div className="pk-dish-entry">
      <textarea {...field('name', t('Ястие', 'Dish', 'Блюдо'))} ref={nameInput} rows={2}
        placeholder={t('Име на ястието', 'Dish name', 'Название блюда')} maxLength={150}/>
      <label>
        <input {...field('weight', t('Грамаж', 'Grams', 'Вес в граммах'))}
          inputMode="numeric" placeholder="—"/>
        <span>{t('г', 'g', 'г')}</span>
      </label>
      <label>
        <input {...field('price', t('Цена в евро', 'Price in euros', 'Цена в евро'))}
          inputMode="decimal" placeholder={t('0,00', '0.00', '0,00')}/>
        <span>€</span>
      </label>
    </div>
    {offer && offer !== row.name && <button type="button" data-pickup-action="suggest-name" disabled={disabled}
      onClick={() => { onChange('name', offer); nameInput.current?.focus(); }}>
      <span>{t('От менюто', 'From the menu', 'Из меню')}</span>
      {offer} <span aria-hidden="true">↗</span>
    </button>}
    <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{t('Описание', 'Description', 'Описание')}</summary>
      <textarea {...field('description', t('Описание', 'Description', 'Описание'))} rows={2} maxLength={400}
        placeholder={t('Съставки и подробности', 'Ingredients and details', 'Ингредиенты и детали')}/>
    </details>
  </article>;
}

export default function LunchDishes({ t, rows, names, disabled, onEdit, onRemove, onAdd, onMark, invalid, reviewed }) {
  const add = <button type="button" data-pickup-action="add-dish" disabled={disabled || rows.length >= maxDishes}
    onClick={onAdd}>＋ {t('Добави ястие', 'Add dish', 'Добавить блюдо')}</button>;
  const flags = rows.filter(row => row.nameFlag || row.weightFlag || row.priceFlag).length;
  return <>
    <div className="pk-dish-heading">
      <strong>{t('Ястия', 'Dishes', 'Блюда')} · {rows.length}</strong>
      {add}
    </div>
    {rows.length > 0 ? <>
      {!reviewed && <p className="pk-help">{t(
        'Сверете ястията, грамажа и цените със снимката.',
        'Check the names, weights and prices against the photo.',
        'Сверьте названия, вес и цены с фото.')}
        {flags>0 && <span className="pk-uncertain"> {t('Проверете маркираните полета.', 'Check the highlighted fields.', 'Проверьте выделенные поля.')} · {flags} / {rows.length}</span>}
      </p>}
      <div className="pk-dish-list">
        {rows.map((row, i) => <Dish key={row.key} t={t} row={row} index={i} names={names} disabled={disabled}
          onChange={(key, value) => onEdit(i, key, value)} onRemove={() => onRemove(i)} onMark={onMark}/>)}
      </div>
      {rows.length > 3 && <button type="button" data-pickup-action="append-dish"
        disabled={disabled || rows.length >= maxDishes} onClick={onAdd}>＋ {t('Добави ястие', 'Add dish', 'Добавить блюдо')}</button>}
      {invalid.length > 0 && <p className="pk-form-warning" role="alert">
        {t('Въведете име и цена от 0,01 до 10 000 €. Ако посочвате грамаж, въведете от 1 до 9999 г.',
          'Enter a name and a price from €0.01 to €10,000. Optional weight must be 1–9,999 g.',
          'Укажите название и цену от 0,01 до 10 000 €. Вес можно не указывать или ввести от 1 до 9999 г.')}
        {' '}{t('Редове', 'Rows', 'Строки')} {invalid.join(', ')}
      </p>}
    </> : <p className="pk-help">{t(
      'Разпознайте снимката или добавете ястия ръчно. Без списък ще се публикува само снимката.',
      'Read the photo or add dishes manually. Leave the list empty to publish just the photo.',
      'Распознайте фото или добавьте блюда вручную. Без списка опубликуется только фото.')}</p>}
  </>;
}
