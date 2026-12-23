import nodemailer from "nodemailer";
import { Resend } from "resend";

let resend: Resend | null = null;

const DEFAULT_FROM = "shiftshappn <orders@shiftshappn.com>";
const SENDER_NAME = "ShiftsHappn";

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

function gmailCredentials() {
  const user = env("GMAIL_USER");
  // Google shows app passwords in groups of four; spaces are not part of it.
  const pass = env("GMAIL_APP_PASSWORD").replace(/\s+/g, "");
  return user && pass ? { user, pass } : null;
}

/** Gmail when its credentials are set (unless EMAIL_PROVIDER=resend), otherwise Resend. */
function emailProvider(): "gmail" | "resend" {
  const forced = env("EMAIL_PROVIDER").toLowerCase();
  if (forced === "resend") return "resend";
  if (forced === "gmail") return "gmail";
  return gmailCredentials() ? "gmail" : "resend";
}

function getResend() {
  if (!resend) {
    const key = env("RESEND_API_KEY");
    if (!key) return null;
    resend = new Resend(key);
  }
  return resend;
}

function getGmail() {
  const auth = gmailCredentials();
  if (!auth) return null;
  // Fresh transporter each send — cached SMTP sockets break on Vercel serverless.
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
}

function getFromAddress() {
  return env("EMAIL_FROM") || DEFAULT_FROM;
}

export function getSupportEmail() {
  return (
    env("SUPPORT_EMAIL") || env("CONTACT_EMAIL") || gmailCredentials()?.user || "shiftshappn@gmail.com"
  );
}

function getReplyTo() {
  return env("EMAIL_REPLY_TO") || getSupportEmail();
}

export async function sendContactMessage(input: {
  name: string;
  email: string;
  message: string;
}): Promise<void> {
  const sent = await sendEmail({
    to: getSupportEmail(),
    replyTo: input.email,
    label: "contact form",
    subject: `Contact form: ${input.name}`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">New contact message</h1>
        <p><strong>From:</strong> ${escapeHtml(input.name)} &lt;${escapeHtml(input.email)}&gt;</p>
        <p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>
      </div>
    `,
  });
  if (!sent) {
    throw new Error("Contact email could not be sent.");
  }
}

async function sendViaGmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  bcc?: string[];
  replyTo: string;
  label: string;
}): Promise<boolean> {
  const transport = getGmail();
  const auth = gmailCredentials();
  if (!transport || !auth) {
    console.log(
      `[email] Gmail not configured (user=${env("GMAIL_USER") ? "yes" : "no"} pass=${env("GMAIL_APP_PASSWORD") ? "yes" : "no"}), skipping ${input.label}`
    );
    return false;
  }
  try {
    const info = await transport.sendMail({
      from: { name: SENDER_NAME, address: auth.user },
      to: input.to,
      bcc: input.bcc,
      replyTo: input.replyTo,
      subject: input.subject,
      html: input.html,
    });
    console.log(`[email] ${input.label} sent via Gmail (id ${info.messageId})`);
    return true;
  } catch (error) {
    console.error(
      `[email] ${input.label} failed via Gmail:`,
      error instanceof Error ? error.message : error
    );
    return false;
  }
}

async function sendViaResend(input: {
  to: string | string[];
  subject: string;
  html: string;
  bcc?: string[];
  replyTo: string;
  label: string;
}): Promise<boolean> {
  const client = getResend();
  if (!client) {
    console.log(`[email] Resend not configured, skipping ${input.label}`);
    return false;
  }

  try {
    const { data, error } = await client.emails.send({
      from: getFromAddress(),
      to: input.to,
      bcc: input.bcc,
      replyTo: input.replyTo,
      subject: input.subject,
      html: input.html,
    });

    if (error) {
      console.error(`[email] ${input.label} failed via Resend:`, error.message ?? error);
      return false;
    }

    console.log(`[email] ${input.label} sent via Resend`, data?.id ? `(id ${data.id})` : "");
    return true;
  } catch (error) {
    console.error(
      `[email] ${input.label} failed via Resend:`,
      error instanceof Error ? error.message : error
    );
    return false;
  }
}

async function sendEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  bcc?: string[];
  replyTo?: string;
  label: string;
}): Promise<boolean> {
  const replyTo = input.replyTo || getReplyTo();
  const payload = { ...input, replyTo };
  const primary = emailProvider();
  const order = primary === "gmail" ? (["gmail", "resend"] as const) : (["resend", "gmail"] as const);

  console.log(
    `[email] ${input.label} provider=${primary} to=${Array.isArray(input.to) ? input.to.join(",") : input.to}`
  );

  for (const provider of order) {
    const ok =
      provider === "gmail" ? await sendViaGmail(payload) : await sendViaResend(payload);
    if (ok) return true;
  }
  return false;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type OrderEmailItem = { name: string; quantity: number; price: string };

type OrderEmailAddress = {
  name?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
  country?: string | null;
  phone?: string | null;
};

type OrderDeliveryDetails = {
  siteName?: string | null;
  deliveryDate?: string | null;
  timeWindow?: string | null;
  shippingMethod?: string | null;
  shippingAddress?: OrderEmailAddress | null;
};

function orderItemsHtml(items: OrderEmailItem[]) {
  return items
    .map(
      (item) =>
        `<tr><td style="padding:8px 0">${escapeHtml(item.name)} × ${item.quantity}</td><td style="padding:8px 0;text-align:right">${escapeHtml(item.price)}</td></tr>`
    )
    .join("");
}

function orderDeliveryDetailsHtml({
  siteName,
  deliveryDate,
  timeWindow,
  shippingMethod,
  shippingAddress,
}: OrderDeliveryDetails) {
  const detailRows: string[] = [];
  if (siteName) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#666;vertical-align:top;width:120px">Location</td><td style="padding:6px 0;color:#1C2B36">${escapeHtml(siteName)}</td></tr>`
    );
  }
  if (deliveryDate) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#666;vertical-align:top">Date</td><td style="padding:6px 0;color:#1C2B36">${escapeHtml(deliveryDate)}</td></tr>`
    );
  }
  if (timeWindow) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#666;vertical-align:top">Time slot</td><td style="padding:6px 0;color:#1C2B36">${escapeHtml(timeWindow)}</td></tr>`
    );
  }
  if (shippingMethod) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#666;vertical-align:top">Method</td><td style="padding:6px 0;color:#1C2B36">${escapeHtml(shippingMethod)}</td></tr>`
    );
  }

  const addressLines: string[] = [];
  if (shippingAddress) {
    if (shippingAddress.name) addressLines.push(escapeHtml(shippingAddress.name));
    const street = [shippingAddress.line1, shippingAddress.line2]
      .filter(Boolean)
      .map((part) => escapeHtml(String(part)))
      .join(", ");
    if (street) addressLines.push(street);
    const cityLine = [
      shippingAddress.city,
      shippingAddress.province,
      shippingAddress.postalCode,
    ]
      .filter(Boolean)
      .map((part) => escapeHtml(String(part)))
      .join(", ");
    if (cityLine) addressLines.push(cityLine);
    if (shippingAddress.country) addressLines.push(escapeHtml(shippingAddress.country));
    if (shippingAddress.phone) {
      addressLines.push(`Phone: ${escapeHtml(shippingAddress.phone)}`);
    }
  }
  if (addressLines.length > 0) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#666;vertical-align:top">Address</td><td style="padding:6px 0;color:#1C2B36">${addressLines.join("<br/>")}</td></tr>`
    );
  }

  return detailRows.length > 0
    ? `<div style="margin:24px 0;padding:20px;background:#F6F1E9;border-radius:12px">
          <p style="margin:0 0 12px;font-size:13px;font-weight:600;color:#1D4E78;letter-spacing:0.04em;text-transform:uppercase">Delivery details</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px">${detailRows.join("")}</table>
        </div>`
    : "";
}

/** Tells the shop inbox a new paid order came in. Replies go to the customer. */
export async function sendNewOrderNotificationEmail({
  orderId,
  orderNumber,
  customerEmail,
  total,
  deliveryCode,
  items,
  ...delivery
}: OrderDeliveryDetails & {
  orderId: string;
  orderNumber: string;
  customerEmail: string;
  total: string;
  deliveryCode?: string | null;
  items: OrderEmailItem[];
}): Promise<boolean> {
  const appUrl = process.env.APP_URL ?? "http://localhost:5173";
  const customerName = delivery.shippingAddress?.name;
  const phone = delivery.shippingAddress?.phone;

  return sendEmail({
    to: getSupportEmail(),
    replyTo: customerEmail,
    label: "new order notification",
    subject: `🛍 New order ${orderNumber} — ${total} CAD`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">New order ${escapeHtml(orderNumber)}</h1>
        <p style="margin:0 0 4px"><strong>Customer:</strong> ${customerName ? `${escapeHtml(customerName)} · ` : ""}<a href="mailto:${escapeHtml(customerEmail)}">${escapeHtml(customerEmail)}</a></p>
        ${phone ? `<p style="margin:0 0 4px"><strong>Phone:</strong> ${escapeHtml(phone)}</p>` : ""}
        ${deliveryCode ? `<p style="margin:0 0 4px"><strong>Delivery code:</strong> ${escapeHtml(deliveryCode)}</p>` : ""}
        ${orderDeliveryDetailsHtml(delivery)}
        <table style="width:100%;border-collapse:collapse;margin:24px 0">
          ${orderItemsHtml(items)}
          <tr><td style="padding:12px 0;border-top:1px solid #F6F1E9"><strong>Total</strong></td><td style="padding:12px 0;border-top:1px solid #F6F1E9;text-align:right"><strong>${escapeHtml(total)} CAD</strong></td></tr>
        </table>
        <p><a href="${appUrl}/admin/orders/${encodeURIComponent(orderId)}" style="display:inline-block;padding:12px 20px;background:#1D4E78;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Open order in admin →</a></p>
        <p style="font-size:13px;color:#666">Reply to this email to contact the customer.</p>
      </div>
    `,
  });
}

export async function sendOrderConfirmationEmail({
  to,
  orderNumber,
  total,
  tax,
  taxAmount = 0,
  deliveryCode,
  items,
  siteName,
  deliveryDate,
  timeWindow,
  shippingMethod,
  shippingAddress,
  handover,
  reviewTargets,
}: OrderDeliveryDetails & {
  to: string;
  orderNumber: string;
  total: string;
  tax: string;
  /** When 0, email shows “Inclusive of tax” instead of a tax line. */
  taxAmount?: number;
  deliveryCode?: string | null;
  items: OrderEmailItem[];
  handover?: string | null;
  reviewTargets?: Array<{ label: string; href: string }>;
}): Promise<boolean> {
  const itemsHtml = orderItemsHtml(items);
  const deliveryDetailsHtml = orderDeliveryDetailsHtml({
    siteName,
    deliveryDate,
    timeWindow,
    shippingMethod,
    shippingAddress,
  });

  const handoverHtml = handover
    ? `<p style="color:#1C2B36">${escapeHtml(handover)}</p>`
    : "";

  const deliveryCodeHtml = deliveryCode
    ? `<div style="margin:24px 0;padding:20px;background:#F6F1E9;border-radius:12px;text-align:center">
        <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#1D4E78;letter-spacing:0.04em;text-transform:uppercase">Delivery code</p>
        <p style="margin:0 0 10px;font-size:32px;font-weight:700;letter-spacing:0.2em;font-family:ui-monospace,monospace;color:#1C2B36">${escapeHtml(deliveryCode)}</p>
        <p style="margin:0;font-size:14px;color:#1C2B36">Show this code when you receive your order. We enter it to mark the order fulfilled.</p>
      </div>`
    : "";

  const appUrl = process.env.APP_URL ?? "http://localhost:5173";
  const policyLinks = `
    <p style="margin:16px 0 0;font-size:13px">
      <a href="${appUrl}/policies/shipping">Delivery</a>
      &nbsp;·&nbsp;
      <a href="${appUrl}/policies/returns">Returns</a>
      &nbsp;·&nbsp;
      <a href="${appUrl}/policies/privacy">Privacy</a>
    </p>`;

  const reviewHtml =
    reviewTargets && reviewTargets.length > 0
      ? `<div style="margin:28px 0;padding:20px;background:#F6F1E9;border-radius:12px">
          <p style="margin:0 0 8px;font-weight:600;color:#1D4E78">How’s the fit?</p>
          <p style="margin:0 0 14px;font-size:14px;color:#1C2B36">
            When you’ve worn them on a shift, leave a quick review — it helps the next nurse find the right size.
          </p>
          ${reviewTargets
            .slice(0, 4)
            .map(
              (target) =>
                `<p style="margin:0 0 8px"><a href="${appUrl}${escapeHtml(target.href)}" style="color:#1D4E78;font-weight:600">Review ${escapeHtml(target.label)} →</a></p>`
            )
            .join("")}
        </div>`
      : "";

  return sendEmail({
    to,
    label: "order confirmation",
    subject: `Order confirmed — ${orderNumber}`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">Order ${escapeHtml(orderNumber)}</h1>
        <p>Your order is confirmed.</p>
        ${deliveryDetailsHtml}
        ${handoverHtml}
        ${deliveryCodeHtml}
        <table style="width:100%;border-collapse:collapse;margin:24px 0">
          ${itemsHtml}
          ${
            taxAmount <= 0
              ? `<tr><td style="padding:12px 0;border-top:1px solid #F6F1E9">Inclusive of tax</td><td style="padding:12px 0;border-top:1px solid #F6F1E9;text-align:right">—</td></tr>`
              : `<tr><td style="padding:12px 0;border-top:1px solid #F6F1E9">Tax</td><td style="padding:12px 0;border-top:1px solid #F6F1E9;text-align:right">${tax} CAD</td></tr>`
          }
          <tr><td style="padding:12px 0"><strong>Total</strong></td><td style="padding:12px 0;text-align:right"><strong>${total} CAD</strong></td></tr>
        </table>
        ${reviewHtml}
        ${policyLinks}
      </div>
    `,
  });
}

export async function sendGiftCardEmail({
  to,
  code,
  amount,
  note,
  recipientName,
  fromLabel,
  isRecipient = false,
  bcc,
}: {
  to: string;
  code: string;
  amount: string;
  note?: string | null;
  recipientName?: string;
  /** Purchaser display name or email shown to the recipient. */
  fromLabel?: string | null;
  isRecipient?: boolean;
  bcc?: string;
}) {
  const greeting = isRecipient
    ? recipientName
      ? `<p>Hi ${recipientName},</p>`
      : `<p>Hi there,</p>`
    : `<p>Thanks for your purchase.</p>`;

  const sender = fromLabel?.trim();
  const intro = isRecipient
    ? sender
      ? `<p><strong>${escapeHtml(sender)}</strong> sent you a ShiftsHappn e-gift card worth <strong>${amount}</strong>.</p>`
      : `<p>Someone sent you a ShiftsHappn e-gift card worth <strong>${amount}</strong>.</p>`
    : `<p>Your ShiftsHappn e-gift card is ready.</p>`;

  const noteBlock = note
    ? `<p style="margin:16px 0;padding:16px;background:#F6F1E9;border-radius:8px;color:#1C2B36"><em>${escapeHtml(note)}</em></p>`
    : "";

  const fromLine =
    isRecipient && sender
      ? `<p style="color:#666;font-size:14px">From: ${escapeHtml(sender)}</p>`
      : "";

  await sendEmail({
    to,
    bcc: bcc ? [bcc] : undefined,
    label: "gift card email",
    subject: isRecipient
      ? sender
        ? `${sender} sent you a ShiftsHappn gift card`
        : "You received a ShiftsHappn gift card"
      : "Your ShiftsHappn gift card",
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">ShiftsHappn e-gift card</h1>
        ${greeting}
        ${intro}
        ${fromLine}
        ${noteBlock}
        <p style="font-size:18px;margin:24px 0"><strong>Code:</strong> <code style="background:#F6F1E9;padding:8px 12px;border-radius:6px;font-size:16px">${escapeHtml(code)}</code></p>
        <p style="color:#666">Redeem this code at checkout on shiftshappn.com. Sign in with this email to see the gift under Account → Rewards.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail({
  to,
  resetUrl,
}: {
  to: string;
  resetUrl: string;
}): Promise<boolean> {
  return sendEmail({
    to,
    label: "password reset",
    subject: "Reset your shiftshappn password",
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">Reset your password</h1>
        <p>We received a request to reset the password for your shiftshappn account.</p>
        <p style="margin:28px 0">
          <a href="${escapeHtml(resetUrl)}"
             style="display:inline-block;padding:12px 20px;background:#1D4E78;color:#fff;text-decoration:none;border-radius:999px;font-weight:600">
            Choose a new password
          </a>
        </p>
        <p style="font-size:13px;color:#666">This link expires in 1 hour. If you didn’t ask for a reset, you can ignore this email.</p>
        <p style="font-size:12px;color:#999;word-break:break-all">${escapeHtml(resetUrl)}</p>
      </div>
    `,
  });
}

export async function sendShippingUpdateEmail({
  to,
  orderNumber,
  reviewTargets,
}: {
  to: string;
  orderNumber: string;
  reviewTargets?: Array<{ label: string; href: string }>;
}) {
  const appUrl = process.env.APP_URL ?? "http://localhost:5173";
  const reviewHtml =
    reviewTargets && reviewTargets.length > 0
      ? `<p style="margin:24px 0 8px">Once you’ve worn them on a shift:</p>
         ${reviewTargets
           .slice(0, 3)
           .map(
             (target) =>
               `<p style="margin:0 0 6px"><a href="${appUrl}${escapeHtml(target.href)}" style="color:#1D4E78">Review ${escapeHtml(target.label)} →</a></p>`
           )
           .join("")}`
      : "";

  await sendEmail({
    to,
    label: "shipping update",
    subject: `Your order ${orderNumber} has shipped`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1C2B36">
        <h1 style="color:#1D4E78;font-family:serif">Your scrubs are on the way</h1>
        <p>Order <strong>${escapeHtml(orderNumber)}</strong> has shipped. You'll receive tracking details shortly.</p>
        ${reviewHtml}
      </div>
    `,
  });
}
