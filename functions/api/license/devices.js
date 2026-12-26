/**
 * NotchIA : Mac d'une licence, pour le porteur du lien reçu par email.
 *
 * POST /api/license/devices
 *   { token }                                        → { licenses }
 *   { token, license, device, action: "remove" | "restore" } → { licenses }
 *
 * Le jeton ne porte que l'email d'achat : seules ses licences sont lues, et un
 * identifiant d'une autre licence est simplement introuvable. Ni la clé, ni
 * l'email, ni l'identifiant réel d'un Mac ne sortent.
 */

import { json } from "../_email-request.js";
import { checkRateD1, HOUR } from "../_ratelimit.js";
import { openToken } from "../stripe/_portal-token.js";
import { MAX_REMOVALS, REMOVAL_WINDOW, activeDevices, isBarred, readLog, recentRemovals, reread, saveLog } from "./_appareils.js";
import { shortHash } from "./_crypto.js";
import { activeLicenses } from "./_licences.js";

const licenseId = (row) => shortHash("licence:" + row.key);
const deviceId = (entry) => shortHash("mac:" + entry.device_id);
const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function onRequestPost({ request, env }) {
  if (!env.DB || !env.PORTAL_TOKEN_SECRET) return json({ error: "unavailable" }, 503);
  let payload;
  try { payload = await request.json(); } catch { return json({ error: "invalid" }, 400); }

  const rate = await checkRateD1(env.DB, "mac-list-ip", request.headers.get("CF-Connecting-IP") || "unknown", [{ ms: HOUR, max: 60 }]);
  if (rate.limited) return json({ error: "rate" }, 429);

  const token = await openToken(payload?.token, env.PORTAL_TOKEN_SECRET);
  if (!token.valid || typeof token.payload.mac !== "string") {
    return json({ error: token.reason === "expired" ? "expired" : "invalid" }, 401);
  }
  const email = token.payload.mac;

  if (payload.action !== undefined) {
    if (payload.action !== "remove" && payload.action !== "restore") return json({ error: "invalid" }, 400);
    const refused = await change(env.DB, email, payload);
    if (refused) return refused;
  }
  return json({ licenses: await Promise.all((await activeLicenses(env.DB, email)).map(view)) });
}

async function change(db, email, { license, device, action }) {
  let row;
  for (const r of await activeLicenses(db, email)) if ((await licenseId(r)) === license) row = r;

  for (let essai = 0; row && essai < 5; essai++, row = await reread(db, row)) {
    const now = nowSeconds();
    const log = readLog(row);
    let entry;
    for (const e of log) if ((await deviceId(e)) === device) entry = e;
    if (!entry) break;

    if (action === "remove") {
      if (entry.removed_at) return null; // double clic : déjà fait
      const removals = recentRemovals(log, now);
      if (removals.length >= MAX_REMOVALS) return json({ error: "limit", next: removals[0] + REMOVAL_WINDOW }, 409);
      entry.removed_at = now;
      entry.removals = [...(entry.removals || []), now];
    } else {
      if (!entry.removed_at) return null;
      if (activeDevices(log).length >= row.max_devices) return json({ error: "full" }, 409);
      delete entry.removed_at;
    }
    if (await saveLog(db, row, log, now)) return null;
  }
  return json({ error: "not_found" }, 404);
}

async function view(row) {
  const now = nowSeconds();
  const log = readLog(row);
  const removals = recentRemovals(log, now);
  const left = Math.max(0, MAX_REMOVALS - removals.length);
  return {
    id: await licenseId(row),
    plan: row.plan,
    max: row.max_devices,
    removals_left: left,
    next_removal: left ? null : removals[0] + REMOVAL_WINDOW,
    devices: await Promise.all(
      log.filter((e) => !e.removed_at || isBarred(e, now)).map(async (e) => ({
        id: await deviceId(e),
        first_seen: e.first_seen,
        last_seen: e.last_seen || null,
        removed_at: e.removed_at || null,
      }))
    ),
  };
}
