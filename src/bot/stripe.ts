import Stripe from "stripe";
import { config } from "./config";
import {
  getUserByDiscordId,
  createUser,
  extendSubscription,
  getPendingPayment,
  deletePendingPayment,
} from "./database";

// Initialize Stripe client
let stripe: Stripe | null = null;

function getStripe(): Stripe {
  if (!stripe) {
    if (!config.stripeSecretKey) {
      throw new Error("Stripe is not configured");
    }
    stripe = new Stripe(config.stripeSecretKey);
  }
  return stripe;
}

export function isStripeConfigured(): boolean {
  return !!config.stripeSecretKey && !!config.stripePriceId;
}

/**
 * Create a Stripe Checkout session for purchasing a subscription
 */
export async function createCheckoutSession(discordId: string) {
  const s = getStripe();
  
  const session = await s.checkout.sessions.create({
    payment_method_types: ["card"],
    line_items: [
      {
        price: config.stripePriceId,
        quantity: 1,
      },
    ],
    mode: "payment", // one-time payment
    success_url: `${config.serverUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.serverUrl}/payment/cancel`,
    metadata: {
      discord_id: discordId,
    },
    expires_at: Math.floor(Date.now() / 1000) + (30 * 60), // 30 minutes
  });
  
  return session;
}

/**
 * Handle Stripe webhook events
 */
export async function handleStripeWebhook(body: string, signature: string): Promise<{ success: boolean; message: string }> {
  const s = getStripe();
  
  let event: Stripe.Event;
  
  try {
    event = s.webhooks.constructEvent(
      body,
      signature,
      config.stripeWebhookSecret
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return { success: false, message: "Invalid signature" };
  }
  
  // Handle the event
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      await handleSuccessfulPayment(session);
      break;
    }
    
    case "payment_intent.payment_failed": {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      console.log("Payment failed:", paymentIntent.id);
      break;
    }
    
    default:
      console.log(`Unhandled event type: ${event.type}`);
  }
  
  return { success: true, message: "OK" };
}

/**
 * Handle successful payment
 */
async function handleSuccessfulPayment(session: Stripe.Checkout.Session) {
  const discordId = session.metadata?.discord_id;
  
  if (!discordId) {
    console.error("No discord_id in session metadata:", session.id);
    return;
  }
  
  console.log(`Processing successful payment for Discord user: ${discordId}`);
  
  // Check if user exists
  let user = getUserByDiscordId(discordId);
  
  if (!user) {
    // Create a new user with a generated username/password
    const username = `user_${discordId.slice(-8)}`;
    const password = generateRandomPassword();
    user = createUser(username, password, discordId);
    console.log(`Created new user: ${username} for Discord: ${discordId}`);
  }
  
  // Extend subscription
  extendSubscription(user.id, config.subscriptionDays);
  console.log(`Extended subscription for user ${user.username} by ${config.subscriptionDays} days`);
  
  // Clean up pending payment
  deletePendingPayment(session.id);
}

/**
 * Verify a session was paid (for success page)
 */
export async function verifySession(sessionId: string): Promise<boolean> {
  try {
    const s = getStripe();
    const session = await s.checkout.sessions.retrieve(sessionId);
    return session.payment_status === "paid";
  } catch {
    return false;
  }
}

function generateRandomPassword(): string {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let password = "";
  for (let i = 0; i < 12; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
}
