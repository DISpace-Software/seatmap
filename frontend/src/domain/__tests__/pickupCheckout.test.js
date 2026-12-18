import test from "node:test";
import assert from "node:assert/strict";
import { contactProblem, requestBody } from "../../components/pickup/model.js";

const guest = { guestName: " Гост ", phone: "+359\u00a000.000.0000", note: "" };
const catalog = { date: "2026-12-18", discountPercent: 15, emailConfirmationEnabled: true };
const lines = [{ key: "menu:1", quantity: 1, priceMinor: 350 }];

test("name and phone are required even when requesting confirmation by email", () => {
  const withMail = { ...guest, email: "guest@example.test" };
  assert.equal(contactProblem(withMail, catalog), "");
  assert.equal(contactProblem({ ...withMail, guestName: "  " }, catalog), "invalidName");
  for (const phone of ["", "123", "1234567890123456", "+359+000000", "1234567x"]) {
    assert.equal(contactProblem({ ...withMail, phone }, catalog), "invalidPhone");
  }
});

test("a single optional email requires an enabled transport and fits the server limits", () => {
  const max = "a".repeat(64) + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(61);
  assert.equal(max.length, 254);
  for (const email of ["", "   ", max, " Guest+1@example.test "]) {
    assert.equal(contactProblem({ ...guest, email }, catalog), "");
  }
  for (const email of [max + "e", "a@invalid", "a..b@example.test", "a@b..test", "a@example.test,b@example.test",
    "Guest <a@example.test>", "a@example.test\nb@example.test", "a".repeat(65) + "@example.test"]) {
    assert.equal(contactProblem({ ...guest, email }, catalog), "invalidEmail");
  }
  for (const emailConfirmationEnabled of [false, undefined, "true"]) {
    assert.equal(contactProblem({ ...guest, email: max }, { ...catalog, emailConfirmationEnabled }), "emailUnavailable");
  }
});

test("only an explicit email opts into the current language, leaving earlier request bodies unchanged", () => {
  const quote = requestBody(lines, catalog, "12:45", guest, "bg");
  assert.equal(quote.totalMinor, 297);
  assert.equal(quote.phone, "+35900.000.0000");
  assert.ok(!("email" in quote || "language" in quote));
  for (const language of ["bg", "en", "ru"]) {
    const mail = requestBody(lines, catalog, "12:45", { ...guest, email: " Guest+1@example.test " }, language);
    assert.deepEqual(mail, { ...quote, requestId: mail.requestId, email: "Guest+1@example.test", language });
    assert.notEqual(mail.requestId, quote.requestId);
  }
});
