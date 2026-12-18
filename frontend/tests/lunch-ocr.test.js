import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceDate, columnDishes, inlineDishes } from '../src/components/admin/pickup/ocr/parse.js';
import { suggestName } from '../src/components/admin/pickup/ocr/match.js';

const line = (text, x0, y0, h = 12) => ({
  text, bbox: { x0, x1: x0 + 100, y0, y1: y0 + h }, words: [{ confidence: 90 }],
});
const text = lines => ({ blocks: [{ paragraphs: [{ lines }] }] });

test('an OCR omission does not shift any later names or prices', () => {
  const dishes = columnDishes(text([
    line('СУПИ', 440, 4, 17),
    line('СУПА ТОПЧЕТА', 20, 32), line('250гр', 735, 32), line('Цена: 2,90 €', 860, 32),
    line('ТАРАТОР', 20, 60), line('350гр', 735, 60),
    line('САЛАТИ', 445, 83, 17),
    line('ЗЕЛЕНА САЛАТА', 20, 110), line('З00гр', 735, 110), line('Цена: 4,60 €', 860, 108),
    line('250г', 735, 140), line('Цена: 5,506', 860, 140),
  ]), 1000, 400);
  assert.deepEqual(dishes.map(d => [d.name, d.category, d.weightGrams, d.priceMinor]), [
    ['Супа топчета', 'Супи', 250, 290], ['Таратор', 'Супи', 350, null],
    ['Зелена салата', 'Салати', 300, 460], ['', 'Салати', 250, null],
  ]);
  assert.ok(dishes[1].priceFlag && dishes[2].weightFlag && dishes[3].nameFlag && dishes[3].priceFlag);
});

test('inline menus retain descriptions and flag ambiguous or integer prices', () => {
  const dishes = inlineDishes(text([
    line('СУПИ', 5, 2), line('Крем супа 230 гр Цена: 3,35 €', 5, 32),
    line('С моркови и джинджифил', 5, 50), line('Ризото 495', 5, 78),
    line('Таратор 2,30 € 4,50 лв.', 5, 110),
  ]), 300);
  assert.deepEqual(dishes.map(d => [d.name, d.weightGrams, d.priceMinor, d.description]), [
    ['Крем супа', 230, 335, 'С моркови и джинджифил'], ['Ризото', null, null, ''], ['Таратор', null, null, ''],
  ]);
  assert.equal(serviceDate('Обедно меню 8.2.2028'), '2028-02-08');
  assert.equal(serviceDate('29.02.2027'), '');
});

test('only unambiguous corrections from the supplied dictionary are offered', () => {
  const names = ['Домашна обедна филийка хляб', 'Мини Цезар', 'Портокалов чийзкейк'];
  assert.equal(suggestName('ДОМАШНА ОБЕДНА ФИЛИИКА ХЛЯБ', names), names[0]);
  assert.equal(suggestName('Портокалов чиизкеик', names), names[2]);
  assert.equal(suggestName('Мини Цезер', names), names[1]);
  assert.equal(suggestName('Мини Цезер', []), '');
  assert.equal(suggestName('Мини Цезер', [...names, 'Мини Цезор']), '');
  assert.equal(suggestName('Мини   цезар', names), '');
  assert.equal(suggestName('Шопска салата', names), '');
});
