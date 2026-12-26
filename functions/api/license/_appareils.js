/**
 * Mac d'une licence. `activation_log` (JSON) fait foi, `active_devices` en est
 * le compte :
 *   { device_id, first_seen, last_seen, removed_at?, removals?: [dates] }
 *
 * Un Mac retiré garde sa clé et la représente à sa prochaine vérification : sans
 * mémoire du retrait, il reprendrait la place libérée avant le nouveau. Il reste
 * donc écarté 30 jours, sauf si le titulaire le rétablit lui-même.
 */

export const REMOVAL_WINDOW = 30 * 86400;
// Deux par période : assez pour un Mac remplacé et une erreur, trop peu pour
// faire tourner une clé entre plusieurs personnes.
export const MAX_REMOVALS = 2;

export function readLog(row) {
  try {
    const log = JSON.parse(row.activation_log || "[]");
    return Array.isArray(log) ? log : [];
  } catch {
    return [];
  }
}

export const activeDevices = (log) => log.filter((e) => !e.removed_at);

export const isBarred = (entry, now) => Boolean(entry?.removed_at) && now - entry.removed_at < REMOVAL_WINDOW;

/** Dates des retraits encore comptés, de la plus ancienne à la plus récente. */
export const recentRemovals = (log, now) =>
  log.flatMap((e) => e.removals || []).filter((t) => now - t < REMOVAL_WINDOW).sort((a, b) => a - b);

/**
 * Écrit le journal si la ligne n'a pas bougé depuis sa lecture. Renvoie false
 * sinon : relire et recommencer. C'est ce qui tient le quota sous concurrence.
 */
export async function saveLog(db, row, log, now) {
  const kept = log.filter((e) => !e.removed_at || isBarred(e, now));
  const res = await db
    .prepare("UPDATE licenses SET activation_log = ?, active_devices = ?, updated_at = ? WHERE key = ? AND activation_log IS ?")
    .bind(JSON.stringify(kept), activeDevices(kept).length, now, row.key, row.activation_log)
    .run();
  return res.meta.changes === 1;
}

export const reread = (db, row) => db.prepare("SELECT * FROM licenses WHERE key = ?").bind(row.key).first();
