import { useId, useRef } from 'react';
import { monthGrid, shiftDay } from '../../../domain/reservations/closureSchedule.js';
import Glyph from './Glyph.jsx';
import { inPeriod } from './display.js';

export default function MonthView({ labels, today, selected, select, index, periods, visitsReady }) {
  const { t } = labels;
  const title = useId();
  const grid = useRef(null);
  const month = selected.slice(0, 7);
  const days = monthGrid(selected);
  const move = (amount) => {
    const first = new Date(month + '-01T12:00Z');
    first.setUTCMonth(first.getUTCMonth() + amount);
    select(first.toISOString().slice(0, 10));
  };
  const nav = (e, day) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!delta) return;
    e.preventDefault();
    const next = shiftDay(day, delta);
    select(next);
    requestAnimationFrame(() => grid.current?.querySelector(`[data-day="${next}"]`)?.focus());
  };
  const stopped = t('Затворено', 'Closed', 'Закрыто');
  const limited = t('По часове', 'Time block', 'По часам');
  return (
    <section className="av-panel av-month" aria-labelledby={title}>
      <header>
        <h2 id={title} aria-live="polite">
          {labels.month(selected)}
        </h2>
        <button className="av-now" type="button" onClick={() => select(today)}>
          {t('Днес', 'Today', 'Сегодня')}
        </button>
        <button
          className="av-icon"
          type="button"
          aria-label={t('Предишен месец', 'Previous month', 'Предыдущий месяц')}
          onClick={() => move(-1)}
        >
          <Glyph name="left" />
        </button>
        <button
          className="av-icon"
          type="button"
          aria-label={t('Следващ месец', 'Next month', 'Следующий месяц')}
          onClick={() => move(1)}
        >
          <Glyph name="right" />
        </button>
      </header>
      <div className="av-week" aria-hidden="true">
        {days.slice(0, 7).map((day) => (
          <span key={day}>{labels.week(day)}</span>
        ))}
      </div>
      <div className="av-grid" ref={grid}>
        {days.map((day) => {
          const isClosed = periods.some((p) => inPeriod(day, p));
          const count = index.visits.get(day)?.length || 0;
          const hasBlock = !!index.blocks.get(day)?.length;
          const info = [
            labels.full(day),
            isClosed && stopped,
            hasBlock && limited,
            visitsReady && count > 0 && labels.bookings + ' ' + count,
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <button
              type="button"
              key={day}
              data-day={day}
              title={info}
              aria-label={info}
              aria-pressed={day === selected}
              aria-current={day === today ? 'date' : undefined}
              tabIndex={day === selected ? 0 : -1}
              data-kind={isClosed ? 'closed' : hasBlock ? 'hours' : undefined}
              data-outside={day.slice(0, 7) !== month || undefined}
              onClick={() => select(day)}
              onKeyDown={(e) => nav(e, day)}
            >
              {Number(day.slice(-2))}
              <span aria-hidden="true">
                {isClosed && <i className="av-dot av-red" />}
                {hasBlock && <i className="av-dot av-gold" />}
                {visitsReady && count > 0 && <i className="av-dot av-mint" />}
              </span>
            </button>
          );
        })}
      </div>
      <footer>
        <span>
          <i className="av-dot av-red" />
          {stopped}
        </span>
        <span>
          <i className="av-dot av-gold" />
          {limited}
        </span>
        <span>
          <i className="av-dot av-mint" />
          {labels.bookings}
        </span>
      </footer>
    </section>
  );
}
