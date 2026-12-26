/**
 * NotchIA — Stripe webhook handler
 *
 * POST /api/stripe/webhook  (appelé par Stripe, body raw)
 *
 * Events traités :
 *   - checkout.session.completed   → crée la licence + envoie l'email (si payé)
 *   - checkout.session.async_payment_succeeded → idem, paiement différé encaissé
 *   - invoice.payment_succeeded    → étend l'expiration mensuelle + envoie la clé renouvelée
 *   - invoice.payment_failed       → journalisé (l'accès court jusqu'à expires_at)
 *   - customer.subscription.deleted → marque 'cancelled'
 *   - charge.refunded              → marque 'refunded' + révoque
 *   - charge.dispute.closed        → idem si le litige est perdu
 *
 * Env vars requises :
 *   STRIPE_WEBHOOK_SECRET  (whsec_xxx)
 *   STRIPE_SECRET_KEY      (pour requêtes Stripe API si besoin)
 *   LICENSE_PRIVATE_KEY    (signature Ed25519 des licences)
 *   RESEND_API_KEY         (envoi email)
 *   CONTACT_FROM           (ex: contact@notchia.app)
 *
 * Bindings requis :
 *   DB  (Cloudflare D1, base "notchia-licenses")
 */

import { generateLicenseKey, verifyStripeSignature, shortHash } from "../license/_crypto.js";
import { currentKey, GRACE_SECONDS } from "../license/_licences.js";

const MONTHLY_PERIOD_DAYS = 31; // marge sur le mois civil
const MAX_DEVICES = { monthly: 1, lifetime: 2 };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function onRequestPost({ request, env }) {
  // 1. Validation env
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: "webhook secret missing" }, 503);
  if (!env.LICENSE_PRIVATE_KEY)   return json({ error: "license key missing" }, 503);
  if (!env.DB)                    return json({ error: "D1 binding missing" }, 503);

  // 2. Lecture body brut + vérif signature Stripe
  const rawBody = await request.text();
  const sigHeader = request.headers.get("Stripe-Signature");
  const sigOk = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!sigOk) {
    console.log("Stripe sig invalid", sigHeader?.slice(0, 60));
    return json({ error: "invalid signature" }, 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // 3. Idempotence — si on a déjà traité cet event, ack 200 sans rejouer
  const existing = await env.DB
    .prepare("SELECT id, processed FROM webhook_events WHERE id = ?")
    .bind(event.id).first();
  // Sauf une facture payée : la traiter deux fois ne change rien, et c'est ainsi
  // qu'on rattrape, en la renvoyant depuis Stripe, celles que l'ancien code a
  // acquittées sans prolonger l'abonnement.
  if (existing && existing.processed === 1 && event.type !== "invoice.payment_succeeded") {
    return json({ ok: true, duplicate: true });
  }
  await env.DB
    .prepare("INSERT OR IGNORE INTO webhook_events (id, type, received_at, processed) VALUES (?, ?, ?, 0)")
    .bind(event.id, event.type, Math.floor(Date.now() / 1000))
    .run();

  // 4. Dispatch par type
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await handleCheckoutCompleted(event.data.object, env);
        break;
      case "invoice.payment_succeeded":
        await handleInvoicePaid(event.data.object, env);
        break;
      case "invoice.payment_failed":
        // On ne coupe pas : Stripe relance le prélèvement. L'accès s'arrête à
        // expires_at, ou à customer.subscription.deleted si Stripe abandonne.
        // (Écrire 'past_due' violait le CHECK de la table : 500 à chaque échec.)
        console.log("invoice.payment_failed", event.data.object?.id);
        break;
      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(event.data.object, env);
        break;
      case "charge.refunded":
        await handleChargeRefunded(event.data.object, env);
        break;
      case "charge.dispute.closed":
        if (event.data.object?.status === "lost") await revokeForPayment(event.data.object, env);
        break;
      default:
        // Event non géré → on ack quand même pour pas que Stripe retry
        console.log("Webhook unhandled event", event.type);
    }
    await env.DB.prepare("UPDATE webhook_events SET processed = 1 WHERE id = ?").bind(event.id).run();
    return json({ ok: true });
  } catch (e) {
    console.log("Webhook handler error", event.type, e?.message);
    await env.DB.prepare("UPDATE webhook_events SET processed = 2 WHERE id = ? AND processed != 1").bind(event.id).run();
    // On renvoie 500 → Stripe va retry. Si l'erreur est permanente (bug code),
    // les retries finiront par stopper après 3 jours.
    return json({ error: "handler failed" }, 500);
  }
}

// ────────────────────────────────────────────────────────────────────────
// Handlers
// ────────────────────────────────────────────────────────────────────────

async function handleCheckoutCompleted(session, env) {
  // Moyen de paiement différé (prélèvement SEPA…) : la session est terminée mais
  // l'argent n'est pas arrivé. La licence attend async_payment_succeeded.
  if (session?.payment_status === "unpaid") {
    console.log("checkout.session.completed non payé, en attente", session.id);
    return;
  }

  // session = objet Checkout Session complet
  const plan = session?.metadata?.plan;
  const lang = session?.metadata?.lang || "fr";
  const email = session?.customer_details?.email || session?.customer_email;
  if (!plan || !email) {
    console.log("checkout.session.completed missing plan/email", session.id);
    return;
  }
  if (!["monthly", "lifetime"].includes(plan)) {
    console.log("Unknown plan in metadata", plan);
    return;
  }

  // Génération licence Ed25519
  // iat DÉTERMINISTE (basé sur session.created, stable entre rejeux webhook) :
  // la même session régénère toujours la même licenseKey → un rejeu Stripe
  // collisionne sur la PRIMARY KEY `licenses.key` et ne crée pas de doublon.
  const now = Math.floor(Date.now() / 1000);
  const iat = session.created || now;
  const jti = await shortHash(session.id);
  const max = MAX_DEVICES[plan];
  const exp = plan === "monthly" ? iat + MONTHLY_PERIOD_DAYS * 86400 + GRACE_SECONDS : null;

  const payload = { sub: email, plan, iat, jti, max };
  if (exp) payload.exp = exp;

  const already = await env.DB.prepare("SELECT key FROM licenses WHERE stripe_session_id = ?").bind(session.id).first();
  const licenseKey = already?.key || (await generateLicenseKey(payload, env.LICENSE_PRIVATE_KEY));

  // Insert en D1 — INSERT OR IGNORE : si la clé existe déjà (rejeu webhook ou
  // livraison concurrente du même event), aucune ligne n'est créée (changes=0).
  await env.DB
    .prepare(`
      INSERT OR IGNORE INTO licenses
        (key, email, plan, status, stripe_customer_id, stripe_subscription_id,
         stripe_session_id, created_at, updated_at, expires_at, active_devices, max_devices)
      VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, 0, ?)
    `)
    .bind(
      licenseKey, email, plan,
      session.customer || null,
      session.subscription || null,
      session.id,
      now, now, exp, max
    )
    .run();

  // Email de livraison. Un échec remonte : Stripe rejouera l'événement et la clé
  // finira par partir. La clé d'idempotence Resend écarte le doublon quand deux
  // livraisons du même événement se croisent.
  await sendLicenseEmail(env, email, licenseKey, plan, lang, { idempotencyKey: `licence-${session.id}` });
}

/** `invoice.subscription`, déplacé sous `parent` depuis l'API 2025-03-31.basil. */
function subscriptionOf(invoice) {
  const details = invoice?.parent?.subscription_details || invoice?.subscription_details;
  const sub = invoice?.subscription || details?.subscription;
  return { subId: typeof sub === "string" ? sub : sub?.id, lang: details?.metadata?.lang };
}

async function handleInvoicePaid(invoice, env) {
  const { subId, lang } = subscriptionOf(invoice);
  if (!subId) return;
  const now = Math.floor(Date.now() / 1000);
  const periodEnd = Math.max(0, ...(invoice.lines?.data || []).map((l) => Number(l?.period?.end) || 0));
  const newExp = (periodEnd || now + MONTHLY_PERIOD_DAYS * 86400) + GRACE_SECONDS;
  // Seulement une licence en cours : une facture livrée en retard ne doit pas
  // rouvrir une licence résiliée ou remboursée, ni raccourcir l'accès.
  await env.DB
    .prepare(`
      UPDATE licenses
      SET expires_at = MAX(COALESCE(expires_at, 0), ?), status = 'active', updated_at = ?
      WHERE stripe_subscription_id = ? AND status IN ('active', 'past_due')
    `)
    .bind(newExp, now, subId)
    .run();

  // La clé du mois précédent porte sa propre date d'expiration, que l'app
  // vérifie hors ligne : sans nouvelle clé, l'abonné qui paie perd le Pro.
  if (invoice.billing_reason !== "subscription_cycle") return;
  const row = await env.DB
    .prepare("SELECT * FROM licenses WHERE stripe_subscription_id = ? AND status IN ('active', 'past_due')")
    .bind(subId)
    .first();
  if (!row) return;
  await sendLicenseEmail(env, row.email, await currentKey(row, env.LICENSE_PRIVATE_KEY), row.plan, lang || "fr", {
    renewal: true,
    idempotencyKey: `renouvellement-${invoice.id}`,
  });
}

async function handleSubscriptionDeleted(subscription, env) {
  const subId = subscription?.id;
  if (!subId) return;
  const now = Math.floor(Date.now() / 1000);
  await env.DB
    .prepare(`UPDATE licenses SET status = 'cancelled', updated_at = ? WHERE stripe_subscription_id = ?`)
    .bind(now, subId)
    .run();
}

/**
 * Retrouve la Checkout Session à l'origine d'une charge.
 *
 * `charge.payment_intent` est un `pi_…` : il ne peut JAMAIS être égal à la
 * colonne `stripe_session_id` (`cs_…`). Il faut donc demander à Stripe la
 * session correspondant à ce PaymentIntent. La clé restreinte a le scope
 * Checkout Sessions: Write, qui couvre la lecture.
 *
 * Renvoie null si la session est introuvable (cas normal pour les factures
 * d'abonnement récurrentes : elles n'ont pas de Checkout Session). Une panne de
 * Stripe lève : l'événement sera rejoué, sinon le client remboursé garderait
 * sa licence pour toujours.
 */
async function resolveSessionId(charge, env) {
  const pi = typeof charge?.payment_intent === "string"
    ? charge.payment_intent
    : charge?.payment_intent?.id;
  if (!pi) return null;
  const res = await fetch(
    `https://api.stripe.com/v1/checkout/sessions?payment_intent=${encodeURIComponent(pi)}&limit=1`,
    { headers: { Authorization: `Bearer ${String(env.STRIPE_SECRET_KEY || "").trim()}` } }
  );
  if (!res.ok) throw new Error(`stripe session lookup ${res.status}`);
  const data = await res.json();
  return data?.data?.[0]?.id || null;
}

async function handleChargeRefunded(charge, env) {
  // Stripe émet charge.refunded pour TOUT remboursement, y compris partiel
  //    (geste commercial de quelques euros). Révoquer dans ce cas couperait
  //    l'accès d'un client qui a payé l'essentiel de sa licence.
  const amount = Number(charge?.amount ?? 0);
  const refunded = Number(charge?.amount_refunded ?? 0);
  const fullyRefunded = charge?.refunded === true || (amount > 0 && refunded >= amount);
  if (!fullyRefunded) {
    console.log("charge.refunded partiel — pas de révocation", charge?.id, `${refunded}/${amount}`);
    return;
  }

  await revokeForPayment(charge, env);
}

/** `payment` : une charge ou un litige, tous deux portent `payment_intent`. */
async function revokeForPayment(payment, env) {
  // Cibler LA licence concernée, jamais « toutes celles du client » :
  //    un même client peut cumuler un abonnement et un achat à vie, ou avoir
  //    acheté deux licences. L'ancienne requête (OR stripe_customer_id = ?)
  //    les révoquait toutes d'un coup.
  const sessionId = payment?.metadata?.session_id || (await resolveSessionId(payment, env));
  if (!sessionId) {
    // Cas attendu pour un remboursement de facture d'abonnement (pas de
    // Checkout Session) : la coupure viendra de customer.subscription.deleted.
    console.log(
      "révocation : aucune session résolue, à faire à la main si besoin",
      payment?.id, payment?.payment_intent
    );
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const res = await env.DB
    .prepare(`
      UPDATE licenses
      SET status = 'refunded', updated_at = ?
      WHERE stripe_session_id = ?
    `)
    .bind(now, sessionId)
    .run();

  const changed = res?.meta?.changes ?? 0;
  console.log(
    changed > 0
      ? `license revoked (session ${sessionId})`
      : `révocation : aucune licence pour la session ${sessionId}`
  );
}

// ────────────────────────────────────────────────────────────────────────
// Email de livraison
// ────────────────────────────────────────────────────────────────────────

const EMAIL_SUBJECTS = {
  fr: "Ta clé NotchIA Pro 🦉",
  en: "Your NotchIA Pro key 🦉",
  es: "Tu clave NotchIA Pro 🦉",
  de: "Dein NotchIA-Pro-Schlüssel 🦉",
};

const RENEWAL = {
  fr: { subject: "Ta nouvelle clé NotchIA Pro", h1: "Ton abonnement est renouvelé", p1: "Merci de rester. Ta clé précédente arrive à échéance : colle celle-ci dans NotchIA, via Réglages → Licence, pour garder le Pro." },
  en: { subject: "Your new NotchIA Pro key", h1: "Your subscription is renewed", p1: "Thanks for staying. Your previous key is about to expire: paste this one into NotchIA, via Settings → License, to keep Pro." },
  es: { subject: "Tu nueva clave NotchIA Pro", h1: "Tu suscripción se ha renovado", p1: "Gracias por seguir. Tu clave anterior está a punto de caducar: pega esta en NotchIA, en Ajustes → Licencia, para conservar el Pro." },
  de: { subject: "Dein neuer NotchIA-Pro-Schlüssel", h1: "Dein Abo wurde verlängert", p1: "Danke, dass du dabei bleibst. Dein bisheriger Schlüssel läuft bald ab: Füge diesen in NotchIA unter Einstellungen → Lizenz ein, um Pro zu behalten." },
};

function emailBody(licenseKey, plan, lang, renewal) {
  const planLabel = {
    fr: { monthly: "Pro mensuel", lifetime: "Pro à vie" },
    en: { monthly: "Pro monthly",  lifetime: "Pro lifetime" },
    es: { monthly: "Pro mensual",  lifetime: "Pro de por vida" },
    de: { monthly: "Pro monatlich",lifetime: "Pro lebenslang" },
  }[lang] || { monthly: "Pro monthly", lifetime: "Pro lifetime" };

  const T = {
    fr: {
      h1: `Bienvenue dans NotchIA ${planLabel[plan]}`,
      p1: "Merci pour ton achat. Ta clé de licence est juste en dessous : colle-la dans NotchIA via Réglages → Licence pour débloquer les fonctionnalités Pro.",
      label: "Clé de licence",
      p2: "Cette clé est unique et signée cryptographiquement. Ne la partage pas. Tu peux l'utiliser sur " + (plan === "lifetime" ? "2 Mac" : "1 Mac") + ".",
      p3: "Si tu n'as pas encore installé NotchIA, télécharge-la ici :",
      link_dl: "Télécharger NotchIA",
      manage: "Gérer mon compte / facturation",
      help_q: "Besoin d'aide ?",
      help_a: 'Écris-nous via <a href="https://notchia.app/contact">notchia.app/contact</a>. On répond sous 48h ouvrées.',
      footer: "© 2026 NotchIA · COURTY Axel · Talence, France",
    },
    en: {
      h1: `Welcome to NotchIA ${planLabel[plan]}`,
      p1: "Thanks for your purchase. Your license key is right below: paste it into NotchIA via Settings → License to unlock Pro features.",
      label: "License key",
      p2: "This key is unique and cryptographically signed. Don't share it. You can use it on " + (plan === "lifetime" ? "2 Macs" : "1 Mac") + ".",
      p3: "If you haven't installed NotchIA yet, get it here:",
      link_dl: "Download NotchIA",
      manage: "Manage account / billing",
      help_q: "Need help?",
      help_a: 'Write to us via <a href="https://notchia.app/contact">notchia.app/contact</a>. We reply within 48 business hours.',
      footer: "© 2026 NotchIA · COURTY Axel · Talence, France",
    },
    es: {
      h1: `Bienvenido a NotchIA ${planLabel[plan]}`,
      p1: "Gracias por tu compra. Tu clave de licencia está justo debajo: pégala en NotchIA en Ajustes → Licencia para desbloquear las funciones Pro.",
      label: "Clave de licencia",
      p2: "Esta clave es única y está firmada criptográficamente. No la compartas. Puedes usarla en " + (plan === "lifetime" ? "2 Mac" : "1 Mac") + ".",
      p3: "Si aún no has instalado NotchIA, descárgala aquí:",
      link_dl: "Descargar NotchIA",
      manage: "Gestionar cuenta / facturación",
      help_q: "¿Necesitas ayuda?",
      help_a: 'Escríbenos a <a href="https://notchia.app/contact">notchia.app/contact</a>. Respondemos en 48h laborables.',
      footer: "© 2026 NotchIA · COURTY Axel · Talence, Francia",
    },
    de: {
      h1: `Willkommen bei NotchIA ${planLabel[plan]}`,
      p1: "Danke für deinen Kauf. Dein Lizenzschlüssel ist gleich unten: Füge ihn in NotchIA unter Einstellungen → Lizenz ein, um die Pro-Funktionen freizuschalten.",
      label: "Lizenzschlüssel",
      p2: "Dieser Schlüssel ist eindeutig und kryptografisch signiert. Teile ihn nicht. Du kannst ihn auf " + (plan === "lifetime" ? "2 Macs" : "1 Mac") + " verwenden.",
      p3: "Wenn du NotchIA noch nicht installiert hast, hol es dir hier:",
      link_dl: "NotchIA herunterladen",
      manage: "Konto / Abrechnung verwalten",
      help_q: "Hilfe benötigt?",
      help_a: 'Schreib uns über <a href="https://notchia.app/contact">notchia.app/contact</a>. Wir antworten innerhalb von 48 Stunden an Werktagen.',
      footer: "© 2026 NotchIA · COURTY Axel · Talence, Frankreich",
    },
  }[lang];
  if (renewal) Object.assign(T, RENEWAL[lang]);

  // HTML email simple, mobile-friendly, sans dépendance CSS externe
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="UTF-8"><title>${T.h1}</title></head>
<body style="margin:0;padding:0;background:#F5F2EA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0B0D12;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F2EA;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,0.06);">
        <tr><td style="padding:32px 32px 8px 32px;">
          <div style="font-size:24px;font-weight:600;line-height:1.3;">${T.h1}</div>
        </td></tr>
        <tr><td style="padding:8px 32px 16px 32px;font-size:15px;line-height:1.55;color:#3A3A3A;">${T.p1}</td></tr>
        <tr><td style="padding:8px 32px 8px 32px;">
          <div style="font-size:11px;font-family:ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:0.15em;color:#7A7A7A;margin-bottom:6px;">${T.label}</div>
          <div style="font-family:ui-monospace,Menlo,monospace;font-size:13px;background:#F5F2EA;border:1px solid #E0DCD0;border-radius:10px;padding:14px 16px;word-break:break-all;line-height:1.5;">${licenseKey}</div>
        </td></tr>
        <tr><td style="padding:16px 32px 8px 32px;font-size:14px;line-height:1.55;color:#5A5A5A;">${T.p2}</td></tr>
        <tr><td style="padding:16px 32px 8px 32px;font-size:14px;line-height:1.55;color:#3A3A3A;">${T.p3}</td></tr>
        <tr><td style="padding:8px 32px 16px 32px;">
          <a href="https://notchia.app/install" style="display:inline-block;background:linear-gradient(90deg,#A855F7 0%,#FF4D88 30%,#FF7A2D 60%,#4DA8FF 100%);color:#0B0D12;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:999px;">${T.link_dl}</a>
        </td></tr>
        <tr><td style="padding:24px 32px 8px 32px;font-size:14px;line-height:1.55;color:#3A3A3A;">
          <a href="https://notchia.app/account" style="color:#FF7A2D;">${T.manage}</a>
        </td></tr>
        <tr><td style="padding:24px 32px 16px 32px;border-top:1px solid #EFE9DD;font-size:13px;line-height:1.55;color:#5A5A5A;">
          <strong>${T.help_q}</strong> ${T.help_a}
        </td></tr>
        <tr><td style="padding:16px 32px 32px 32px;font-size:11px;line-height:1.5;color:#9A9A9A;font-family:ui-monospace,Menlo,monospace;">
          ${T.footer}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

// Nettoie une clé Resend : retire espaces et tout caractère parasite avant
// le "re_" (ex: un "❯ " collé depuis un prompt terminal). Évite l'erreur
// "API key is invalid" / header Authorization non-ASCII.
function cleanResendKey(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  const i = s.indexOf("re_");
  return i >= 0 ? s.slice(i) : s;
}

/** Lève si l'email n'est pas parti : à l'appelant de rejouer. */
export async function sendLicenseEmail(env, email, licenseKey, plan, lang, { renewal = false, idempotencyKey } = {}) {
  const apiKey = cleanResendKey(env.RESEND_API_KEY);
  if (!apiKey) throw new Error("RESEND_API_KEY missing");
  if (!EMAIL_SUBJECTS[lang]) lang = "en";
  const from = (env.CONTACT_FROM || "contact@notchia.app").trim();

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: `NotchIA <${from}>`,
      to: [email],
      subject: renewal ? RENEWAL[lang].subject : EMAIL_SUBJECTS[lang],
      html: emailBody(licenseKey, plan, lang, renewal),
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status} ${t.slice(0, 200)}`);
  }
}

// redeploy: reload RESEND_API_KEY (fixed ❯ prefix) 2026-05-21
