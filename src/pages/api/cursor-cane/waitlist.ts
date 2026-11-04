import type { APIRoute } from "astro";
import {
  addCursorCaneWaitlistEmail,
  DatabaseConfigurationError,
  markWaitlistReceiptSent,
} from "../../../lib/server/data-access";
import {
  EmailConfigurationError,
  getWaitlistEmailConfiguration,
  sendWaitlistReceipt,
} from "../../../lib/server/waitlist-email";

export const prerender = false;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function jsonResponse(body: Record<string, string>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export const POST: APIRoute = async ({ request }) => {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    typeof body.email !== "string"
  ) {
    return jsonResponse({ error: "invalid_email" }, 400);
  }

  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return jsonResponse({ error: "invalid_email" }, 400);
  }

  try {
    const emailConfiguration = getWaitlistEmailConfiguration();
    const result = await addCursorCaneWaitlistEmail(email);
    if (!result) {
      return jsonResponse({ error: "already_signed_up" }, 409);
    }
    try {
      await sendWaitlistReceipt(result, emailConfiguration);
      await markWaitlistReceiptSent(result.unsubscribe_token);
    } catch {
      console.error("Cursor Cane signup saved, but receipt delivery or status update failed.");
      return jsonResponse({ error: "receipt_failed" }, 502);
    }
  } catch (error) {
    if (error instanceof EmailConfigurationError) {
      console.error(error.message);
      return jsonResponse({ error: "waitlist_unavailable" }, 503);
    }
    if (error instanceof DatabaseConfigurationError) {
      console.error("Cursor Cane waitlist database is not configured.");
      return jsonResponse({ error: "waitlist_unavailable" }, 503);
    }
    const code = typeof error === "object" && error !== null && "code" in error
      ? error.code
      : "unknown";
    console.error("Unable to save Cursor Cane waitlist signup. Database error code:", code);
    return jsonResponse({ error: "waitlist_unavailable" }, 500);
  }

  return jsonResponse({ status: "joined" }, 201);
};
