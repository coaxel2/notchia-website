/**
 * NotchIA : renvoi de la clé de licence à l'adresse d'achat.
 *
 * POST /api/license/resend   { email, lang? }  →  { ok: true }
 *
 * La clé ne part que vers l'adresse enregistrée à l'achat. La réponse est la
 * même que l'email ait une licence ou non, et le travail se fait après la
 * réponse : ni le texte ni le délai ne disent si un compte existe.
 */

import { currentKey } from "./_licences.js";
import { sendLicenseEmail } from "../stripe/webhook.js";
import { checkRateD1, HOUR, DAY } from "../_ratelimit.js";
import { shortHash } from "./_crypto.js";

const IP_LIMITS = [{ ms: HOUR, max: 5 }, { ms: DAY, max: 10 }];
const EMAIL_LIMITS = [{ ms: HOUR, max: 2 }, { ms: DAY, max: 4 }];

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.DB || !env.LICENSE_PRIVATE_KEY) return json({ error: "Service indisponible." }, 503);

  let payload;
  try { payload = await request.json(); } catch { return json({ error: "JSON invalide." }, 400); }
  const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Email invalide." }, 400);
  }
  const lang = ["fr", "en", "es", "de"].includes(payload.lang) ? payload.lang : "fr";

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  let rate = await checkRateD1(env.DB, "resend-ip", ip, IP_LIMITS);
  if (!rate.limited) rate = await checkRateD1(env.DB, "resend-email", await shortHash(email), EMAIL_LIMITS);
  if (rate.limited) {
    return json({ error: "Trop de demandes.", retryAfter: rate.retryAfter }, 429, { "Retry-After": String(rate.retryAfter) });
  }

  waitUntil(resendKeys(env, email, lang).catch((e) => console.error("license/resend", e?.message)));
  return json({ ok: true });
}

async function resendKeys(env, email, lang) {
  const { results } = await env.DB
    .prepare(`
      SELECT * FROM licenses
      WHERE lower(email) = ? AND status IN ('active', 'past_due') AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at DESC LIMIT 5
    `)
    .bind(email, Math.floor(Date.now() / 1000))
    .all();
  for (const row of results || []) {
    await sendLicenseEmail(env, row.email, await currentKey(row, env.LICENSE_PRIVATE_KEY), row.plan, lang);
  }
}
