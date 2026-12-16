import React from "react";
import { adminLocalText } from "../../i18n/adminText.js";

// A failed import must leave the rest of the shift screen and navigation usable.
export default class AdminSection extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { language, children } = this.props;
    if (this.state.failed) {
      return (
        <div className="p-6" role="alert">
          <p>{adminLocalText(language,
            "Разделът не се отвори. Запазете промените в другите раздели и презаредете страницата.",
            "Could not open this section. Save changes in other sections before reloading the page.",
            "Не удалось открыть раздел. Сохраните изменения в других разделах перед обновлением страницы.")}</p>
          <button type="button" className="ghost-button mt-4 rounded-xl px-4 py-2" onClick={() => window.location.reload()}>
            {adminLocalText(language, "Презареди страницата", "Reload page", "Обновить страницу")}
          </button>
        </div>
      );
    }
    return (
      <React.Suspense fallback={<p role="status" className="p-6">{adminLocalText(language, "Зареждане…", "Loading…", "Загрузка…")}</p>}>
        {children}
      </React.Suspense>
    );
  }
}
