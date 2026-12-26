/**
 * NotchIA : renvoi de la clé de licence à l'adresse d'achat.
 *
 * POST /api/license/resend   { email, lang? }  →  { ok: true }
 *
 * La clé ne part que vers l'adresse enregistrée à l'achat. La réponse est la
 * même que l'email ait une licence ou non, et le travail se fait après la
 * réponse : ni le texte ni le délai ne disent si un compte existe.
 */

import { json, readEmailRequest } from "../_email-request.js";
import { sendLicenseEmail } from "../stripe/webhook.js";
import { activeLicenses, currentKey } from "./_licences.js";

export async function onRequestPost(context) {
  const { env, waitUntil } = context;
  if (!env.DB || !env.LICENSE_PRIVATE_KEY) return json({ error: "Service indisponible." }, 503);
  const { refused, email, lang } = await readEmailRequest(context, "resend");
  if (refused) return refused;
  waitUntil(resendKeys(env, email, lang).catch((e) => console.error("license/resend", e?.message)));
  return json({ ok: true });
}

async function resendKeys(env, email, lang) {
  for (const row of await activeLicenses(env.DB, email)) {
    await sendLicenseEmail(env, row.email, await currentKey(row, env.LICENSE_PRIVATE_KEY), row.plan, lang);
  }
}
