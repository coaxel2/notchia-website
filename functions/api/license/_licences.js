/**
 * Règles communes aux licences : retrouver une licence depuis une clé, et
 * produire la clé en cours de validité d'un abonnement renouvelé.
 *
 * La clé mensuelle porte sa date d'expiration (vérifiée hors ligne par l'app).
 * À chaque renouvellement il faut donc une NOUVELLE clé : même `jti`, même
 * licence en base, `exp` repoussé. La colonne `key` garde la première clé ; les
 * suivantes se retrouvent par email + jti, le jti venant de la session Stripe.
 */

import { generateLicenseKey, decodeLicensePayload, shortHash } from "./_crypto.js";

// Marge au-delà de la période payée : le prélèvement du renouvellement peut
// arriver quelques heures ou jours après l'échéance (relances Stripe).
export const GRACE_SECONDS = 3 * 86400;

export async function findLicense(db, key, payload) {
  const exact = await db.prepare("SELECT * FROM licenses WHERE key = ?").bind(key).first();
  if (exact || payload?.plan !== "monthly") return exact;
  const { results } = await db
    .prepare("SELECT * FROM licenses WHERE email = ? AND plan = 'monthly'")
    .bind(payload.sub)
    .all();
  for (const row of results || []) {
    if (row.stripe_session_id && (await shortHash(row.stripe_session_id)) === payload.jti) return row;
  }
  return null;
}

/** Clé à donner au client aujourd'hui : celle d'origine, ou renouvelée. */
export async function currentKey(row, privateKeyB64) {
  const payload = decodeLicensePayload(row.key);
  if (row.plan !== "monthly" || !row.expires_at || row.expires_at <= payload.exp) return row.key;
  return generateLicenseKey({ ...payload, exp: row.expires_at }, privateKeyB64);
}

/** Licences en cours d'une adresse d'achat, la plus récente d'abord. */
export async function activeLicenses(db, email) {
  const { results } = await db
    .prepare(`
      SELECT * FROM licenses
      WHERE lower(email) = ? AND status IN ('active', 'past_due') AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at DESC LIMIT 5
    `)
    .bind(email, Math.floor(Date.now() / 1000))
    .all();
  return results || [];
}
