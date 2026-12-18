import { useId, useLayoutEffect, useRef } from 'react';

export function Confirm({ title, children, onCancel, onConfirm, confirmLabel, t }) {
  const ref = useRef(null);
  const id = useId();
  useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={id} className="pk-dialog" onCancel={onCancel}>
    <h3 id={id}>{title}</h3>
    <p>{children}</p>
    <div className="pk-row">
      <button type="button" onClick={onCancel}>{t('Назад', 'Back', 'Назад')}</button>
      <button type="button" className="pk-danger" data-pickup-action="confirm" onClick={onConfirm}>{confirmLabel}</button>
    </div>
  </dialog>;
}

export function Problem({ t, error, retry }) {
  const message = {
    conflict: t('Междувременно има промяна. Заредете новата версия преди редакция.',
      'Someone else saved a change. Reload the latest version before editing.',
      'Данные уже изменены. Загрузите актуальную версию перед редактированием.'),
    forbidden: t('Достъпът е ограничен.', 'Access restricted.', 'Доступ ограничен.'),
    save: t('Неуспешен запис. Проверете връзката и опитайте отново.',
      'Could not save. Check the connection and try again.', 'Сохранить не удалось. Проверьте соединение и повторите.'),
    offline: t('Данните може да не са актуални. Проверете връзката.',
      'Data may be out of date. Check your connection.', 'Данные могут устареть. Проверьте соединение.'),
  }[error] || error;
  return <div role="alert" className="pk-problem">
    <span>{message}</span>
    {retry && <button type="button" onClick={retry} data-pickup-action="reload">{t('Презареди', 'Reload', 'Обновить')}</button>}
  </div>;
}

export function Loading({ t }) {
  return <p role="status" className="pk-help">{t('Зареждане…', 'Loading…', 'Загрузка…')}</p>;
}
