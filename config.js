// Supabase connection details (the anon key is meant to be public).
// NEVER paste the "service_role" key here.
window.APP_CONFIG = {
  SUPABASE_URL: "https://lfgcqsdivjqzooetpcwc.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmZ2Nxc2Rpdmpxem9vZXRwY3djIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NDQ0ODIsImV4cCI6MjExMjAyMDQ4Mn0.xBViG0ND_-3I_1yb2Pxxw7XnG-S_Mdouc0HdQpm6-VM",

  // Selling the app
  APP_NAME: "KyuConnect",                // shown on the login screen and in emails
  PRICE_TEXT: "$39 per month",           // shown on the web only (never in the Android app); match your Stripe price
  TRIAL_DAYS: 14,                        // keep the same as trial_ends in upgrade.sql
  SUPPORT_EMAIL: "kyusupport@gmail.com",                     // e.g. "support@chizsites.com"
  PRIVACY_URL: "privacy.html",
  MEMBER_AUTOPAY: false                  // per-dojo Stripe autopay; turn on once Stripe Connect is built
};
