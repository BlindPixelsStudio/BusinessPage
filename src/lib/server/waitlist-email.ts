import apps from "../../data/apps.json";
import welcomeTemplate from "../../emails/cursor-cane-welcome.html?raw";
import type { WaitlistSignup } from "./data-access";

const SITE_URL = "https://blindpixelsstudio.com";

type EmailConfiguration = {
  apiKey: string;
  from: string;
};

export class EmailConfigurationError extends Error {
  constructor() {
    super("Waitlist email requires RESEND_API_KEY and WAITLIST_FROM_EMAIL (or CONTACT_FROM_EMAIL).");
    this.name = "EmailConfigurationError";
  }
}

export function getWaitlistEmailConfiguration(): EmailConfiguration {
  const apiKey = process.env.RESEND_API_KEY || import.meta.env.RESEND_API_KEY;
  const from = process.env.WAITLIST_FROM_EMAIL || import.meta.env.WAITLIST_FROM_EMAIL ||
    process.env.CONTACT_FROM_EMAIL || import.meta.env.CONTACT_FROM_EMAIL;
  if (!apiKey || !from || /[\r\n]/.test(from) || !from.includes("@")) {
    throw new EmailConfigurationError();
  }
  return { apiKey, from };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export async function sendWaitlistReceipt(
  signup: WaitlistSignup,
  config: EmailConfiguration,
): Promise<void> {
  const unsubscribeUrl = `${SITE_URL}/cursor-cane/unsubscribe?token=${signup.unsubscribe_token}`;
  const oneClickUrl = `${SITE_URL}/api/cursor-cane/unsubscribe?token=${signup.unsubscribe_token}`;
  const availableApps = apps.filter((app) =>
    ["Live", "Beta"].includes(app.status) && app.primary.href !== "/contact");
  const links = availableApps.map((app) => ({
    title: app.title,
    description: app.tagline,
    url: new URL(app.primary.href, SITE_URL).href,
  }));
  const text = [
    "You're on the Cursor Cane waitlist.",
    "Thanks for signing up! We'll email you when Cursor Cane is ready to try. No further action is needed.",
    "While you wait, here are other Blind Pixels Studio apps you can use:",
    ...links.map((app) => `${app.title}: ${app.description}\n${app.url}`),
    `Unsubscribe from Cursor Cane waitlist emails: ${unsubscribeUrl}`,
    "If you didn't sign up, you can unsubscribe using the link above.",
    `Privacy policy: ${SITE_URL}/privacy`,
    "Blind Pixels Studio",
  ].join("\n\n");
  const appRegion = /<!-- apps:start -->[\s\S]*?<!-- apps:end -->/;
  if (!appRegion.test(welcomeTemplate) || !welcomeTemplate.includes("{{unsubscribeUrl}}")) {
    throw new Error("Waitlist email template is missing its app region or unsubscribe URL.");
  }
  const html = welcomeTemplate
    .replace(appRegion, () => links.map((app) =>
      `<li class="app-card" style="margin:0 0 16px;padding:20px;background-color:#14213d;border:1px solid #475569;border-radius:10px;">
<h3 style="margin:0 0 8px;font-size:20px;line-height:28px;"><a style="color:#a5f3fc;text-decoration:underline;" href="${escapeHtml(app.url)}">${escapeHtml(app.title)}</a></h3>
<p style="margin:0;color:#e2e8f0;font-size:18px;line-height:28px;">${escapeHtml(app.description)}</p>
</li>`,
    ).join("\n"))
    .replaceAll("{{unsubscribeUrl}}", escapeHtml(unsubscribeUrl));
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "content-type": "application/json",
      "Idempotency-Key": `cursor-cane-receipt/${signup.unsubscribe_token}`,
    },
    body: JSON.stringify({
      from: config.from,
      to: [signup.email],
      subject: "You're on the Cursor Cane waitlist",
      text,
      html,
      headers: {
        "List-Unsubscribe": `<${oneClickUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Waitlist email provider returned HTTP ${response.status}.`);
  }
  const result: unknown = await response.json();
  if (typeof result !== "object" || result === null || !("id" in result) || typeof result.id !== "string") {
    throw new Error("Waitlist email provider returned an invalid response.");
  }
}
