import { createClient } from "@supabase/supabase-js";

const projectUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  "https://fwunwiawdeolpguwaxhj.supabase.co";

const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_GQGGGKXNGyEZhxXVzZuYUA_coD1GGea";

export const supabaseConfigured = Boolean(projectUrl && publishableKey);

// Public publishable key only. Never use a service-role or secret key in this client.
export const supabase = createClient(projectUrl, publishableKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
});