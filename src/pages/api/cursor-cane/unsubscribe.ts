import type { APIRoute } from "astro";
import {
  UNSUBSCRIBE_TOKEN_PATTERN,
  unsubscribeCursorCaneEmail,
} from "../../../lib/server/data-access";

export const prerender = false;

export const POST: APIRoute = async ({ url }) => {
  const token = url.searchParams.get("token");
  const headers = { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" };
  if (!token || !UNSUBSCRIBE_TOKEN_PATTERN.test(token)) {
    return new Response("Invalid unsubscribe link.", { status: 400, headers });
  }
  try {
    const found = await unsubscribeCursorCaneEmail(token);
    return new Response(found ? "You have been unsubscribed." : "Invalid unsubscribe link.", {
      status: found ? 200 : 404,
      headers,
    });
  } catch {
    console.error("Cursor Cane unsubscribe database operation failed.");
    return new Response("Unable to unsubscribe right now. Please try again.", { status: 503, headers });
  }
};
