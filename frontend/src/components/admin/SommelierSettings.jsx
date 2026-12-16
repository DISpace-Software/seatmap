import { Component, lazy, Suspense, useState } from 'react';

const Workspace = lazy(() => import('./sommelier/SommelierWorkspace.jsx'));

class SommelierBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert" className="mt-4">{this.props.error}</p> : this.props.children;
  }
}

export default function SommelierSettings({ language, adminFetch, menuItems, onAddWine }) {
  const [opened, setOpened] = useState(false);
  const title = { bg: 'Онлайн сомелиер', en: 'Online sommelier', ru: 'Онлайн-сомелье' }[language];
  const loading = { bg: 'Зареждане…', en: 'Loading…', ru: 'Загрузка…' }[language];
  const error = {
    bg: 'Сомелиерът не се зареди. Презаредете страницата.',
    en: 'The sommelier could not load. Reload the page.',
    ru: 'Не удалось открыть сомелье. Перезагрузите страницу.',
  }[language];

  return <details className="mb-6 min-w-0 rounded-2xl border border-[#c9a56a]/35 p-3 sm:p-5"
    onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary className="cursor-pointer rounded-xl py-1 font-semibold">
      <svg className="mx-1 inline-block h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 2h10l1 6a6 6 0 1 1-12 0l1-6ZM12 14v8M8 22h8M6 8q3-2 6 0t6 0" />
      </svg> {title}
    </summary>
    {opened && <SommelierBoundary error={error}>
      <Suspense fallback={<p role="status">{loading}</p>}>
        <Workspace adminFetch={adminFetch} language={language} menuItems={menuItems} onAddWine={onAddWine} />
      </Suspense>
    </SommelierBoundary>}
  </details>;
}
