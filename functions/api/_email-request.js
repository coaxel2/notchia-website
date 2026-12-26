/**
 * Demande d'un envoi par email (clé, portail, Mac) : lecture du formulaire et
 * limites de débit communes. La limite par adresse protège la boîte du client et
 * le quota Resend (100 mails/jour), dont dépend aussi la livraison des clés.
 */

import { checkRateD1, HOUR, DAY } from "./_ratelimit.js";
import { shortHash } from "./license/_crypto.js";

const IP_LIMITS = [{ ms: HOUR, max: 5 }, { ms: DAY, max: 15 }];
const EMAIL_LIMITS = [{ ms: HOUR, max: 3 }, { ms: DAY, max: 6 }];

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

/** Renvoie { email, lang }, ou { refused: Response }. `name` isole les compteurs. */
export async function readEmailRequest({ request, env }, name) {
  let payload;
  try { payload = await request.json(); } catch { return { refused: json({ error: "JSON invalide." }, 400) }; }
  const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { refused: json({ error: "Email invalide." }, 400) };
  }
  const lang = ["fr", "en", "es", "de"].includes(payload.lang) ? payload.lang : "fr";

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  let rate = await checkRateD1(env.DB, `${name}-ip`, ip, IP_LIMITS);
  if (!rate.limited) rate = await checkRateD1(env.DB, `${name}-email`, await shortHash(email), EMAIL_LIMITS);
  if (rate.limited) {
    const retry = { "Retry-After": String(rate.retryAfter) };
    return { refused: json({ error: "Trop de demandes.", retryAfter: rate.retryAfter }, 429, retry) };
  }
  return { email, lang };
}
