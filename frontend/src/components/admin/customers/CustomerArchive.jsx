import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../../../config/api';
import { adminLocalText } from '../../../i18n/adminText.js';
import { searchCustomers } from '../../../domain/customers/customerDirectory.js';
import { sofiaDate } from '../../../domain/customers/customerActivity.js';

export default function CustomerArchive({ request, language, query, onRestored, refresh }) {
  const t = (...labels) => adminLocalText(language, ...labels);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await request(API_BASE_URL + '/api/customers/archive', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error();
        if (!controller.signal.aborted) { setRows(data); setError(''); }
      } catch {
        if (!controller.signal.aborted) setError('load');
      }
    }
    void read();
    return () => controller.abort();
  }, [request, refresh]);

  async function restore(row) {
    setBusy(true);
    setError('');
    try {
      const result = await request(API_BASE_URL + '/api/customers/' + row.id + '/restore?revision=' + row.crmRevision, { method: 'POST' });
      if (result.status === 409) return setError('conflict');
      if (!result.ok) throw new Error();
      setRows(current => current.filter(item => item.id !== row.id));
      onRestored();
    } catch { setError('load'); }
    finally { setBusy(false); }
  }
  const visible = searchCustomers(rows || [], query);
  return <section className="crm-directory">
    {error && <p role="alert">{error === 'conflict'
      ? t('Проверете активните контакти и обновете списъка.', 'Check active contacts and refresh the list.', 'Проверьте совпадение контактов и обновите список.')
      : t('Неуспешна заявка. Обновете списъка.', 'Request failed. Refresh the list.', 'Ошибка запроса. Обновите список.')}</p>}
    {!error && !visible.length && <p className="crm-empty">{rows ? t('Няма записи', 'No results', 'Нет записей') : '…'}</p>}
    {visible.map(row => <div key={row.id} className="crm-archived">
      <div><strong>{row.guestName}</strong><p>{row.phone || row.email} · {sofiaDate(row.archivedAtUtc)}</p></div>
      <button className="crm-btn" type="button" disabled={busy} onClick={() => restore(row)}>
        {t('Възстанови', 'Restore', 'Восстановить')}
      </button>
    </div>)}
  </section>;
}
