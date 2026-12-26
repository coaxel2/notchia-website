/**
 * NotchIA : demande du lien de gestion des Mac.
 *
 * POST /api/license/devices/request   { email, lang? }  →  { ok: true }
 *
 * La preuve demandée est l'accès à la boîte mail d'achat, pas la clé : une clé
 * qui a fuité permettrait sinon à un inconnu d'écarter les Mac du client.
 * Réponse et délai identiques que l'email ait une licence ou non.
 */

import { json, readEmailRequest } from "../../_email-request.js";
import { signToken } from "../../stripe/_portal-token.js";
import { sendLinkEmail } from "../../stripe/portal/request.js";
import { activeLicenses } from "../_licences.js";

const TEXTS = {
  fr: { subject: "Gérer les Mac de ta licence NotchIA", intro: "Ouvre ce lien pour voir les Mac de ta licence et en retirer un.", expires: "Il expire dans 15 minutes.", ignore: "Si tu n'as rien demandé, ignore cet email : rien ne change.", cta: "Gérer mes Mac" },
  en: { subject: "Manage the Macs on your NotchIA license", intro: "Open this link to see the Macs on your license and remove one.", expires: "It expires in 15 minutes.", ignore: "If you didn't request this, ignore this email: nothing changes.", cta: "Manage my Macs" },
  es: { subject: "Gestiona los Mac de tu licencia NotchIA", intro: "Abre este enlace para ver los Mac de tu licencia y quitar uno.", expires: "Caduca en 15 minutos.", ignore: "Si no lo has pedido, ignora este correo: no cambia nada.", cta: "Gestionar mis Mac" },
  de: { subject: "Macs deiner NotchIA-Lizenz verwalten", intro: "Öffne diesen Link, um die Macs deiner Lizenz zu sehen und einen zu entfernen.", expires: "Er läuft in 15 Minuten ab.", ignore: "Wenn du das nicht angefordert hast, ignoriere diese E-Mail: Es ändert sich nichts.", cta: "Meine Macs verwalten" },
};

export async function onRequestPost(context) {
  const { env, waitUntil } = context;
  if (!env.DB || !env.PORTAL_TOKEN_SECRET) return json({ error: "Service indisponible." }, 503);
  const { refused, email, lang } = await readEmailRequest(context, "mac");
  if (refused) return refused;
  waitUntil(sendLink(env, email, lang).catch((e) => console.error("license/devices/request", e?.message)));
  return json({ ok: true });
}

async function sendLink(env, email, lang) {
  if (!(await activeLicenses(env.DB, email)).length) return;
  const token = await signToken({ mac: email }, env.PORTAL_TOKEN_SECRET);
  // Dans le fragment : il n'atteint ni les journaux du serveur ni le Referer.
  await sendLinkEmail(env, email, `https://notchia.app/account#mac=${token}`, lang, TEXTS[lang]);
}
