// Bot Configuration
export const config = {
  // Discord
  discordToken: process.env.DISCORD_TOKEN || "",
  discordAppId: process.env.DISCORD_APP_ID || "",
  
  // Admin user IDs (Discord snowflakes)
  adminUserIds: (process.env.ADMIN_USER_IDS || "").split(",").filter(Boolean),
  
  // Stripe
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  stripePriceId: process.env.STRIPE_PRICE_ID || "", // Your product price ID
  
  // HWID Reset Limits
  hwidResetsPerPeriod: parseInt(process.env.HWID_RESETS_PER_PERIOD || "3"),
  hwidResetPeriodDays: parseInt(process.env.HWID_RESET_PERIOD_DAYS || "30"), // 30 = monthly, 7 = weekly
  
  // Subscription durations (in days)
  subscriptionDays: parseInt(process.env.SUBSCRIPTION_DAYS || "30"),
  
  // Server URL for Stripe callbacks
  serverUrl: process.env.SERVER_URL || "http://localhost:3000",
};

// Validate required config
export function validateConfig() {
  const required = ["discordToken", "discordAppId"] as const;
  const missing = required.filter((key) => !config[key]);
  
  if (missing.length > 0) {
    console.error("Missing required config:", missing.join(", "));
    console.error("Set these environment variables:");
    console.error("  DISCORD_TOKEN, DISCORD_APP_ID");
    process.exit(1);
  }
  
  if (config.adminUserIds.length === 0) {
    console.warn("WARNING: No admin user IDs configured. Set ADMIN_USER_IDS env var.");
  }
  
  if (!config.stripeSecretKey) {
    console.warn("WARNING: Stripe not configured. Payment features disabled.");
  }
}
