import { tr } from "./i18n/messages.js";
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./workspace.css";
class Boundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <main className="recovery">
        <h1>{tr("Не удалось открыть Workspace")}</h1>
        <p>{tr("Локальные данные сохранены. Попробуйте обновить страницу.")}</p>
        <button onClick={() => location.reload()}>{tr("Обновить")}</button>
        <pre>{tr(this.state.error.message)}</pre>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </React.StrictMode>,
);
