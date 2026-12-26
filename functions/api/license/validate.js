/**
 * NotchIA — License validation endpoint
 *
 * POST /api/license/validate
 * Body : { key: "nia_live_xxx", device_id?: "xxx" }
 * Reply : {
 *   valid: true,
 *   email, plan, status,
 *   active_devices, max_devices,
 *   expires_at?
 * } | { valid: false, reason }
 *
 * Appelé par l'app macOS pour :
 *   - vérifier qu'une clé est bien signée par notre Ed25519
 *   - vérifier qu'elle est encore active en base (pas remboursée / annulée)
 *   - éventuellement incrémenter active_devices si nouveau device_id
 *
 * Pour la vérification OFFLINE (sans réseau), l'app doit faire la même
 * signature Ed25519 avec la clé publique embarquée, sans appel à cet
 * endpoint. Cet endpoint sert uniquement à confirmer le statut serveur
 * (remboursement, annulation) — à appeler périodiquement (ex: hebdo).
 */

import { verifyLicenseKey } from "./_crypto.js";
import { findLicense } from "./_licences.js";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "https://notchia.app",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}
function json(b, s = 200) {
  return new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders() } });
}

export async function onRequestOptions() { return new Response(null, { status: 204, headers: corsHeaders() }); }

export async function onRequestPost({ request, env }) {
  if (!env.LICENSE_PUBLIC_KEY) return json({ valid: false, reason: "server_misconfigured" }, 503);
  if (!env.DB)                 return json({ valid: false, reason: "server_misconfigured" }, 503);

  let payload;
  try { payload = await request.json(); } catch { return json({ valid: false, reason: "invalid_json" }, 400); }

  const key = typeof payload?.key === "string" ? payload.key.trim() : "";
  const deviceId = typeof payload?.device_id === "string" ? payload.device_id.trim().slice(0, 64) : "";
  if (!key || !key.startsWith("nia_live_")) {
    return json({ valid: false, reason: "format" }, 400);
  }

  // 1. Vérif signature Ed25519
  const sigCheck = await verifyLicenseKey(key, env.LICENSE_PUBLIC_KEY);
  // Une clé mensuelle garde sa première échéance après un renouvellement : si
  // elle est authentique et seulement périmée, c'est la base qui décide.
  const keyExpired = sigCheck.reason === "expired" && sigCheck.payload?.plan === "monthly";
  if (!sigCheck.valid && !keyExpired) {
    return json({ valid: false, reason: sigCheck.reason });
  }

  // 2. Lookup status en base
  let row = await findLicense(env.DB, key, sigCheck.payload);

  if (!row) {
    if (keyExpired) return json({ valid: false, reason: "expired" });
    return json({ valid: false, reason: "not_found" }, 404);
  }
  // 'past_due' reste valide tant que expires_at n'est pas dépassé : c'est le
  // grace period pendant les Smart Retries Stripe. L'expiration naturelle est
  // gérée juste en dessous via expires_at. Les statuts cancelled/refunded/expired
  // sont rejetés.
  if (row.status !== "active" && row.status !== "past_due") {
    return json({ valid: false, reason: `status_${row.status}`, status: row.status });
  }
  // Sans échéance en base, rien ne prouve qu'une clé périmée a été renouvelée.
  if (row.expires_at ? Math.floor(Date.now() / 1000) > row.expires_at : keyExpired) {
    return json({ valid: false, reason: "expired", expires_at: row.expires_at });
  }

  // 3. Gestion des devices : si device_id fourni et inconnu, on l'enregistre.
  // L'écriture ne passe que si la ligne n'a pas bougé depuis la lecture : deux
  // Mac activés au même instant ne peuvent pas dépasser le quota.
  let activeDevices = row.active_devices;
  for (let essai = 0; deviceId; essai++) {
    let log = [];
    try { log = JSON.parse(row.activation_log || "[]"); } catch {}
    activeDevices = row.active_devices;
    if (log.some(e => e.device_id === deviceId)) break;
    if (activeDevices >= row.max_devices) {
      return json({
        valid: false,
        reason: "device_limit",
        active_devices: activeDevices,
        max_devices: row.max_devices,
      });
    }
    if (essai === 5) return json({ valid: false, reason: "busy" }, 503);
    const now = Math.floor(Date.now() / 1000);
    log.push({ device_id: deviceId, first_seen: now });
    const res = await env.DB
      .prepare("UPDATE licenses SET active_devices = active_devices + 1, activation_log = ?, updated_at = ? WHERE key = ? AND active_devices = ?")
      .bind(JSON.stringify(log.slice(-5)), now, row.key, activeDevices)
      .run();
    if (res.meta.changes === 1) { activeDevices += 1; break; }
    row = await env.DB.prepare("SELECT * FROM licenses WHERE key = ?").bind(row.key).first();
  }

  return json({
    valid: true,
    email: row.email,
    plan: row.plan,
    status: row.status,
    active_devices: activeDevices,
    max_devices: row.max_devices,
    expires_at: row.expires_at || null,
  });
}
