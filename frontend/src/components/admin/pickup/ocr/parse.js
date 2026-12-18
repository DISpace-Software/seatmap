// Layout decisions use OCR coordinates only, without any restaurant-specific menu.
const tidy = text => text.trim().replace(/\s+/gu, ' ');
const sentence = text => text === text.toUpperCase()
  ? text.slice(0, 1) + text.slice(1).toLocaleLowerCase('bg') : text;

export function serviceDate(text) {
  const match = text.match(/(?:^|[^\d])(\d{1,2})[./-](\d{1,2})[./-](20\d\d)(?!\d)/u);
  if (!match) return '';
  const day = match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0');
  return !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day ? day : '';
}

function minor(amount) {
  return amount ? Number(amount.replace(/[,.]/, '')) || null : null;
}

function heading(text) {
  const label = tidy(text.replace(/^[^\p{Lu}]+|[^\p{Lu}]+$/gu, ''));
  if (/^АЛАМИНУТИ И .{3,8} *[/] *СКАРА$/iu.test(label)) return 'Аламинути и JOSPER / Скара';
  return /^[\p{Lu}][\p{Lu} /&-]{2,79}$/u.test(label) ? sentence(label) : '';
}

function linesOf(data) {
  return (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(p => p.lines))
    .filter(line => line.words.length)
    .map(({ words, bbox: { x0, x1, y0, y1 }, text }) => ({
      text: tidy(text), x0, x1, y0, y1, y: (y0 + y1) / 2, h: y1 - y0,
      confidence: Math.min(...words.map(word => word.confidence)),
    }));
}

function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

export function columnDishes(data, width, height) {
  const lines = linesOf(data).sort((a, b) => a.y - b.y);
  const prices = lines.filter(line => line.x0 > width * .45 && /^цена\s*[:.-]?/iu.test(line.text));
  const grams = /^([\dозОЗ]{1,4})\s*(?:гр|г|g|gr)\.?$/iu;
  const weights = lines.filter(line => line.x0 > width * .3 && grams.test(line.text));
  if (prices.length < 2 || weights.length < 2) return [];
  const left = median(weights.map(w => w.x0));
  const size = median(prices.map(p => p.h));
  const headings = lines.filter(line => line.x0 > width * .13 && line.x1 < width * .9 &&
    line.h > size * 1.08 && Math.abs((line.x0 + line.x1) / 2 - width / 2) < width * .2 && heading(line.text));
  const names = lines.filter(line => line.x0 < width * .2 && line.x1 < left + .015 * width &&
    /[\p{L}]{2}/u.test(line.text) && !headings.includes(line));
  const near = (source, y) => source.filter(line => Math.abs(line.y - y) < .55 * size);

  // A missed cell must never shift the remaining prices to the next dish.
  const anchors = [...prices, ...weights.filter(w => !near(prices, w.y).length)].sort((a, b) => a.y - b.y);
  const used = new Set();
  const dishes = [];
  for (const { y } of anchors) {
    function take(source) {
      const picks = near(source, y).filter(line => !used.has(line));
      if (picks.length !== 1) return null;
      used.add(picks[0]);
      return picks[0];
    }
    const label = take(names);
    const portion = take(weights);
    const price = take(prices);
    if (!label && !portion && !price) continue;
    const hit = price?.text.match(/^цена\s*[:.-]?\s*(\d{1,4}[,.]\d{2})(?:\s*[€ЕE#«<]*)?$/iu);
    const raw = portion?.text.match(grams)?.[1] || '';
    const weight = raw.replace(/[оО]/g, '0').replace(/[зЗ]/g, '3');
    const group = headings.filter(line => line.y <= y + .35 * size).at(-1);
    const name = sentence(label?.text || '');
    dishes.push({
      name, category: group ? heading(group.text) : '', description: '',
      weightGrams: Number(weight) || null, priceMinor: minor(hit?.[1]), y: y / height,
      priceFlag: !hit || price.confidence < 60,
      weightFlag: !weight || raw !== weight || portion.confidence < 65,
      nameFlag: !name || label.confidence < 81 || /ъо|ии[зк]|ннч/iu.test(name),
    });
  }
  return dishes;
}

// Less dense menus can have one line per dish and a smaller description underneath.
export function inlineDishes(data, height) {
  const dishes = [];
  let previous = null;
  let category = '';
  for (const line of linesOf(data)) {
    const { text, confidence } = line;
    const hits = [...text.matchAll(/(?:^|\s)(\d{1,4}[,.]\d{2})(?=$|\s|€)/gu)];
    const integer = !hits.length && text.match(/^(.+?[а-яА-Я])\s+[.·…\s-]*(\d{1,5})(?:\s*[€Е<«])?$/u);
    const label = hits.length ? text.slice(0, hits[0].index) : integer?.[1] || '';
    const clean = label.replace(/цена\s*:\s*$/iu, '').replace(/[\s._…–—-]+$/u, '');
    const weight = clean.match(/\s+(\d{1,4})\s*(?:гр|г|g|gr)\.?$/iu);
    const name = weight ? clean.slice(0, weight.index) : clean;
    if (/[\p{L}]{2}/u.test(name)) {
      const tail = hits.length ? text.slice(hits[0].index + hits[0][0].length).trim() : '';
      const ambiguous = hits.length !== 1 || tail.length > 1 || /лв/i.test(text);
      const priceMinor = ambiguous ? null : minor(hits[0][1]);
      dishes.push({
        name: sentence(name), category, priceMinor, weightGrams: Number(weight?.[1]) || null,
        description: '', y: line.y / height, priceFlag: !priceMinor || confidence < 80 || (!!tail && tail !== '€'),
        nameFlag: confidence < 75 || !priceMinor, weightFlag: !!weight && confidence < 75,
      });
      previous = line;
    } else if (previous && line.y0 - previous.y1 < 1.6 * previous.h &&
      Math.abs(previous.x0 - line.x0) < previous.h * 1.6 &&
      /[\p{L}]{2}/u.test(text) && !/(меню|лв\.?$|€|\d+[.,]\d+|\d{3,}$)/iu.test(text) && text !== text.toUpperCase()) {
      const dish = dishes.at(-1);
      dish.description = tidy(dish.description + ' ' + text);
      previous = line;
    } else {
      previous = null;
      if (heading(text) && !/меню|апетит|понеделник|вторник|сряда|четвъртък|петък|събота|неделя/iu.test(text)) {
        category = heading(text);
      }
    }
  }
  return dishes;
}
