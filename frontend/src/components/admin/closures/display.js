import { adminLocalText } from '../../../i18n/adminText.js';

export function scheduleLabels(language) {
  const locale = { bg: 'bg-BG', ru: 'ru-RU', en: 'en-GB' }[language] || 'bg-BG';
  const t = (...words) => adminLocalText(language, ...words);
  const format = (options) => {
    const formatter = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
    return (iso) => {
      if (!iso) return '';
      const date = new Date(iso.slice(0, 10) + 'T12:00Z');
      return Number.isFinite(date.getTime()) ? formatter.format(date) : '';
    };
  };
  const plural = new Intl.PluralRules(locale);
  const count = (n, bg, en, ru) =>
    n + ' ' + t(n === 1 ? bg[0] : bg[1], n === 1 ? en[0] : en[1], { one: ru[0], few: ru[1] }[plural.select(n)] || ru[2]);
  return {
    t,
    day: format({ day: 'numeric', month: 'long' }),
    tables: (n) => count(n, ['маса', 'маси'], ['table', 'tables'], ['стол', 'стола', 'столов']),
    seats: (n) => count(n, ['място', 'места'], ['seat', 'seats'], ['место', 'места', 'мест']),
    full: format({ day: 'numeric', month: 'long', year: 'numeric' }),
    month: format({ month: 'long', year: 'numeric' }),
    weekday: format({ weekday: 'long' }),
    short: format({ day: 'numeric', month: 'short' }),
    week: format({ weekday: 'short' }),
    whole: t('Целият ресторант', 'Whole restaurant', 'Весь ресторан'),
    add: t('Ново затваряне', 'New closure', 'Новое закрытие'),
    paused: t('На пауза', 'Paused', 'На паузе'),
    hours: t('По часове', 'By time', 'По часам'),
    period: t('Цели дни', 'Full days', 'На весь день'),
    season: t('Сезонен режим', 'Seasonal access', 'Сезонный режим'),
    close: t('Затвори', 'Close', 'Закрыть'),
    bookings: t('Резервации', 'Bookings', 'Брони'),
    guests: t('Гости', 'Guests', 'Гости'),
    edit: t('Редактирай', 'Edit', 'Изменить'),
    remove: t('Премахни', 'Remove', 'Удалить'),
    unblock: t('Разблокирай', 'Unblock', 'Разблокировать'),
    pause: t('Спри периодите', 'Pause all periods', 'Приостановить периоды'),
    resume: t('Активирай периодите', 'Activate all periods', 'Включить периоды'),
  };
}

export function dateRange(p, labels) {
  if (p.startDate === p.endDate) return labels.full(p.endDate);
  const first =
    p.startDate.slice(0, 7) === p.endDate.slice(0, 7)
      ? Number(p.startDate.slice(-2))
      : p.startDate.slice(0, 4) === p.endDate.slice(0, 4)
        ? labels.short(p.startDate)
        : labels.full(p.startDate);
  return `${first} – ${labels.full(p.endDate)}`;
}

export const inPeriod = (day, p) => p.startDate <= day && day <= p.endDate;
export const guestCount = (rows) => rows.reduce((sum, visit) => sum + Number(visit.guestCount || 0), 0);
export const tableIds = (zone) => zone.tables.map((t) => t.id);
export const zoneIcon = (zone) => (zone.id === 'openTerrace' ? 'sun' : zone.id === 'garden' ? 'tent' : 'hall');
