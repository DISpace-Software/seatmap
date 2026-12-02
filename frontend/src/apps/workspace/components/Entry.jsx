import React, { useEffect, useState } from "react";
import { restaurants } from "../data/seed.js";
import { tr } from "../i18n/messages.js";

// This screen demonstrates invitation acceptance. It collects no credentials
// and intentionally makes no claim to authenticate or authorize real employees.
export function Entry({ memberships, onEnter, language, changeLanguage }) {
  const [invitation, setInvitation] = useState(null);
  useEffect(() => {
    document.title = "Briganta · " + tr("Вход в команду");
  }, [language]);
  const restaurant = restaurants.find((item) => item.id === invitation?.tenant);
  return (
    <main className="briganta-entry">
      <section className="entry-card">
        <header>
          <strong className="entry-brand">
            briganta<span>●</span>
          </strong>
          <select
            aria-label={tr("Язык интерфейса")}
            value={language}
            onChange={(event) => changeLanguage(event.target.value)}
          >
            <option value="bg">Български</option>
            <option value="en">English</option>
            <option value="ru">Русский</option>
          </select>
        </header>
        <p className="entry-eyebrow">{tr("Задачи · Смены · Команда")}</p>
        <h1>{tr(invitation ? "Ваша команда ждёт вас" : "Вход в команду")}</h1>
        {invitation ? (
          <>
            <p>{tr("Ресторан и права уже назначены руководителем.")}</p>
            <dl className="invitation-facts">
              <div>
                <dt>{tr("Ресторан")}</dt>
                <dd>{restaurant.name}</dd>
              </div>
              <div>
                <dt>{tr("Сотрудник")}</dt>
                <dd>{invitation.name}</dd>
              </div>
              <div>
                <dt>{tr("Роль")}</dt>
                <dd>{tr(invitation.label)}</dd>
              </div>
            </dl>
            <button
              className="entry-primary"
              onClick={() => onEnter(invitation.id)}
            >
              {tr("Принять демоприглашение")}
            </button>
            <button className="entry-back" onClick={() => setInvitation(null)}>
              {tr("Назад")}
            </button>
          </>
        ) : (
          <>
            <p>
              {tr(
                "Откройте персональное приглашение от руководителя. Ресторан и доступ будут определены автоматически.",
              )}
            </p>
            <aside className="entry-help">
              {tr(
                "Нет приглашения? Обратитесь к управляющему вашего ресторана.",
              )}
            </aside>
            <details className="demo-scenarios">
              <summary>{tr("Проверить демосценарий")}</summary>
              <p>
                {tr(
                  "Только локальный прототип. Эти профили вымышлены; это не авторизация.",
                )}
              </p>
              <div className="entry-scenarios">
                {memberships.map((item) => (
                  <button key={item.id} onClick={() => setInvitation(item)}>
                    <strong>
                      {item.name} · {tr(item.label)}
                    </strong>
                    <span>
                      {restaurants.find((r) => r.id === item.tenant).name}
                    </span>
                  </button>
                ))}
              </div>
            </details>
          </>
        )}
        <footer>{tr("Локальная демоверсия")} · SeatMap ecosystem</footer>
      </section>
    </main>
  );
}
