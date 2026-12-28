import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatEuroAmount } from '../../../admin/presentation/formatters.js';
import { daysUntilBirthday, formatBirthdayEmailSentAt } from '../../../domain/customers/customerDirectory.js';
import { customerSegments, customerSegmentCounts } from '../../../domain/customers/customerSegments.js';
import { customerFields, patchCustomerDraft, rebaseCustomerDraft } from '../../../domain/customers/customerDraft.js';
import { customerSummary } from '../../../domain/customers/customerActivity.js';
import { directoryCopy } from './directoryCopy.js';
import './customerDirectory.css';
import './guestbook.css';

const icons = {
  star: 'm12 2.8 2.9 5.9 6.5 1-4.7 4.5 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.5 6.5-1Z',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  warning: 'M12 9v4m0 3v.1M4.6 20h14.8q3.5 0 1.7-3L13.7 4q-1.7-3-3.4 0L2.9 17q-1.8 3 1.7 3Z',
  note: 'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8m-8 4h4',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  left: 'm14.5 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  phone: 'M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3l-5-3-3 2-5-5 2-3-3-5Z',
  cake: 'M3 20h18M4 20v-9h16v9M4 15q2 2 4 0t4 0 4 0 4 0M8 11V8m4 3V8m4 3V8M8 5V4m4 1V3m4 2V4',
};
function Icon({ name, size = 17 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
}

function Avatar({ customer }) {
  const initials = (customer.guestName || '—').trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('');
  return <span aria-hidden="true" className="crm-avatar" data-vip={customer.isVip || undefined}>{initials.toUpperCase()}</span>;
}

function Tags({ customer, t }) {
  return (
    <>
      {customer.isVip && <span className="crm-tag" data-tone="gold"><Icon name="star" size={13} />VIP</span>}
      {customer.isRegularCustomer && <span className="crm-tag" data-tone="green">{t.regularGuest}</span>}
      {customer.frequentNoShow && (
        <span className="crm-tag" data-tone="coral" title={t.recent}>
          <Icon name="warning" size={14} />{t.noShows} · {customer.recentNoShows}
        </span>
      )}
      {customer.isBlacklisted && <span className="crm-tag" data-tone="coral">{t.blacklisted}</span>}
    </>
  );
}

function Birthday({ customer, t, today, language }) {
  const days = daysUntilBirthday(customer.birthDate, today);
  if (!Number.isFinite(days)) return null;
  const birthday = new Date(customer.birthDate.slice(0, 10) + 'T00:00:00Z');
  const label = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(birthday);
  const countdown = days ? new Intl.RelativeTimeFormat(language).format(days, 'day') : t.today;
  return (
    <span className="crm-birthday">
      <Icon name="cake" /><span className="sr-only">{t.birthday} </span>{label} · {countdown}
    </span>
  );
}

function BirthdayMail({ customer, t, language, onBirthdayEmail, canManageMarketing, birthdayEmailStates }) {
  const status = birthdayEmailStates?.[customer.profileId];
  const sending = status?.status === 'sending';
  const email = String(customer.email || '').trim();
  const lastSent = formatBirthdayEmailSentAt(customer.birthdayEmailLastSentAtUtc, language);
  return (
    <section className="crm-mail">
      <span>{t.lastSent} · {lastSent || t.notSent}</span>
      {!email && <span>{t.noEmail}</span>}
      {!customer.marketingConsent && <span data-tone="gold">{t.noConsent}</span>}
      {status?.message && <span role={status.status === 'error' ? 'alert' : 'status'}>{status.message}</span>}
      {canManageMarketing && onBirthdayEmail && (
        <button type="button" className="crm-btn" disabled={sending || !customer.profileId || !customer.marketingConsent || !email}
          aria-busy={sending} onClick={() => onBirthdayEmail(customer)}>
          <Icon name="mail" />{sending ? t.sending : t.send}
        </button>
      )}
    </section>
  );
}

function rate(customer) {
  return Number.isFinite(customer.attendanceRate) ? customer.attendanceRate + '%' : '—';
}

const outcomes = new Set(['visit', 'noShow', 'guestCancelled', 'adminCancelled', 'deleted', 'upcoming', 'unconfirmed', 'unknown']);
function outcomeFor(row) {
  if (outcomes.has(row.outcome) && row.outcome !== 'unknown') return row.outcome;
  if (row.isDeleted) return 'deleted';
  if (row.isNoShow) return 'noShow';
  if (row.status === 'Cancelled') return 'cancelled';
  return 'unknown';
}

function historyDate(value) {
  const [year, month, day] = String(value || '').slice(0, 10).split('-');
  return year && month && day ? [day, month, year].join('.') : '—';
}

function History({ customer, t, period = 'all', ordersByReservationId, onOrder, canLeave }) {
  const [all, setAll] = useState(period === 'all');
  const [limit, setLimit] = useState(8);
  const rows = (all ? customer.reservations : customer.periodReservations) || [];
  return (
    <section className="crm-history">
      <div className="crm-line">
        <h3>{t.history} <span>{rows.length}</span></h3>
        {period !== 'all' && (
          <button type="button" className="crm-btn" onClick={() => {setLimit(8);setAll(!all);}}>
            {all ? t.period : t.allTime}
          </button>
        )}
      </div>
      {!rows.length && <p className="crm-dim">{t.noHistory}</p>}
      <ol>
        {rows.slice(0, limit).map((row) => {
          const outcome = outcomeFor(row);
          const orders = ordersByReservationId?.get(Number(row.id)) || [];
          return (
            <li key={row.id} data-crm-outcome={outcome}>
              <div className="crm-line">
                <strong>{historyDate(row.reservedDate)} · {row.reservedTime}</strong>
                <span className="crm-outcome">{t[outcome]}</span>
              </div>
              <div className="crm-line crm-dim">
                <span>
                  {t.guestCount} · {row.guestCount || '—'}
                  {!!row.tableIds?.length && <span> · {t.table} {row.tableIds.join(', ')}</span>}
                </span>
                {onOrder && orders.map((order) => (
                  <button type="button" key={order.id} className="crm-btn" onClick={() => {if (canLeave()) onOrder(order);}}>
                    {t.order} · {formatEuroAmount(order.totalPrice)}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      {rows.length > limit && (
        <button type="button" className="crm-btn" onClick={() => setLimit((value) => value + 8)}>{t.more}</button>
      )}
    </section>
  );
}

function Attendance({ customer, t }) {
  const labels = ['visits','noShows','guestCancellations','adminCancellations','deletedCount'];
  return (
    <section className="crm-summary">
      <div className="crm-line">
        <h3>{t.allTime}</h3>
        <span className="crm-rate">
          {t.attendance} <strong>{rate(customer)}</strong>
        </span>
      </div>
      <dl className="crm-metrics">
        {labels.map((metric) => (
          <div key={metric} data-metric={metric}>
            <dt>{t[metric]}</dt><dd>{Number.isFinite(customer[metric]) ? customer[metric] : '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="crm-dim">{t.attendanceHelp}</p>
      {customer.frequentNoShow && (
        <div className="crm-warning">
          <Icon name="warning" size={21} />
          <span><strong>{t.recent} · {customer.recentNoShows}</strong> {t.reminder}</span>
        </div>
      )}
    </section>
  );
}

function AncillaryActions({ customer, t, onArchive, onBlacklist, disabled }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function run(action) {
    if (busy || disabled) return;
    if (action === onBlacklist && !window.confirm(t.confirmBlacklist)) return;
    setBusy(true);
    setFailed(false);
    try {
      if (await action(customer) === false) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (!onArchive && !onBlacklist) return null;
  return (
    <details className="crm-more">
      <summary>{t.other}</summary>
      <div className="crm-line">
        {onBlacklist && (
          <button type="button" className="crm-btn" disabled={busy || disabled || customer.isBlacklisted} onClick={() => run(onBlacklist)}>
            {customer.isBlacklisted ? t.blacklisted : t.blacklist}
          </button>
        )}
        {onArchive && <button type="button" className="crm-btn" data-crm-archive="" disabled={busy || disabled || !customer.profileId} onClick={() => run(onArchive)}>{t.remove}</button>}
      </div>
      {failed && <p role="alert">{t.actionFailed}</p>}
    </details>
  );
}

function ConcurrentEdit({ customer, edit, t, onReview }) {
  const pending = rebaseCustomerDraft(customer, edit);
  const changesNote = pending && pending.draft.staffNote !== pending.base.staffNote;
  const changesVip = pending && pending.draft.isVip !== pending.base.isVip;
  const label = changesNote ? (changesVip ? t.keepBoth : t.keepNote) : t.keepVip;
  return (
    <div className="crm-review">
      <p role="alert">{t.changed}</p>
      <div data-crm-current="">
        <div className="crm-line">
          <strong>{t.current}</strong>
          <span className="crm-tag" data-tone={customer.isVip ? 'gold' : undefined}>
            {customer.isVip ? t.vip : t.noVip}
          </span>
        </div>
        <p tabIndex={0}>{customer.staffNote || t.noNote}</p>
      </div>
      {pending && <p className="crm-dim">{t.reviewHelp}</p>}
      {pending && (
        <button type="button" className="crm-btn" data-crm-rebase="" onClick={() => onReview(pending)}>
          {label}
        </button>
      )}
      <button type="button" className="crm-btn" onClick={() => onReview(null)}>{t.reload}</button>
    </div>
  );
}

// Keep the original revision for the whole edit. A background refresh must
// never silently overwrite another employee's changes with an old draft.
function CustomerDialog({ customer, onDismiss, actions, t }) {
  const dialog = useRef(null);
  const inFlight = useRef(false);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const dirty = edit !== null;
  const draft = edit?.draft || customerFields(customer);
  const conflict = dirty && customer.crmRevision !== draft.crmRevision;
  const canEdit = !!actions.onSaveCrm && customer.hasCrm && !!customer.profileId && Number.isInteger(customer.crmRevision);

  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function canLeave() {
    return !inFlight.current && (!dirty || window.confirm(t.discard));
  }

  function dismiss() {
    if (canLeave()) onDismiss();
  }

  function patch(changes) {
    if (!canEdit || inFlight.current) return;
    setError('');
    setSaved(false);
    setEdit(patchCustomerDraft(customer, edit, changes));
  }

  function review(next) {
    if (inFlight.current || (!next && !canLeave())) return;
    setEdit(next);
    setError('');
    dialog.current.querySelector('textarea').focus();
  }

  async function save(event) {
    event.preventDefault();
    if (!canEdit || !dirty || conflict || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await actions.onSaveCrm(customer, draft);
      setEdit(null);
      setSaved(true);
    } catch (issue) {
      setError(issue?.message || t.failed);
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  const phone = String(customer.phone || '').trim();
  const email = String(customer.email || '').trim();
  return (
    <dialog ref={dialog} className="crm-dialog" data-admin-swipe-lock="true" aria-labelledby="crm-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <header className="crm-heading">
        <Avatar customer={customer} />
        <div>
          <h2 id="crm-title">{customer.guestName || '—'}</h2>
          <div className="crm-tags"><Tags customer={customer} t={t} /></div>
        </div>
        <button type="button" className="crm-icon" data-crm-close="" disabled={saving} aria-label={t.close} onClick={dismiss}>
          <Icon name="close" size={23} />
        </button>
      </header>
      <div className="crm-body">
        {customer.sharedContact && <div className="work-note"><strong>{t.sharedContact}</strong><p>{t.sharedHelp}</p></div>}
        <div className="crm-contact">
          {phone && <a href={'tel:' + phone.replace(/[^+0-9]/g, '')}><Icon name="phone"/>{phone}</a>}
          {email && <a href={'mailto:' + encodeURIComponent(email).replace('%40', '@')}><Icon name="mail"/>{email}</a>}
          {customer.birthDate && <Birthday {...actions} customer={customer} t={t} />}
        </div>
        {actions.mode === 'birthdays' && <BirthdayMail {...actions} customer={customer} t={t} />}
        {customer.hasCrm && <Attendance customer={customer} t={t} />}
        <div className="crm-columns">
          <div>
            {canEdit && (
              <form className="crm-editor" onSubmit={save} aria-busy={saving}>
                <div className="crm-line">
                  <label htmlFor="crm-staff-note"><Icon name="note"/>{conflict ? t.yourDraft : t.staffNote}</label>
                  <button type="button" className="crm-btn" data-crm-vip="" disabled={saving || conflict} aria-label={t.vipToggle}
                    aria-pressed={draft.isVip} onClick={() => patch({isVip: !draft.isVip})}>
                    <Icon name="star" />VIP
                  </button>
                </div>
                <textarea id="crm-staff-note" name="staffNote" maxLength={1000} rows={4} readOnly={saving || conflict}
                  placeholder={t.noteExample} autoComplete="off" spellCheck={false} aria-describedby="crm-private"
                  value={draft.staffNote} onChange={(event) => patch({staffNote: event.target.value})} />
                <div className="crm-line crm-dim">
                  <span id="crm-private"><Icon name="lock" size={14}/>{t.private}</span>
                  <span>{draft.staffNote.length} / 1000</span>
                </div>
                {conflict && <ConcurrentEdit customer={customer} edit={edit} t={t} onReview={review} />}
                {!conflict && error && <p role="alert">{error}</p>}
                {saved && <p role="status" data-tone="green"><Icon name="check"/>{t.saved}</p>}
                {dirty && !conflict && (
                  <div className="crm-line">
                    <button type="button" className="crm-btn" disabled={saving} onClick={() => {
                      setEdit(null); setError('');
                    }}>{t.reset}</button>
                    <button type="submit" className="crm-btn" data-crm-save="" disabled={saving}>{saving ? t.saving : t.save}</button>
                  </div>
                )}
              </form>
            )}
            {customer.count > 0 && (
              <dl className="crm-reservation-dates">
                <div><dt>{t.first}</dt><dd>{historyDate(customer.firstReservation)}</dd></div>
                <div><dt>{t.last}</dt><dd>{historyDate(customer.lastReservation)}</dd></div>
              </dl>
            )}
          </div>
          <History {...actions} customer={customer} t={t} canLeave={canLeave} />
        </div>
        <AncillaryActions {...actions} customer={customer} t={t} disabled={dirty || saving} />
      </div>
    </dialog>
  );
}

const pageSize = 30;

export default function CustomerDirectory({
  customers, allCustomers = customers, segment = 'all', onSegmentChange, ...actions
}) {
  const { language, mode, period = 'all', today } = actions;
  const t = directoryCopy[language] || directoryCopy.bg;
  const [active, setActive] = useState(null);
  const [offset, setOffset] = useState(0);
  const start = offset < customers.length ? offset : 0;
  const list = useRef(null);
  const counts = useMemo(() => customerSegmentCounts(allCustomers, period), [allCustomers, period]);
  const selected = active === null ? null : allCustomers.find((item) => item.key === active);
  const page = customers.slice(start, start + pageSize);

  function jump(next) {
    setOffset(next);
    list.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <section className="crm-directory" ref={list} aria-label={t.people}>
      <label className="crm-segment-picker">
        <span>{t.segments}</span>
        <select name="guestSegment" value={segment} onChange={event => { setOffset(0); onSegmentChange(event.target.value); }}>
          {customerSegments.map(key => <option key={key} value={key}>
            {key === 'deleted' ? t.deletedBookings : t[key]} · {counts[key]}
          </option>)}
        </select>
      </label>
      <div className="crm-filters" role="group" aria-label={t.segments}>
        {customerSegments.map((key) => (
          <button key={key} type="button" className="crm-btn" data-crm-segment={key} aria-pressed={segment === key}
            onClick={() => { setOffset(0); onSegmentChange(key); }}>
            {key === 'vip' && <Icon name="star" size={15}/>}
            {key === 'deleted' ? t.deletedBookings : t[key]} <span>{counts[key]}</span>
          </button>
        ))}
      </div>
      {segment === 'frequentNoShow' && <p className="crm-segment-help crm-dim">{t.frequentHelp}</p>}
      {segment === 'sharedContact' && <p className="crm-segment-help crm-dim">{t.sharedHelp}</p>}
      {segment === 'upcomingGuests' && <p className="crm-segment-help crm-dim">{t.upcomingHelp}</p>}
      {segment === 'regular' && <p className="crm-segment-help crm-dim">{t.regularHelp}</p>}
      {page.length === 0 ? (
        <div className="crm-empty">
          <p>{t.empty}</p>
          {segment !== 'all' && <button className="crm-btn" type="button" onClick={() => { setOffset(0); onSegmentChange('all'); }}>{t.clearSegment}</button>}
        </div>
      ) : (
        <ul className="crm-roster">
          {page.map((customer) => {
            const attendance = period === 'all' ? customer : customerSummary([customer]);
            const next = customer.reservations.findLast(row => row.outcome === 'upcoming');
            const last = customer.reservations.find(row => row.outcome === 'visit');
            const event = next || last;
            return (
            <li key={customer.key}>
              <button type="button" data-crm-customer={customer.profileId} aria-haspopup="dialog"
                className="crm-row" onClick={() => setActive(customer.key)}>
                <Avatar customer={customer} />
                <span className="crm-name">
                  <strong>{customer.guestName || '—'}</strong>
                  <span>{customer.phone || customer.email || t.noContact}</span>
                  {mode === 'birthdays' && <Birthday customer={customer} t={t} today={today} language={language} />}
                </span>
                <span className="crm-tags">
                  <Tags customer={customer} t={t}/>
                  {customer.isManualProfile && <span className="crm-tag">{t.manual}</span>}
                </span>
                <span className="crm-when">
                  {event && <><span>{next ? t.upcoming : t.visit}</span>
                    <time dateTime={event.reservedDate}>{historyDate(event.reservedDate)}{next && ' · ' + next.reservedTime}</time></>}
                </span>
                <span className="crm-score">
                  <strong>{customer.periodCount ?? customer.visits ?? '—'}</strong>
                  <span>{t.visits}</span>
                </span>
                <span className="crm-score crm-attendance">
                  <strong>{rate(attendance)}</strong>
                  <span>{t.attendance}</span>
                  {attendance.attendanceRate != null && <span className="crm-meter" aria-hidden="true"><i style={{width: attendance.attendanceRate + '%'}} /></span>}
                </span>
                <Icon name="right" size={20} />
              </button>
            </li>
            );
          })}
        </ul>
      )}
      {customers.length > pageSize && (
        <div className="crm-page">
          <button type="button" className="crm-icon" aria-label={t.previous} disabled={!start} onClick={() => jump(start - pageSize)}><Icon name="left"/></button>
          <span aria-live="polite">{start + 1}–{start + page.length} / {customers.length}</span>
          <button type="button" className="crm-icon" aria-label={t.next} disabled={start + pageSize >= customers.length} onClick={() => jump(start + pageSize)}><Icon name="right"/></button>
        </div>
      )}
      {selected && <CustomerDialog key={selected.key} customer={selected} t={t} actions={actions} onDismiss={() => setActive(null)} />}
    </section>
  );
}
