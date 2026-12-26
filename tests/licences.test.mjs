/**
 * Banc du paiement et des licences : vraies Functions, vraie base SQLite au
 * schéma du dépôt, faux Stripe et faux Resend. Aucun appel réseau.
 *   node --test tests/licences.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { onRequestPost as webhook } from "../functions/api/stripe/webhook.js";
import { onRequestPost as validate } from "../functions/api/license/validate.js";
import { onRequestPost as resend } from "../functions/api/license/resend.js";
import { onRequestPost as macs } from "../functions/api/license/devices.js";
import { onRequestPost as macsRequest } from "../functions/api/license/devices/request.js";
import { onRequestGet as portalOpen } from "../functions/api/stripe/portal.js";
import { signPortalToken, signToken } from "../functions/api/stripe/_portal-token.js";
import { onRequestPost as checkout } from "../functions/api/stripe/checkout.js";
import { onRequestPost as portalRequest } from "../functions/api/stripe/portal/request.js";
import { generateLicenseKey } from "../functions/api/license/_crypto.js";
import { _resetRate } from "../functions/api/_ratelimit.js";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const SECRET = "whsec_factice";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

const latence = () => new Promise((ok) => setTimeout(ok, 1)); // D1 est distant

function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => (await latence(), db.prepare(sql).get(...args) ?? null),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => (await latence(), { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql) => stmt(sql), raw: db };
}

function bench({ resend = () => 200, stripe = () => ({ data: [] }) } = {}) {
  _resetRate();
  const mails = [];
  const seen = new Set();
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    calls.push(url);
    if (url.startsWith("https://api.resend.com")) {
      const status = resend(mails.length);
      if (status !== 200) return new Response("{}", { status });
      const id = init.headers["Idempotency-Key"];
      if (id && seen.has(id)) return Response.json({ id: "rejoue" });
      if (id) seen.add(id);
      mails.push(JSON.parse(init.body));
      return Response.json({ id: "m" });
    }
    const r = stripe(url);
    return r instanceof Response ? r : Response.json(r);
  };
  const env = {
    DB: d1(),
    STRIPE_WEBHOOK_SECRET: SECRET,
    STRIPE_SECRET_KEY: "sk_factice",
    STRIPE_PRICE_MONTHLY: "price_m",
    STRIPE_PRICE_LIFETIME: "price_l",
    PORTAL_TOKEN_SECRET: "0".repeat(64),
    RESEND_API_KEY: "re_factice",
    LICENSE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
    LICENSE_PUBLIC_KEY: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  };
  const pending = [];
  const ctx = (request) => ({ request, env, waitUntil: (p) => pending.push(p) });
  const post = async (fn, body, headers = {}) => {
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    const res = await fn(ctx(new Request("https://notchia.app/x", { method: "POST", body: raw, headers })));
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const event = (type, object, id = "evt_" + type, sign = signature) => {
    const raw = JSON.stringify({ id, type, data: { object } });
    return post(webhook, raw, { "Stripe-Signature": sign(raw) });
  };
  const row = () => env.DB.raw.prepare("SELECT * FROM licenses").get();
  const flush = () => Promise.all(pending.splice(0));
  return { env, mails, calls, post, event, row, flush, ctx };
}
const hmac = (t, raw, s = SECRET) => createHmac("sha256", s).update(`${t}.${raw}`).digest("hex");
const signature = (raw) => `t=${now()},v1=${hmac(now(), raw)}`;
const session = (plan, extra = {}) => ({
  id: "cs_1", created: now(), payment_status: "paid", metadata: { plan, lang: "fr" },
  customer_details: { email: "Client@example.invalid" }, customer: "cus_1",
  subscription: plan === "monthly" ? "sub_1" : null, ...extra,
});
const keyIn = (mail) => mail.html.match(/nia_live_[\w-]+\.[\w-]+/)[0];
const payloadOf = (key) => JSON.parse(Buffer.from(key.slice(9).split(".")[0], "base64url"));

test("achat à vie : une licence, un email, clé valide", async () => {
  const b = bench();
  assert.equal((await b.event("checkout.session.completed", session("lifetime"))).status, 200);
  assert.equal(b.mails.length, 1);
  const r = await b.post(validate, { key: keyIn(b.mails[0]), device_id: "mac-1" });
  assert.equal(r.body.valid, true);
});

test("signature : fausse, périmée, puis double pendant une rotation de secret", async () => {
  const b = bench();
  const s = session("lifetime");
  assert.equal((await b.event("checkout.session.completed", s, "e1", (r) => `t=${now()},v1=${hmac(now(), r, "autre")}`)).status, 400);
  assert.equal((await b.event("checkout.session.completed", s, "e1", (r) => `t=${now() - 900},v1=${hmac(now() - 900, r)}`)).status, 400);
  assert.equal(b.row(), undefined);
  const deux = (r) => `t=${now()},v1=${hmac(now(), r)},v1=${hmac(now(), r, "nouveau")}`;
  assert.equal((await b.event("checkout.session.completed", s, "e1", deux)).status, 200);
});

test("rejeu du même événement : ni doublon ni second email", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("lifetime"));
  await b.event("checkout.session.completed", session("lifetime"));
  await b.event("checkout.session.completed", session("lifetime"), "evt_autre");
  assert.equal(b.env.DB.raw.prepare("SELECT count(*) n FROM licenses").get().n, 1);
  assert.equal(b.mails.length, 1);
});

test("email en panne : Stripe réessaie et la clé finit par partir", async () => {
  let panne = true;
  const b = bench({ resend: () => (panne ? 500 : 200) });
  assert.equal((await b.event("checkout.session.completed", session("lifetime"))).status, 500);
  panne = false;
  assert.equal((await b.event("checkout.session.completed", session("lifetime"))).status, 200);
  assert.equal(b.mails.length, 1);
});

test("paiement différé : pas de licence avant l'encaissement", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("lifetime", { payment_status: "unpaid" }));
  assert.equal(b.row(), undefined);
  await b.event("checkout.session.async_payment_succeeded", session("lifetime"));
  assert.equal(b.mails.length, 1);
});

test("échec de prélèvement : l'événement passe et la licence reste active", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("monthly"));
  assert.equal((await b.event("invoice.payment_failed", { parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { lang: "fr" } } } })).status, 200);
  assert.equal((await b.post(validate, { key: keyIn(b.mails[0]), device_id: "m" })).body.valid, true);
});

for (const [nom, lien] of [
  ["ancienne API", { subscription: "sub_1" }],
  ["API 2026-03-25.dahlia, celle du webhook", { parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { lang: "de" } } } }],
]) {
  test(`renouvellement (${nom}) : nouvelle clé utilisable, même licence, même Mac`, async () => {
    const b = bench();
    const debut = now() - 32 * DAY;
    await b.event("checkout.session.completed", session("monthly", { created: debut }));
    const fin = now() + 28 * DAY;
    await b.event("invoice.payment_succeeded", {
      id: "in_2", billing_reason: "subscription_cycle", ...lien, lines: { data: [{ period: { end: fin } }] },
    });
    assert.equal(b.mails.length, 2, "la nouvelle clé doit partir par email");
    const k2 = keyIn(b.mails[1]);
    assert.ok(payloadOf(k2).exp >= fin);
    assert.equal(payloadOf(k2).jti, payloadOf(keyIn(b.mails[0])).jti);
    const r = await b.post(validate, { key: k2, device_id: "mac-1" });
    assert.equal(r.body.valid, true);
    assert.equal((await b.post(validate, { key: k2, device_id: "mac-2" })).body.reason, "device_limit");
    await b.event("customer.subscription.deleted", { id: "sub_1" });
    assert.equal((await b.post(validate, { key: k2 })).body.reason, "status_cancelled");
  });
}

test("facture livrée en retard : ne réactive pas une licence résiliée", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("monthly"));
  await b.event("customer.subscription.deleted", { id: "sub_1" });
  await b.event("invoice.payment_succeeded", { id: "in_1", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { lang: "fr" } } }, billing_reason: "subscription_cycle" });
  assert.equal(b.row().status, "cancelled");
  assert.equal(b.mails.length, 1);
});

const refund = { id: "ch_1", amount: 2499, amount_refunded: 2499, refunded: true, payment_intent: "pi_1" };
test("remboursement : total révoque, partiel non, panne de Stripe réessayée", async () => {
  let panne = true;
  const b = bench({ stripe: () => (panne ? new Response("{}", { status: 503 }) : { data: [{ id: "cs_1" }] }) });
  await b.event("checkout.session.completed", session("lifetime"));
  assert.equal((await b.event("charge.refunded", { ...refund, refunded: false, amount_refunded: 500 }, "e0")).status, 200);
  assert.equal(b.row().status, "active");
  assert.equal((await b.event("charge.refunded", refund)).status, 500);
  panne = false;
  assert.equal((await b.event("charge.refunded", refund)).status, 200);
  assert.equal((await b.post(validate, { key: keyIn(b.mails[0]) })).body.reason, "status_refunded");
});

test("litige perdu : la licence est révoquée ; gagné : non", async () => {
  const b = bench({ stripe: () => ({ data: [{ id: "cs_1" }] }) });
  await b.event("checkout.session.completed", session("lifetime"));
  await b.event("charge.dispute.closed", { id: "dp_1", status: "won", payment_intent: "pi_1" }, "e1");
  assert.equal(b.row().status, "active");
  await b.event("charge.dispute.closed", { id: "dp_1", status: "lost", payment_intent: "pi_1" }, "e2");
  assert.equal(b.row().status, "refunded");
});

test("quota de Mac tenu même avec des activations simultanées", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("lifetime"));
  const key = keyIn(b.mails[0]);
  const rs = await Promise.all(["a", "b", "c", "d"].map((device_id) => b.post(validate, { key, device_id })));
  assert.equal(rs.filter((r) => r.body.valid).length, 2);
  assert.equal(JSON.parse(b.row().activation_log).length, 2);
});

test("entrées mal typées : 400, jamais une exception", async () => {
  const b = bench();
  for (const [fn, body] of [[validate, { key: 5 }], [checkout, { plan: 5 }], [portalRequest, { email: {} }], [validate, "null"]]) {
    assert.equal((await b.post(fn, body)).status, 400);
  }
});

test("checkout : le détail d'une erreur Stripe ne sort pas", async () => {
  const b = bench({ stripe: () => Response.json({ error: { message: "Invalid API Key provided: sk_li***" } }, { status: 401 }) });
  const r = await b.post(checkout, { plan: "monthly" });
  assert.equal(r.status, 502);
  assert.doesNotMatch(r.body.error, /API Key/);
});

test("portail : limité par adresse, réponse sans attendre Stripe", async () => {
  const b = bench({ stripe: () => ({ data: [{ id: "cus_1" }] }) });
  const statuts = [];
  for (let i = 0; i < 12; i++) statuts.push((await b.post(portalRequest, { email: "victime@example.invalid" }, { "CF-Connecting-IP": "192.0.2." + i })).status);
  await b.flush();
  assert.ok(b.mails.length <= 3, `${b.mails.length} emails envoyés à la même personne`);
  assert.equal(statuts.at(-1), 429);
  let debloque;
  const lent = bench({ stripe: () => ({ data: [] }) });
  const f = globalThis.fetch;
  globalThis.fetch = (...a) => new Promise((ok) => { debloque = () => ok(f(...a)); });
  const course = await Promise.race([lent.post(portalRequest, { email: "x@example.invalid" }), new Promise((ok) => setTimeout(ok, 300, "attend"))]);
  debloque?.();
  assert.notEqual(course, "attend", "le temps de réponse trahit l'existence du compte");
});

test("clé perdue : renvoyée à l'adresse d'achat, renouvelée, sans révéler les comptes", async () => {
  const b = bench();
  await b.event("checkout.session.completed", session("monthly", { created: now() - 20 * DAY }));
  await b.event("invoice.payment_succeeded", { id: "in_1", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { lang: "fr" } } }, billing_reason: "subscription_create", lines: { data: [{ period: { end: now() + 40 * DAY } }] } });
  const connu = await b.post(resend, { email: "client@example.invalid", lang: "de" });
  const inconnu = await b.post(resend, { email: "personne@example.invalid" });
  assert.deepEqual(connu, inconnu);
  await b.flush();
  assert.equal(b.mails.length, 2);
  assert.deepEqual(b.mails[1].to, ["Client@example.invalid"]);
  assert.equal((await b.post(validate, { key: keyIn(b.mails[1]) })).body.valid, true);
  assert.ok(payloadOf(keyIn(b.mails[1])).exp > now() + 39 * DAY);
  await b.event("customer.subscription.deleted", { id: "sub_1" });
  await b.post(resend, { email: "client@example.invalid" });
  await b.flush();
  assert.equal(b.mails.length, 2, "rien pour une licence résiliée");
  await b.post(resend, { email: "client@example.invalid" });
  assert.equal((await b.post(resend, { email: "client@example.invalid" })).status, 429);
});

/** Abonné dont la première clé est périmée depuis plusieurs jours. */
async function abonnePerime() {
  const b = bench();
  await b.event("checkout.session.completed", session("monthly", { created: now() - 40 * DAY }));
  const key = keyIn(b.mails[0]);
  assert.ok(payloadOf(key).exp < now());
  const renouveler = () => b.event("invoice.payment_succeeded", {
    id: "in_2", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { lang: "fr" } } }, billing_reason: "subscription_cycle", lines: { data: [{ period: { end: now() + 20 * DAY } }] },
  });
  return { b, key, renouveler, valider: async (k = key, device_id = "mac-1") => (await b.post(validate, { key: k, device_id })).body };
}

test("clé d'origine périmée, abonnement renouvelé : acceptée, échéance en secondes, quota tenu", async () => {
  const { valider, renouveler, b } = await abonnePerime();
  await renouveler();
  const r = await valider();
  assert.equal(r.valid, true);
  assert.equal(r.expires_at, b.row().expires_at);
  assert.ok(Number.isInteger(r.expires_at) && r.expires_at > now() + 19 * DAY && r.expires_at < now() + 30 * DAY);
  assert.equal((await valider(undefined, "mac-2")).reason, "device_limit");
});

test("clé d'origine périmée, non renouvelée : refusée, sans consommer de Mac", async () => {
  const { valider, b } = await abonnePerime();
  assert.deepEqual([(await valider()).valid, (await valider()).reason], [false, "expired"]);
  assert.equal(b.row().active_devices, 0);
  b.env.DB.raw.exec("UPDATE licenses SET expires_at = NULL");
  assert.equal((await valider()).reason, "expired");
  b.env.DB.raw.exec("DELETE FROM licenses");
  assert.equal((await valider()).reason, "expired");
});

test("clé d'origine périmée, renouvelée puis résiliée ou remboursée : refusée", async () => {
  for (const statut of ["cancelled", "refunded"]) {
    const { valider, renouveler, b } = await abonnePerime();
    await renouveler();
    b.env.DB.raw.exec(`UPDATE licenses SET status = '${statut}'`);
    assert.deepEqual([(await valider()).valid, (await valider()).reason], [false, `status_${statut}`]);
  }
});

test("clé périmée falsifiée : refusée même si l'abonnement est renouvelé", async () => {
  const { valider, renouveler, key } = await abonnePerime();
  await renouveler();
  const [, sig] = key.split(".");
  const faux = "nia_live_" + Buffer.from(JSON.stringify({ ...payloadOf(key), max: 9 })).toString("base64url") + "." + sig;
  for (const k of [faux, key.slice(0, -6) + (key.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA")]) {
    assert.deepEqual([(await valider(k)).valid, (await valider(k)).reason], [false, "signature"]);
  }
});

test("clé à vie portant une échéance dépassée : toujours refusée", async () => {
  const b = bench();
  const key = await generateLicenseKey({ sub: "a@example.invalid", plan: "lifetime", iat: 1, jti: "x", max: 2, exp: 2 }, b.env.LICENSE_PRIVATE_KEY);
  assert.equal((await b.post(validate, { key })).body.reason, "expired");
});

test("facture acquittée par l'ancien code : la renvoyer depuis Stripe rattrape l'abonné", async () => {
  const { b, renouveler, valider } = await abonnePerime();
  b.env.DB.raw.exec("INSERT INTO webhook_events VALUES ('evt_invoice.payment_succeeded', 'invoice.payment_succeeded', 1, 1)");
  await renouveler();
  assert.equal((await valider()).valid, true);
  await renouveler();
  assert.equal(b.mails.length, 2, "renvoyée deux fois : un seul email");
});

// ── Retirer un Mac ──────────────────────────────────────────────────────

/** Client avec deux Mac actifs et le jeton reçu par email. */
async function clientMacs(plan = "lifetime", noms = ["ancien", "bureau"]) {
  const b = bench();
  await b.event("checkout.session.completed", session(plan));
  const key = keyIn(b.mails[0]);
  const check = async (device_id) => (await b.post(validate, { key, device_id })).body;
  for (const n of noms) assert.equal((await check(n)).valid, true);
  assert.deepEqual((await b.post(macsRequest, { email: "client@example.invalid", lang: "de" })).body, { ok: true });
  await b.flush();
  const token = b.mails.at(-1).text.match(/account#mac=(\S+)/)[1];
  const call = (extra = {}) => b.post(macs, { token, ...extra });
  const agir = async (action, i) => {
    const l = (await call()).body.licenses[0];
    return call({ action, license: l.id, device: l.devices[i].id });
  };
  const vieillir = (jours) => { // recule tout le journal dans le temps
    const log = JSON.parse(b.row().activation_log);
    for (const e of log) {
      for (const k of ["first_seen", "last_seen", "removed_at"]) if (e[k]) e[k] -= jours * DAY;
      if (e.removals) e.removals = e.removals.map((x) => x - jours * DAY);
    }
    b.env.DB.raw.prepare("UPDATE licenses SET activation_log = ?").run(JSON.stringify(log));
  };
  return { b, key, token, check, call, agir, vieillir };
}

test("Mac remplacé : l'ancien est retiré, coupé, et ne reprend pas la place avant le nouveau", async () => {
  for (const [plan, noms] of [["monthly", ["ancien"]], ["lifetime", ["ancien", "bureau"]]]) {
    const { b, check, agir } = await clientMacs(plan, noms);
    assert.equal((await check("neuf")).reason, "device_limit");
    const r = await agir("remove", 0);
    assert.equal(r.status, 200);
    assert.equal(r.body.licenses[0].removals_left, 1);
    assert.equal((await check("ancien")).reason, "device_limit", "l'ancien se représente en premier");
    assert.equal((await check("neuf")).valid, true);
    assert.equal((await check("ancien")).reason, "device_limit");
    assert.equal(b.row().active_devices, noms.length);
  }
});

test("partage de clé : deux retraits par 30 jours, puis la date du prochain", async () => {
  const { check, agir, call, vieillir } = await clientMacs();
  await agir("remove", 0);
  await check("c");
  await agir("remove", 1);
  await check("d");
  const l = (await call()).body.licenses[0];
  assert.equal(l.removals_left, 0);
  const actif = l.devices.find((d) => !d.removed_at);
  const r = await call({ action: "remove", license: l.id, device: actif.id });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "limit");
  assert.ok(Math.abs(r.body.next - (now() + 30 * DAY)) < 5);
  assert.equal((await check("e")).reason, "device_limit");
  vieillir(31);
  assert.equal((await call({ action: "remove", license: l.id, device: actif.id })).status, 200);
});

test("erreur de Mac : rétabli tant qu'il reste une place, sans effacer le retrait du compte", async () => {
  const { check, agir } = await clientMacs();
  await agir("remove", 0);
  const r = await agir("restore", 0);
  assert.equal(r.status, 200);
  assert.equal(r.body.licenses[0].removals_left, 1);
  assert.equal((await check("ancien")).valid, true);
  await agir("remove", 0);
  await check("neuf");
  const plein = await agir("restore", 0);
  assert.deepEqual([plein.status, plein.body.error], [409, "full"]);
});

test("après 30 jours, un Mac retiré revient de lui-même s'il reste une place", async () => {
  const { check, agir, vieillir } = await clientMacs();
  await agir("remove", 0);
  vieillir(31);
  assert.equal((await check("ancien")).valid, true);
});

test("double clic et retraits simultanés : un seul compté, quota juste", async () => {
  const { b, call } = await clientMacs();
  const l = (await call()).body.licenses[0];
  const ordre = { action: "remove", license: l.id, device: l.devices[0].id };
  const rs = await Promise.all([call(ordre), call(ordre), call({ ...ordre, device: l.devices[1].id })]);
  assert.deepEqual(rs.map((r) => r.status), [200, 200, 200]);
  assert.equal(b.row().active_devices, 0);
  assert.equal((await call()).body.licenses[0].removals_left, 0);
});

test("jeton : faux, périmé, du portail, ou clé de licence à la place : refusés", async () => {
  const { b, token, key } = await clientMacs();
  const S = b.env.PORTAL_TOKEN_SECRET;
  const [p, s] = token.split(".");
  const autre = Buffer.from(JSON.stringify({ mac: "victime@example.invalid", exp: Date.now() + 9e5 })).toString("base64url");
  for (const [t, erreur] of [
    [undefined, "invalid"], [5, "invalid"], [key, "invalid"], [`${p}.${s.slice(0, -2)}xx`, "invalid"], [`${autre}.${s}`, "invalid"],
    [await signPortalToken("cus_1", S), "invalid"], [await signToken({ mac: "client@example.invalid" }, S, -1), "expired"],
  ]) {
    const r = await b.post(macs, { token: t });
    assert.deepEqual([r.status, r.body], [401, { error: erreur }]);
  }
  const portail = await portalOpen({ request: new Request("https://notchia.app/api/stripe/portal?token=" + token), env: b.env });
  assert.match(portail.headers.get("location"), /portal=invalid/);
});

test("un client ne voit ni ne touche la licence d'un autre", async () => {
  const { b, call, check } = await clientMacs();
  const l = (await call()).body.licenses[0];
  const intrus = await signToken({ mac: "intrus@example.invalid" }, b.env.PORTAL_TOKEN_SECRET);
  assert.deepEqual((await b.post(macs, { token: intrus })).body, { licenses: [] });
  const r = await b.post(macs, { token: intrus, action: "remove", license: l.id, device: l.devices[0].id });
  assert.deepEqual([r.status, r.body], [404, { error: "not_found" }]);
  assert.equal((await check("ancien")).valid, true);
});

test("la réponse ne contient ni clé, ni email, ni identifiant réel d'un Mac", async () => {
  const { call, key } = await clientMacs();
  const brut = JSON.stringify((await call()).body);
  for (const secret of [key, "example.invalid", "ancien", "bureau", "cus_1", "cs_1"]) assert.ok(!brut.includes(secret), secret);
});

test("licence résiliée entre-temps : le lien ne montre plus rien", async () => {
  const { b, call } = await clientMacs("monthly", ["ancien"]);
  await b.event("customer.subscription.deleted", { id: "sub_1" });
  assert.deepEqual((await call()).body, { licenses: [] });
});

test("demande de lien : même réponse sans licence, aucun email, débit limité", async () => {
  const b = bench();
  const statuts = [];
  for (let i = 0; i < 5; i++) statuts.push((await b.post(macsRequest, { email: "personne@example.invalid" }, { "CF-Connecting-IP": "192.0.2." + i })).status);
  await b.flush();
  assert.deepEqual(statuts, [200, 200, 200, 429, 429]);
  assert.equal(b.mails.length, 0);
});

test("ancien journal (sans « vu le ») : lisible, et daté à la vérification suivante", async () => {
  const { b, check, call } = await clientMacs("monthly", ["ancien"]);
  b.env.DB.raw.prepare("UPDATE licenses SET activation_log = ?").run(JSON.stringify([{ device_id: "ancien", first_seen: 1750000000 }]));
  assert.equal((await call()).body.licenses[0].devices[0].last_seen, null);
  assert.equal((await check("ancien")).valid, true);
  assert.ok(now() - (await call()).body.licenses[0].devices[0].last_seen < 5);
});

test("portail : l'abonnement en cours passe avant le dernier client Stripe", async () => {
  const b = bench({ stripe: () => ({ data: [{ id: "cus_autre" }] }) });
  await b.event("checkout.session.completed", session("monthly"));
  await b.post(portalRequest, { email: "client@example.invalid" });
  await b.flush();
  const jeton = b.mails.at(-1).text.match(/token=([^\s]+)/)[1];
  assert.equal(JSON.parse(Buffer.from(decodeURIComponent(jeton).split(".")[0], "base64url")).cid, "cus_1");
});
