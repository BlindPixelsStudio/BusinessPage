import { createClient } from "@supabase/supabase-js";

export type WaitlistSignup = {
  email: string;
  unsubscribe_token: string;
  receipt_sent_at: string | null;
  unsubscribed_at: string | null;
};

type Database = {
  public: {
    Tables: {
      cursor_cane_waitlist: {
        Row: WaitlistSignup & { created_at: string };
        Insert: { email: string; created_at?: string };
        Update: { receipt_sent_at?: string; unsubscribed_at?: string };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

export class DatabaseConfigurationError extends Error {
  constructor() {
    super("Supabase requires SUPABASE_URL and SUPABASE_KEY.");
    this.name = "DatabaseConfigurationError";
  }
}

function getDatabase() {
  const url = process.env.SUPABASE_URL || import.meta.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_KEY || import.meta.env.SUPABASE_KEY;

  if (!url || !secretKey) {
    throw new DatabaseConfigurationError();
  }

  return createClient<Database>(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export async function addCursorCaneWaitlistEmail(
  email: string,
): Promise<WaitlistSignup | null> {
  const database = getDatabase();
  const normalizedEmail = email.trim().toLowerCase();
  const columns = "email, unsubscribe_token, receipt_sent_at, unsubscribed_at";
  const { data, error } = await database
    .from("cursor_cane_waitlist")
    .insert({ email: normalizedEmail })
    .select(columns)
    .single();

  if (error?.code === "23505") {
    // Only the original address may retry a receipt that has not been sent.
    const { data: pending, error: lookupError } = await database
      .from("cursor_cane_waitlist")
      .select(columns)
      .eq("email", normalizedEmail)
      .is("receipt_sent_at", null)
      .is("unsubscribed_at", null)
      .maybeSingle();
    if (lookupError) throw lookupError;
    return pending;
  }
  if (error) {
    throw error;
  }

  return data;
}

export async function markWaitlistReceiptSent(token: string): Promise<void> {
  const { error } = await getDatabase()
    .from("cursor_cane_waitlist")
    .update({ receipt_sent_at: new Date().toISOString() })
    .eq("unsubscribe_token", token);
  if (error) throw error;
}

export const UNSUBSCRIBE_TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function unsubscribeCursorCaneEmail(token: string): Promise<boolean> {
  const { data, error } = await getDatabase()
    .from("cursor_cane_waitlist")
    .update({ unsubscribed_at: new Date().toISOString() })
    .eq("unsubscribe_token", token)
    .select("unsubscribe_token");
  if (error) throw error;
  return data.length > 0;
}
