import { demoText } from "../i18n/demoText.js";
import { tr, locale } from "../i18n/messages.js";
import React, { useState } from "react";
import {
  Badge,
  Button,
  Empty,
  Field,
  Form,
  Icon,
  Metric,
  Section,
} from "./ui.jsx";
import { money } from "../i18n/money.js";
import { orderStages } from "../i18n/statusLabels.js";
import { orderTotal } from "../domain/orderTotal.js";
import { localDate } from "../data/seed.js";
export function Purchasing({ state, open, query }) {
  const [tab, setTab] = useState("orders");
  const orders = state.orders.filter((o) =>
    `${o.number} ${state.suppliers.find((s) => s.id === o.supplier)?.name}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <div className="metrics">
        <Metric
          label={tr("Ожидаем поставки")}
          value={
            state.orders.filter((o) =>
              ["ordered", "partial"].includes(o.status),
            ).length
          }
          detail={tr("Включая частичные доставки")}
          icon="box"
        />
        <Metric
          label={tr("Нужно согласовать")}
          value={state.orders.filter((o) => o.status === "draft").length}
          detail={tr("Заявки от команды")}
          icon="check"
        />
        <Metric
          label={tr("Заказано")}
          value={money(
            state.orders
              .filter((o) => o.status !== "draft")
              .reduce((a, o) => a + orderTotal(o), 0),
          )}
          detail={tr("Сумма демозаказов, не расходы")}
          icon="wallet"
        />
      </div>
      <div className="toolbar">
        <div className="segmented">
          <button
            className={tab === "orders" ? "active" : ""}
            onClick={() => setTab("orders")}
          >
            {tr("Заказы и доставки")}
          </button>
          <button
            className={tab === "suppliers" ? "active" : ""}
            onClick={() => setTab("suppliers")}
          >
            {tr("Поставщики")}
          </button>
        </div>
      </div>
      {tab === "orders" ? (
        <Section
          title={tr("Закупки")}
          aside={
            <Badge>
              {orders.length} {tr("заказа")}
            </Badge>
          }
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{tr("Заказ / поставщик")}</th>
                  <th>{tr("Ожидаем")}</th>
                  <th>{tr("Состояние")}</th>
                  <th>{tr("Сумма")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => open("order", o.id)}
                      >
                        {o.number}
                      </button>
                      <small>
                        {state.suppliers.find((s) => s.id === o.supplier)?.name}
                      </small>
                    </td>
                    <td>{o.due}</td>
                    <td>
                      <Badge
                        tone={
                          o.status === "received"
                            ? "green"
                            : o.status === "partial"
                              ? "orange"
                              : "purple"
                        }
                      >
                        {tr(orderStages[o.status])}
                      </Badge>
                    </td>
                    <td className="number">{money(orderTotal(o))}</td>
                    <td>
                      <Button onClick={() => open("order", o.id)} icon="arrow">
                        {tr("Открыть")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!orders.length && <Empty />}
          </div>
        </Section>
      ) : (
        <div className="card-grid">
          {state.suppliers.map((s) => (
            <Section key={s.id} title={tr(s.name)}>
              <p>{demoText(s, "contact")}</p>
              <dl className="definition">
                <dt>{tr("Поставки")}</dt>
                <dd>{demoText(s, "days")}</dd>
                <dt>{tr("Условия")}</dt>
                <dd>{demoText(s, "terms")}</dd>
                <dt>{tr("Минимальный заказ")}</dt>
                <dd>{money(s.minimum)}</dd>
              </dl>
              <Button
                onClick={() => open("newOrder", null, { supplier: s.id })}
              >
                {tr("Создать заявку")}
              </Button>
            </Section>
          ))}
        </div>
      )}
    </>
  );
}
export function NewOrder({ state, dispatch, close, defaults = {} }) {
  const [lines, setLines] = useState([
    {
      product: defaults.product || "p1",
      qty: defaults.qty || 10,
      price: state.products.find((x) => x.id === (defaults.product || "p1"))
        .price,
    },
  ]);
  return (
    <Form
      submit={tr("Создать заявку")}
      onSubmit={(p) => {
        if (dispatch("order.create", { ...p, lines })) close();
      }}
    >
      <Field label={tr("Поставщик")}>
        <select name="supplier" defaultValue={defaults.supplier || "s1"}>
          {state.suppliers.map((x) => (
            <option value={x.id} key={x.id}>
              {demoText(x, "name")}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label={tr("Дата доставки")}
        type="date"
        name="due"
        required
        defaultValue={localDate(1)}
      />
      <h3>{tr("Товары")}</h3>
      {lines.map((l, i) => (
        <div className="purchase-line" key={i}>
          <select
            aria-label={tr("Товар {0}", [i + 1])}
            value={l.product}
            onChange={(e) =>
              setLines(
                lines.map((x, j) =>
                  i === j
                    ? {
                        ...x,
                        product: e.target.value,
                        price: state.products.find(
                          (p) => p.id === e.target.value,
                        ).price,
                      }
                    : x,
                ),
              )
            }
          >
            {state.products.map((p) => (
              <option key={p.id} value={p.id}>
                {demoText(p, "name")} · {tr(p.unit)}
              </option>
            ))}
          </select>
          <Field
            label={tr("Количество")}
            type="number"
            min="0.01"
            step="0.01"
            required
            value={l.qty}
            onChange={(e) =>
              setLines(
                lines.map((x, j) =>
                  i === j ? { ...x, qty: e.target.value } : x,
                ),
              )
            }
          />
          <Field
            label={tr("Цена, €")}
            type="number"
            min="0"
            step="0.01"
            required
            value={l.price}
            onChange={(e) =>
              setLines(
                lines.map((x, j) =>
                  i === j ? { ...x, price: e.target.value } : x,
                ),
              )
            }
          />
          {lines.length > 1 && (
            <Button
              type="button"
              onClick={() => setLines(lines.filter((_, j) => j !== i))}
            >
              {tr("Убрать")}
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        icon="plus"
        onClick={() =>
          setLines([...lines, { product: "p1", qty: 1, price: 3.2 }])
        }
      >
        {tr("Добавить товар")}
      </Button>
      <Field
        label={tr("Стоимость доставки, €")}
        type="number"
        name="delivery"
        min="0"
        step="0.01"
        defaultValue="0"
        required
      />
      <p className="hint">
        {tr(
          "Демонстрационный заказ сохраняется локально. Поставщику ничего не отправляется.",
        )}
      </p>
    </Form>
  );
}
export function OrderDetail({ order, state, dispatch, open }) {
  const [quantities, setQuantities] = useState(
    order.lines.map((l) => l.qty - l.received),
  );
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState(false);
  const supplier = state.suppliers.find((s) => s.id === order.supplier);
  return (
    <>
      <div className="detail-summary">
        <Badge tone="purple">{tr(orderStages[order.status])}</Badge>
        <h3>{demoText(supplier, "name")}</h3>
        <p>
          {tr("Доставка:")} {order.due} · {demoText(supplier, "terms")}
        </p>
      </div>
      <div className="process">
        <span className="complete">{tr("Заявка")}</span>
        <Icon name="chevron" size={14} />
        <span>{tr("Заказ")}</span>
        <Icon name="chevron" size={14} />
        <span>{tr("Приёмка")}</span>
        <Icon name="chevron" size={14} />
        <span>{tr("Счёт")}</span>
      </div>
      {order.lines.map((l, i) => {
        const p = state.products.find((p) => p.id === l.product);
        return (
          <div className="line-item" key={i}>
            <div>
              <strong>{demoText(p, "name")}</strong>
              <small>
                {tr("Заказано")} {l.qty} {tr(p.unit)} {tr("· принято")}{" "}
                {l.received} {tr(p.unit)}
              </small>
            </div>
            <strong>{money(l.qty * l.price)}</strong>
          </div>
        );
      })}
      <div className="line-item">
        <span>{tr("Доставка")}</span>
        <span>{money(order.delivery)}</span>
      </div>
      <div className="total">
        <span>{tr("Итого")}</span>
        <strong>{money(orderTotal(order))}</strong>
      </div>
      {["draft", "approved"].includes(order.status) && (
        <Button
          variant="primary"
          onClick={() => dispatch("order.advance", { id: order.id })}
        >
          {tr(
            order.status === "draft"
              ? "Согласовать заявку"
              : "Отметить заказанным · демо",
          )}
        </Button>
      )}
      {["ordered", "partial"].includes(order.status) && !receipt && (
        <Button
          variant="primary"
          icon="box"
          onClick={() => {
            setQuantities(order.lines.map((l) => l.qty - l.received));
            setReceipt(true);
          }}
        >
          {tr("Принять поставку")}
        </Button>
      )}
      {receipt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (dispatch("order.receive", { id: order.id, quantities, note }))
              setReceipt(false);
          }}
        >
          <h3>{tr("Фактически принято")}</h3>
          {order.lines.map((l, i) => (
            <Field
              key={i}
              label={tr("{0} · осталось {1}", [
                state.products.find((p) => p.id === l.product).name,
                l.qty - l.received,
              ])}
              type="number"
              required
              min="0"
              max={l.qty - l.received}
              step="0.01"
              value={quantities[i]}
              onChange={(e) =>
                setQuantities(
                  quantities.map((n, j) => (i === j ? e.target.value : n)),
                )
              }
            />
          ))}
          <Field label={tr("Расхождения / комментарий")}>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("Обязательно при частичной приёмке")}
            />
          </Field>
          <Button variant="primary" type="submit">
            {tr("Подтвердить приёмку")}
          </Button>
        </form>
      )}
      {["partial", "received"].includes(order.status) && (
        <div className="spaced">
          {state.invoices.some((i) => i.order === order.id) ? (
            <Button
              onClick={() =>
                open(
                  "invoice",
                  state.invoices.find((i) => i.order === order.id).id,
                )
              }
            >
              {tr("Открыть связанный счёт")}
            </Button>
          ) : (
            <Button onClick={() => open("newInvoice", order.id)}>
              {tr("Добавить счёт")}
            </Button>
          )}
        </div>
      )}
      {order.receipts.length > 0 && (
        <>
          <h3>{tr("История поставок")}</h3>
          {order.receipts.map((r) => (
            <div className="comment" key={r.id}>
              <strong>{new Date(r.at).toLocaleString(locale())}</strong>
              <p>{tr(r.note || "Принято без замечаний")}</p>
              <small>
                {r.quantities
                  .map(
                    (q, i) =>
                      `${state.products.find((p) => p.id === order.lines[i].product).name}: ${q}`,
                  )
                  .join(" · ")}
              </small>
            </div>
          ))}
        </>
      )}
    </>
  );
}
export function Finance({ state, open, query }) {
  const pending = state.invoices.filter((i) => i.paid < i.amount);
  return (
    <>
      <div className="metrics">
        <Metric
          label={tr("К оплате")}
          value={money(pending.reduce((a, i) => a + i.amount - i.paid, 0))}
          detail={tr("Остаток по всем демосчетам")}
          icon="wallet"
        />
        <Metric
          label={tr("Просрочено")}
          value={money(
            pending
              .filter((i) => i.due < localDate())
              .reduce((a, i) => a + i.amount - i.paid, 0),
          )}
          detail={tr("Требует внимания управляющего")}
          icon="clock"
          tone="warning"
        />
        <Metric
          label={tr("Учтено оплат")}
          value={money(state.invoices.reduce((a, i) => a + i.paid, 0))}
          detail={tr("Учёт вручную · без отправки денег")}
          icon="check"
        />
      </div>
      <div className="notice">
        <Icon name="wallet" />
        {tr(
          "Локальный финансовый учёт. Кнопка оплаты фиксирует запись, а не банковский перевод.",
        )}
      </div>
      <Section title={tr("Счета поставщиков")}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{tr("Счёт")}</th>
                <th>{tr("Срок")}</th>
                <th>{tr("Состояние")}</th>
                <th>{tr("Сумма / остаток")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.invoices
                .filter((i) =>
                  i.number.toLowerCase().includes(query.toLowerCase()),
                )
                .map((i) => (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.number}</strong>
                      <small>
                        {state.suppliers.find((s) => s.id === i.supplier).name}
                      </small>
                    </td>
                    <td
                      className={
                        i.due < localDate() && i.status !== "paid" ? "late" : ""
                      }
                    >
                      {i.due}
                    </td>
                    <td>
                      <Badge
                        tone={
                          i.status === "paid"
                            ? "green"
                            : i.status === "review"
                              ? "orange"
                              : "purple"
                        }
                      >
                        {tr(
                          i.status === "paid"
                            ? "Оплачен"
                            : i.status === "review"
                              ? "На проверке"
                              : i.paid
                                ? "Частично оплачен"
                                : "К оплате",
                        )}
                      </Badge>
                    </td>
                    <td>
                      <strong>{money(i.amount)}</strong>
                      <small>
                        {tr("Осталось")} {money(i.amount - i.paid)}
                      </small>
                    </td>
                    <td>
                      <Button
                        onClick={() => open("invoice", i.id)}
                        icon="arrow"
                      >
                        {tr("Открыть")}
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
export function InvoiceDetail({ invoice, state, dispatch }) {
  return (
    <>
      <div className="detail-summary">
        <Badge tone={invoice.status === "paid" ? "green" : "orange"}>
          {tr(
            invoice.status === "paid"
              ? "Оплачен"
              : invoice.status === "review"
                ? "На проверке"
                : "Согласован",
          )}
        </Badge>
        <h3>{state.suppliers.find((s) => s.id === invoice.supplier).name}</h3>
        <p>
          {tr("Срок оплаты:")} {invoice.due}
        </p>
        {invoice.order && (
          <p>
            {tr("Заказ:")}{" "}
            {state.orders.find((o) => o.id === invoice.order).number}
          </p>
        )}
      </div>
      <div className="total">
        <span>{tr("Осталось оплатить")}</span>
        <strong>{money(invoice.amount - invoice.paid)}</strong>
      </div>
      {invoice.status === "review" && (
        <Form
          submit={tr("Согласовать счёт")}
          onSubmit={(p) =>
            dispatch("invoice.approve", { ...p, id: invoice.id })
          }
        >
          <Field label={tr("Основание при расхождении с поставкой")}>
            <textarea
              name="reason"
              placeholder={tr("Проверьте количество, цену и доставку")}
            />
          </Field>
        </Form>
      )}
      {invoice.status === "approved" && (
        <Form
          submit={tr("Учесть оплату · демо")}
          onSubmit={(p) => dispatch("invoice.pay", { ...p, id: invoice.id })}
        >
          <Field
            label={tr("Сумма платежа, €")}
            name="amount"
            type="number"
            required
            min="0.01"
            step="0.01"
            max={invoice.amount - invoice.paid}
            defaultValue={invoice.amount - invoice.paid}
          />
          <Field
            label={tr("Подтверждение / номер операции")}
            name="reference"
            required
            placeholder={tr("Например: платёжное поручение DEMO-12")}
          />
          <p className="hint">
            {tr(
              "Деньги не отправляются. Это запись о платеже в локальной демонстрации.",
            )}
          </p>
        </Form>
      )}
      <h3>{tr("История оплат")}</h3>
      {invoice.payments.length ? (
        invoice.payments.map((p, i) => (
          <div className="line-item" key={i}>
            <div>
              <strong>{demoText(p, "reference")}</strong>
              <small>{new Date(p.at).toLocaleString(locale())}</small>
            </div>
            <strong>{money(p.amount)}</strong>
          </div>
        ))
      ) : (
        <Empty>{tr("Платежей ещё нет.")}</Empty>
      )}
    </>
  );
}
