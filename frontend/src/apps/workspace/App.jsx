import { Training } from "./components/Training.jsx";
import { Chat } from "./components/Chat.jsx";
import { Brand } from "./components/Brand.jsx";
import { Entry } from "./components/Entry.jsx";
import {
  demoMemberships,
  resolveDemoMembership,
} from "./data/demoMemberships.js";
import { activityText } from "./i18n/activityText.js";
import { demoText } from "./i18n/demoText.js";
import { tr, locale, getLanguage, setLanguage } from "./i18n/messages.js";
import { Timekeeping } from "./components/Timekeeping.jsx";
import { Schedule } from "./components/Schedule.jsx";
import React, { useEffect, useState } from "react";
import { orderTotal } from "./domain/orderTotal.js";
import { workspaceService } from "./runtime.js";
import { restaurants, localDate } from "./data/seed.js";
import {
  Icon,
  Button,
  Badge,
  Drawer,
  Field,
  Form,
  Section,
} from "./components/ui.jsx";
import { Tasks, TaskDetail, NewTask } from "./components/Tasks.jsx";
import {
  Purchasing,
  NewOrder,
  OrderDetail,
  Finance,
  InvoiceDetail,
} from "./components/Purchasing.jsx";
import {
  Today,
  Stock,
  Team,
  Documents,
  DocumentForm,
  Equipment,
  Events,
  Reports,
} from "./components/Operations.jsx";
const navigation = [
  ["chat", "message", "Чат", "Команда, обсуждения и рабочие вопросы"],
  ["today", "home", "Сегодня", "Обзор рабочего дня"],
  ["training", "doc", "Обучение", "Программы, материалы и прогресс команды"],
  ["tasks", "board", "Задачи", "Исполнители, сроки и этапы"],
  ["purchasing", "cart", "Закупки", "От заявки до принятой поставки"],
  ["stock", "box", "Склад", "Остатки и движения продуктов"],
  ["finance", "wallet", "Финансы", "Счета, согласования и учёт оплат"],
  ["schedule", "calendar", "График", "Смены, доступность и нагрузка"],
  [
    "timekeeping",
    "wallet",
    "Часы и начисления",
    "Фактическая работа и расчёт за месяц",
  ],
  ["team", "team", "Команда", "Люди, смены и передача дел"],
  ["documents", "doc", "Документы", "Инструкции, файлы и версии"],
  ["equipment", "tool", "Оборудование", "Сервис и заявки на ремонт"],
  ["events", "calendar", "Мероприятия", "План, бюджет и задачи"],
  ["reports", "chart", "Отчёты", "Показатели и история действий"],
];
const staffPages = [
  "chat",
  "today",
  "tasks",
  "training",
  "schedule",
  "timekeeping",
  "team",
  "documents",
  "equipment",
];
function download(data, name, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function App() {
  const [membership, setMembership] = useState(() => {
    try {
      return resolveDemoMembership(
        sessionStorage.getItem("briganta.demo.membership"),
      );
    } catch {
      return null;
    }
  });
  const enter = (id) => {
    const next = resolveDemoMembership(id);
    if (!next) return;
    try {
      sessionStorage.setItem("briganta.demo.membership", next.id);
    } catch {
      /* Memory-only preview session. */
    }
    setMembership(next);
  };
  const leave = () => {
    try {
      sessionStorage.removeItem("briganta.demo.membership");
    } catch {
      /* Memory-only preview session. */
    }
    setMembership(null);
  };
  const [language, updateLanguage] = useState(getLanguage);
  const changeLanguage = (next) => {
    setLanguage(next);
    updateLanguage(next);
  };
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  if (!membership)
    return (
      <Entry
        memberships={demoMemberships}
        onEnter={enter}
        language={language}
        changeLanguage={changeLanguage}
      />
    );
  return (
    <Workspace
      key={membership.id}
      tenant={membership.tenant}
      membership={membership}
      onLeave={leave}
      language={language}
      changeLanguage={changeLanguage}
    />
  );
}
function Workspace({ tenant, membership, onLeave, language, changeLanguage }) {
  const [state, setState] = useState(() => {
    try {
      return workspaceService.load(tenant);
    } catch {
      return null;
    }
  });
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [page, setPage] = useState("today");
  const [chatWindow, setChatWindow] = useState(false);
  const role = membership.role;
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [message, setMessage] = useState(null);
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("seatmap-workspace-theme") !== "light";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("seatmap-workspace-theme", dark ? "dark" : "light");
    } catch {
      /* Theme remains usable when browser storage is unavailable. */
    }
  }, [dark]);
  const actor = {
    name:
      state?.people.find((person) => person.id === membership.personId)?.name ??
      membership.name,
    personId: membership.personId,
    role: role === "owner" ? "manager" : role,
    isOwner: role === "owner",
  };
  const restaurant = restaurants.find((x) => x.id === tenant);
  useEffect(() => {
    document.title = `${restaurant.name} · EKIPO`;
  }, [restaurant.name]);
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timeout);
  }, [message]);
  function dispatch(type, payload) {
    try {
      const next = workspaceService.dispatch(state, { type, payload }, actor);
      setState(next);
      setMessage({ activity: next.activity[0] });
      return true;
    } catch (error) {
      setMessage({ error: true, text: error.message });
      return false;
    }
  }
  const open = (type, id = null, defaults = {}) =>
    setDrawer({ type, id, defaults });
  const close = () => setDrawer(null);
  const navigate = (key) => {
    if (
      scheduleDirty &&
      !window.confirm(tr("Отменить неопубликованный черновик графика?"))
    )
      return false;
    setScheduleDirty(false);
    setPage(key);
    setQuery("");
    close();
    return true;
  };
  if (!state)
    return (
      <main className="recovery">
        <h1>{tr("Не удалось прочитать локальные данные")}</h1>
        <p>
          {tr("Демонстрационные данные повреждены. Production не затронут.")}
        </p>
        <Button
          onClick={() =>
            download(
              workspaceService.readRaw(tenant) || "",
              `${tenant}-recovery.txt`,
              "text/plain",
            )
          }
        >
          {tr("Скачать исходные данные")}
        </Button>
        <Button
          onClick={() => {
            if (
              window.confirm(
                tr("Сбросить локальные демоданные этого ресторана?"),
              )
            )
              setState(workspaceService.reset(tenant));
          }}
        >
          {tr("Сбросить демо")}
        </Button>
      </main>
    );
  const current = navigation.find((x) => x[0] === page);
  const common = {
    state,
    actor,
    open,
    dispatch,
    query,
    navigate,
    setScheduleDirty,
  };
  const titles = {
    navigation: "Разделы",
    task: "Карточка задачи",
    newTask: "Новая задача",
    newOrder: "Заявка на закупку",
    order: "Заказ поставщику",
    invoice: "Счёт и платежи",
    newInvoice: "Новый счёт",
    handover: "Передача смены",
    shift: "Расписание сотрудника",
    writeoff: "Списание продуктов",
    document: "Документ",
    newDocument: "Добавить документ",
    version: "Новая версия документа",
    issue: "Заявка на ремонт",
    newEvent: "Новое мероприятие",
    template: "Чек-листы смены",
    settings: "О локальной версии",
  };
  const task = state.tasks.find((x) => x.id === drawer?.id);
  const order = state.orders.find((x) => x.id === drawer?.id);
  const invoice = state.invoices.find((x) => x.id === drawer?.id);
  const doc = state.documents.find((x) => x.id === drawer?.id);
  const primary = {
    tasks: ["Новая задача", "newTask"],
    purchasing: ["Новая закупка", "newOrder"],
    documents: ["Добавить документ", "newDocument"],
    events: ["Новое мероприятие", "newEvent"],
  };
  return (
    <div className={`workspace ${dark ? "dark" : ""} page-${page}`}>
      <aside className="sidebar">
        <a
          href="#today"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate("today");
          }}
        >
          <Brand />
        </a>
        <div className="restaurant-select">
          <div className="restaurant-avatar">{tr(restaurant.initials)}</div>
          <strong>{restaurant.name}</strong>
        </div>
        <div className="nav-label">{tr("РАБОЧЕЕ ПРОСТРАНСТВО")}</div>
        <label className="mobile-section-select">
          {tr("Раздел")}
          <select value={page} onChange={(e) => navigate(e.target.value)}>
            {navigation
              .filter(
                ([key]) =>
                  ["manager", "owner"].includes(role) ||
                  staffPages.includes(key),
              )
              .map(([key, , label]) => (
                <option value={key} key={key}>
                  {tr(label)}
                </option>
              ))}
          </select>
        </label>
        <nav aria-label={tr("Разделы EKIPO")}>
          {navigation
            .filter(
              ([key]) =>
                ["manager", "owner"].includes(role) || staffPages.includes(key),
            )
            .map(([key, icon, label]) => (
              <button
                key={key}
                className={page === key ? "active" : ""}
                aria-current={page === key ? "page" : undefined}
                onClick={() => navigate(key)}
              >
                <Icon name={icon} />
                <span>{tr(label)}</span>
                {key === "tasks" && (
                  <b>
                    {
                      state.tasks.filter(
                        (t) =>
                          t.status !== "done" &&
                          (role === "manager" || t.owner === actor.name),
                      ).length
                    }
                  </b>
                )}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="demo-chip">
            <span /> {tr("Локальная демоверсия")}
          </div>
          <button onClick={() => open("settings")}>
            <Icon name="settings" />
            {tr("Данные и возможности")}
          </button>
          <button
            onClick={() => {
              if (scheduleDirty || drawer) {
                if (
                  !window.confirm(
                    tr("Выйти и закрыть несохранённые изменения?"),
                  )
                )
                  return;
              }
              onLeave();
            }}
          >
            {tr("Выйти")}
          </button>
          <div className="profile">
            <span className="profile-avatar">{tr(actor.name[0])}</span>
            <div>
              <strong>{actor.name}</strong>
              <span>{tr(membership.label)}</span>
            </div>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            EKIPO <Icon name="chevron" size={14} />
            <strong>{tr(current[2])}</strong>
          </div>
          <div className="top-actions">
            <label className="workspace-language">
              <span className="sr-only">{tr("Язык интерфейса")}</span>
              <select
                aria-label={tr("Язык интерфейса")}
                value={language}
                onChange={(event) => changeLanguage(event.target.value)}
              >
                <option value="bg">BG · Български</option>
                <option value="en">EN · English</option>
                <option value="ru">RU · Русский</option>
              </select>
            </label>
            {["tasks", "purchasing", "stock", "finance", "documents"].includes(
              page,
            ) && (
              <label className="search">
                <Icon name="search" size={18} />
                <input
                  aria-label={tr("Поиск в текущем разделе")}
                  placeholder={tr("Поиск в разделе…")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            <button
              className="icon-button"
              aria-label={tr("Переключить тему")}
              onClick={() => setDark(!dark)}
            >
              <Icon name="sun" />
            </button>
            <button
              className="icon-button"
              aria-label={tr("Открыть задачи на проверке")}
              onClick={() => navigate("tasks")}
            >
              <Icon name="bell" />
              <i className="notification-dot" />
            </button>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {new Date().toLocaleDateString(locale(), {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              </div>
              <h1>
                {tr(
                  page === "today" && role === "staff"
                    ? "Моя смена"
                    : current[2],
                )}
              </h1>
              <p>{tr(current[3])}</p>
            </div>
            {["manager", "owner"].includes(role) &&
              !["schedule", "timekeeping", "chat"].includes(page) && (
                <Button
                  variant="primary"
                  icon="plus"
                  onClick={() => open(primary[page]?.[1] || "newTask")}
                >
                  {tr(primary[page]?.[0] || "Создать задачу")}
                </Button>
              )}
          </div>
          <div className="demo-banner">
            <span className="live-dot" />{" "}
            {tr("Демоданные · изменения сохраняются в этом браузере")}
            <span>{tr("Без подключения к production")}</span>
          </div>
          {page === "today" && <Today {...common} />}
          {page === "tasks" && <Tasks {...common} />}
          {page === "training" && <Training {...common} />}
          <div className={page === "chat" ? "chat-full-page" : "chat-floating-window"} hidden={page !== "chat" && !chatWindow}>
            {page !== "chat" && <header className="chat-window-title"><strong><img src="/ekipo/mark.svg" width="24" height="24" alt=""/> EKIPO · {tr("Чат")}</strong><div><button type="button" onClick={()=>navigate("chat")}>{tr("Открыть полностью")} ↗</button><button type="button" aria-label={tr("Свернуть чат")} onClick={()=>setChatWindow(false)}>−</button></div></header>}
            <Chat {...common} visible={page === "chat" || chatWindow} />
          </div>
          {page !== "chat" && !chatWindow && <button className="chat-launcher" aria-label={tr("Открыть чат")} onClick={()=>setChatWindow(true)}><Icon name="message"/><span>{tr("Чат")}</span></button>}
          {page === "purchasing" && <Purchasing {...common} />}
          {page === "stock" && <Stock {...common} />}
          {page === "finance" && <Finance {...common} />}
          {page === "team" && <Team {...common} />}
          {page === "timekeeping" && <Timekeeping {...common} />}
          {page === "schedule" && <Schedule {...common} />}
          {page === "documents" && <Documents {...common} />}
          {page === "equipment" && <Equipment {...common} />}
          {page === "events" && <Events {...common} />}
          {page === "reports" && <Reports {...common} />}
          <footer className="page-footer">
            EKIPO <span></span>
          </footer>
        </main>
      </div>
      <nav className="mobile-bottom-nav" aria-label={tr("Быстрая навигация")}>
        {navigation
          .filter(([key]) => ["today", "tasks", "chat", "schedule"].includes(key))
          .map(([key, icon, label]) => (
            <button
              key={key}
              aria-current={page === key ? "page" : undefined}
              className={page === key ? "active" : ""}
              onClick={() => navigate(key)}
            >
              <Icon name={icon} />
              <span>{tr(label)}</span>
            </button>
          ))}
        <button
          aria-label={tr("Все разделы")}
          onClick={() => open("navigation")}
        >
          <Icon name="board" />
          <span>{tr("Ещё")}</span>
        </button>
      </nav>
      {message && (
        <div
          className={`toast ${message.error ? "error" : ""}`}
          role={message.error ? "alert" : "status"}
        >
          <Icon name={message.error ? "close" : "check"} />
          {message.activity ? activityText(message.activity) : tr(message.text)}
          <button
            aria-label={tr("Скрыть уведомление")}
            onClick={() => setMessage(null)}
          >
            ×
          </button>
        </div>
      )}
      {drawer && (
        <Drawer
          title={tr(
            drawer.type === "task"
              ? task?.title
              : drawer.type === "order"
                ? order?.number
                : drawer.type === "invoice"
                  ? invoice?.number
                  : drawer.type === "document"
                    ? doc?.name
                    : titles[drawer.type],
          )}
          onClose={close}
        >
          {message && (
            <div
              className={message.error ? "notice error" : "notice"}
              role={message.error ? "alert" : "status"}
            >
              {message.activity
                ? activityText(message.activity)
                : tr(message.text)}
            </div>
          )}
          {drawer.type === "newTask" && (
            <NewTask state={state} dispatch={dispatch} close={close} />
          )}
          {drawer.type === "task" && task && (
            <TaskDetail
              task={task}
              actor={actor}
              dispatch={dispatch}
              people={state.people}
            />
          )}
          {drawer.type === "newOrder" && (
            <NewOrder
              state={state}
              dispatch={dispatch}
              close={close}
              defaults={drawer.defaults}
            />
          )}
          {drawer.type === "order" && order && (
            <OrderDetail
              key={order.id}
              order={order}
              state={state}
              dispatch={dispatch}
              open={open}
            />
          )}
          {drawer.type === "invoice" && invoice && (
            <InvoiceDetail
              key={`${invoice.id}-${invoice.paid}`}
              invoice={invoice}
              state={state}
              dispatch={dispatch}
            />
          )}
          {drawer.type === "newInvoice" && (
            <Form
              submit={tr("Добавить на проверку")}
              onSubmit={(p) => {
                if (dispatch("invoice.create", { ...p, order: drawer.id }))
                  close();
              }}
            >
              <Field label={tr("Номер счёта")} name="number" required />
              <Field
                label={tr("Сумма с доставкой, €")}
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                defaultValue={orderTotal(order)}
              />
              <Field
                label={tr("Срок оплаты")}
                name="due"
                type="date"
                required
                defaultValue={localDate(7)}
              />
              <p className="hint">
                {tr(
                  "В демоверсии один счёт на заказ. При расхождениях потребуется основание согласования.",
                )}
              </p>
            </Form>
          )}
          {drawer.type === "writeoff" && (
            <Form
              submit={tr("Подтвердить списание")}
              onSubmit={(p) => {
                if (dispatch("stock.writeoff", { ...p, product: drawer.id }))
                  close();
              }}
            >
              <p>{state.products.find((p) => p.id === drawer.id).name}</p>
              <Field
                label={tr("Количество")}
                name="qty"
                type="number"
                min="0.01"
                step="0.01"
                required
              />
              <Field
                label={tr("Причина")}
                name="reason"
                required
                placeholder={tr("Например: повреждённая упаковка")}
              />
            </Form>
          )}
          {drawer.type === "handover" && (
            <Form
              onSubmit={(p) => {
                if (dispatch("handover.add", p)) close();
              }}
            >
              <Field label={tr("Что должна знать следующая смена?")}>
                <textarea name="text" rows={6} required />
              </Field>
            </Form>
          )}
          {drawer.type === "shift" && (
            <Form
              onSubmit={(p) => {
                if (dispatch("shift.edit", { ...p, id: drawer.id })) close();
              }}
            >
              <Field
                label={tr("Смена")}
                name="shift"
                required
                defaultValue={
                  state.people.find((p) => p.id === drawer.id).shift
                }
              />
            </Form>
          )}
          {["newDocument", "version"].includes(drawer.type) && (
            <DocumentForm
              document={drawer.type === "version" ? doc : null}
              dispatch={dispatch}
              close={close}
            />
          )}
          {drawer.type === "document" && doc && (
            <>
              <Badge tone="purple">
                {tr(doc.category)} {tr("· версия")} {doc.version}
              </Badge>
              <div className="document-text">{demoText(doc, "text")}</div>
              {doc.file && (
                <Button
                  icon="doc"
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = doc.file;
                    a.download = doc.fileName || "document";
                    a.click();
                  }}
                >
                  {tr("Скачать")} {doc.fileName}
                </Button>
              )}
              <div className="spaced">
                <Button
                  variant="primary"
                  disabled={doc.acks.includes(actor.name)}
                  onClick={() => dispatch("document.ack", { id: doc.id })}
                >
                  {tr(
                    doc.acks.includes(actor.name)
                      ? "Вы ознакомились"
                      : "Подтвердить ознакомление",
                  )}
                </Button>
              </div>
              <p>
                {tr("Ознакомились:")} {tr(doc.acks.join(", ") || "пока никто")}
              </p>
              {role === "manager" && (
                <Button onClick={() => open("version", doc.id)}>
                  {tr("Загрузить новую версию")}
                </Button>
              )}
              {doc.history?.length > 0 && (
                <>
                  <h3>{tr("Предыдущие версии")}</h3>
                  {doc.history.map((h) => (
                    <details key={h.version}>
                      <summary>
                        {tr("Версия")} {h.version}
                      </summary>
                      <p className="document-text">{demoText(h, "text")}</p>
                      {h.file && (
                        <Button
                          onClick={() => {
                            const a = document.createElement("a");
                            a.href = h.file;
                            a.download = h.fileName || "document";
                            a.click();
                          }}
                        >
                          {tr("Скачать файл версии")}
                        </Button>
                      )}
                    </details>
                  ))}
                </>
              )}
            </>
          )}
          {drawer.type === "issue" && (
            <Form
              submit={tr("Создать заявку на ремонт")}
              onSubmit={(p) => {
                if (
                  dispatch("equipment.issue", {
                    ...p,
                    id: drawer.id,
                    due: localDate(),
                  })
                )
                  close();
              }}
            >
              <Field label={tr("Что произошло?")}>
                <textarea name="text" required rows={5} />
              </Field>
              <p className="hint">
                {tr(
                  "Задача будет назначена управляющему. Оборудование получит отметку «Требует внимания».",
                )}
              </p>
            </Form>
          )}
          {drawer.type === "newEvent" && (
            <Form
              submit={tr("Создать мероприятие")}
              onSubmit={(p) => {
                if (dispatch("event.create", p)) close();
              }}
            >
              <Field label={tr("Название")} name="name" required />
              <div className="form-grid">
                <Field
                  label={tr("Дата")}
                  name="date"
                  type="date"
                  required
                  defaultValue={localDate(2)}
                />
                <Field
                  label={tr("Время")}
                  name="time"
                  type="time"
                  required
                  defaultValue="19:00"
                />
                <Field
                  label={tr("Гостей")}
                  name="guests"
                  type="number"
                  min="1"
                  required
                  defaultValue="12"
                />
                <Field
                  label={tr("Бюджет, €")}
                  name="budget"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  defaultValue="0"
                />
                <Field
                  label={tr("Предоплата, €")}
                  name="deposit"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  defaultValue="0"
                />
              </div>
            </Form>
          )}
          {drawer.type === "template" && (
            <Form
              submit={tr("Создать чек-лист")}
              onSubmit={(p) => {
                if (dispatch("template.run", p)) close();
              }}
            >
              <Field label={tr("Шаблон")}>
                <select name="template">
                  <option value="opening">{tr("Открытие ресторана")}</option>
                  <option value="closing">{tr("Закрытие ресторана")}</option>
                </select>
              </Field>
              <Field
                label={tr("Дата смены")}
                name="date"
                type="date"
                required
                defaultValue={localDate()}
              />
              <p className="hint">
                {tr(
                  "Один экземпляр на дату. Автоматический запуск по расписанию потребует серверного планировщика.",
                )}
              </p>
            </Form>
          )}
          {drawer.type === "navigation" && (
            <div className="mobile-all-sections">
              {navigation
                .filter(
                  ([key]) =>
                    ["manager", "owner"].includes(role) ||
                    staffPages.includes(key),
                )
                .map(([key, icon, label]) => (
                  <button
                    key={key}
                    onClick={() => navigate(key)}
                    aria-current={page === key ? "page" : undefined}
                  >
                    <Icon name={icon} />
                    <span>{tr(label)}</span>
                    <Icon name="chevron" />
                  </button>
                ))}
            </div>
          )}
          {drawer.type === "settings" && (
            <>
              <Badge tone="orange">
                {tr("Локальная версия для обсуждения")}
              </Badge>
              <h3>{tr("Что можно проверить")}</h3>
              <p>
                {tr(
                  "Задачи и чек-листы, закупки, частичную приёмку, остатки, счета и учёт оплат, документы и версии, передачу смены, заявки на ремонт и подготовку мероприятий.",
                )}
              </p>
              <h3>{tr("Границы демонстрации")}</h3>
              <p>
                {tr(
                  "Данные хранятся в браузере отдельно для каждого ресторана. Переключение роли — демонстрация интерфейса, не защита доступа. Нет реальных платежей, писем, отправки заказов, многопользовательской синхронизации и интеграций с кассой.",
                )}
              </p>
              <p>
                {tr(
                  "Партии и сроки годности, перемещения между ресторанами, банковские интеграции, автоматические повторения и распознавание накладных — следующие этапы.",
                )}
              </p>
              <Button
                icon="doc"
                onClick={() =>
                  download(
                    JSON.stringify(state, null, 2),
                    `seatmap-${tenant}-demo.json`,
                  )
                }
              >
                {tr("Экспортировать демоданные")}
              </Button>
              <div className="spaced">
                <Button
                  variant="danger"
                  onClick={() => {
                    if (
                      window.confirm(
                        tr("Сбросить только локальные демоданные {0}?", [
                          restaurant.name,
                        ]),
                      )
                    ) {
                      setState(workspaceService.reset(tenant));
                      close();
                    }
                  }}
                >
                  {tr("Сбросить демонстрацию")}
                </Button>
              </div>
            </>
          )}
        </Drawer>
      )}
    </div>
  );
}
