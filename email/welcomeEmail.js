const path = require("path");
require("dotenv").config();

const BRAND = {
  name: "Vendora",
  primary: "#4338CA",
  accent: "#F59E0B",
  background: "#EEF0FF",
  footer: "#1E1B4B",
  supportEmail: process.env.APP_MAIL,
};

const COPY = {
  subject: "Welcome to Vendora — your marketplace starts here",
  intro:
    "Your account is ready. Discover great finds, grow your business, or get moving with deliveries — Vendora brings it all together.",
  closing:
    "Glad to have you here. Reply to this email any time — a real person reads it.",
};

const FEATURES = [
  {
    emoji: "🛍️",
    title: "Browse",
    line: "Find something you’ll love.",
    bg: "#EEF0FF",
  },
  {
    emoji: "🏪",
    title: "Sell",
    line: "Bring your shop to more people.",
    bg: "#FEF3C7",
  },
  {
    emoji: "🛵",
    title: "Deliver",
    line: "Earn while you’re on the move.",
    bg: "#DCFCE7",
  },
  {
    emoji: "📦",
    title: "Track",
    line: "Follow every order along the way.",
    bg: "#FCE7F3",
  },
];

const escapeHtml = (value) =>
  String(value || "there").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );

function welcomeEmail({ firstName } = {}) {
  const name = escapeHtml(firstName);
  const cards = FEATURES.map(
    (feature, index) => `
    <td width="50%" valign="top" style="padding:${index < 2 ? "0 6px 12px" : "0 6px 0"};">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${feature.bg};border-radius:14px;">
        <tr><td style="padding:16px 14px;font-family:Arial,sans-serif;color:#1f2937;">
          <div style="font-size:24px;line-height:30px;">${feature.emoji}</div>
          <div style="font-size:16px;font-weight:bold;line-height:24px;margin-top:5px;">${feature.title}</div>
          <div style="font-size:13px;line-height:19px;color:#4b5563;margin-top:2px;">${feature.line}</div>
        </td></tr>
      </table>
    </td>${index % 2 === 1 && index < 3 ? "</tr><tr>" : ""}`,
  ).join("");
  const text = `Welcome aboard, ${String(firstName || "there")}!\n\nYour Vendora account is activated. Discover great finds, grow your business, or get moving with deliveries — Vendora brings it all together.\n\nStart exploring: ${BRAND.exploringUrl}\n\nBrowse: Find something you’ll love.\nSell: Bring your shop to more people.\nDeliver: Earn while you’re on the move.\nTrack: Follow every order along the way.\n\n${COPY.closing}\n— The Vendora team\n\nSupport: ${BRAND.supportEmail}\n© ${new Date().getFullYear()} Vendora`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 10px;background:${BRAND.background};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;">
    <tr><td><img src="cid:vendora-hero" width="560" alt="Vendora Marketplace: Buy. Sell. Deliver. Everything you need, in one place." style="display:block;width:100%;max-width:560px;height:auto;border:0;"></td></tr>
    <tr><td style="padding:28px 32px 30px;font-family:Arial,sans-serif;color:#374151;">
      <div style="display:inline-block;background:#DCFCE7;color:#166534;border-radius:20px;padding:7px 13px;font-size:12px;font-weight:bold;">✓ Account activated</div>
      <h1 style="font-family:Georgia,serif;font-size:30px;line-height:38px;color:#111827;margin:18px 0 10px;font-weight:normal;">Welcome aboard, <span style="color:${BRAND.primary};font-weight:bold;">${name}</span>!</h1>
      <p style="font-size:15px;line-height:24px;color:#6b7280;margin:0 0 22px;">${COPY.intro}</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;"><tr><td bgcolor="${BRAND.primary}" style="border-radius:10px;"><a href="${BRAND.exploringUrl}" style="display:inline-block;padding:13px 21px;font-family:Arial,sans-serif;font-size:15px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none;">Start exploring →</a></td></tr></table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>${cards}</tr></table>
      <p style="font-size:14px;line-height:22px;color:#4b5563;margin:26px 0 12px;">${COPY.closing}</p>
      <p style="font-family:Georgia,serif;font-size:15px;color:#111827;margin:0;">— The Vendora team</p>
    </td></tr>
    <tr><td align="center" style="background:${BRAND.footer};padding:22px 20px;font-family:Arial,sans-serif;color:#e0e7ff;">
      <div style="font-family:Georgia,serif;font-weight:bold;font-size:20px;color:#ffffff;">Vendora</div>
      <div style="font-size:12px;line-height:20px;margin-top:7px;"><br>© ${new Date().getFullYear()} Vendora. All rights reserved.</div>
    </td></tr>
  </table></td></tr></table></body></html>`;
  return {
    subject: COPY.subject,
    text,
    html,
    attachments: [
      {
        filename: "vendora-hero.png",
        path: path.join(__dirname, "vendora-hero.png"),
        cid: "vendora-hero",
      },
    ],
  };
}

module.exports = welcomeEmail;
