import { respondEphemeral } from "../bot";
import { config } from "../config";
import {
  getUserByDiscordId,
  getUserByUsername,
  isSubscriptionActive,
  resetHwid,
  getResetsRemaining,
  updateUserPassword,
  linkDiscordToUser,
  createPendingPayment,
  type User,
} from "../database";
import { createCheckoutSession } from "../stripe";

export async function handleUserCommand(bot: any, interaction: any) {
  const commandName = interaction.data?.name;
  
  // In discordeno v21, user id is a bigint
  let userId: string | undefined;
  if (interaction.user?.id) {
    userId = String(interaction.user.id);
  } else if (interaction.member?.id) {
    userId = String(interaction.member.id);
  }
  
  if (!userId) {
    await respondEphemeral(bot, interaction, "❌ Could not identify user.");
    return;
  }
  
  switch (commandName) {
    case "status":
      await handleStatus(bot, interaction, userId);
      break;
    case "reset-hwid":
      await handleResetHwid(bot, interaction, userId);
      break;
    case "change-password":
      await handleChangePassword(bot, interaction, userId);
      break;
    case "buy":
      await handleBuy(bot, interaction, userId);
      break;
    case "link":
      await handleLink(bot, interaction, userId);
      break;
    default:
      await respondEphemeral(bot, interaction, "❌ Unknown command.");
  }
}

// ---------- /status ----------
async function handleStatus(bot: any, interaction: any, discordId: string) {
  const user = getUserByDiscordId(discordId);
  
  if (!user) {
    await respondEphemeral(bot, interaction, 
      "❌ No account linked to your Discord.\n\n" +
      "Use `/link` to link an existing account, or `/buy` to purchase a new subscription."
    );
    return;
  }
  
  const isActive = isSubscriptionActive(user);
  const expiryDate = user.subscription_expires_at 
    ? new Date(user.subscription_expires_at * 1000).toLocaleDateString()
    : "Never";
  const resetsRemaining = getResetsRemaining(user.id);
  
  const status = [
    "📋 **Account Status**",
    "",
    `**Username:** \`${user.username}\``,
    `**Subscription:** ${isActive ? "✅ Active" : "❌ Expired/None"}`,
    `**Expires:** ${expiryDate}`,
    `**HWID:** ${user.hardware_id ? `\`${user.hardware_id.slice(0, 16)}...\`` : "Not set"}`,
    `**HWID Resets Remaining:** ${resetsRemaining}/${config.hwidResetsPerPeriod} (resets every ${config.hwidResetPeriodDays} days)`,
    "",
    `*Account created: ${new Date(user.created_at * 1000).toLocaleDateString()}*`,
  ].join("\n");
  
  await respondEphemeral(bot, interaction, status);
}

// ---------- /reset-hwid ----------
async function handleResetHwid(bot: any, interaction: any, discordId: string) {
  const user = getUserByDiscordId(discordId);
  
  if (!user) {
    await respondEphemeral(bot, interaction, "❌ No account linked to your Discord. Use `/link` first.");
    return;
  }
  
  if (!isSubscriptionActive(user)) {
    await respondEphemeral(bot, interaction, "❌ You need an active subscription to reset your HWID.");
    return;
  }
  
  const resetsRemaining = getResetsRemaining(user.id);
  
  if (resetsRemaining <= 0) {
    await respondEphemeral(bot, interaction, 
      `❌ You have no HWID resets remaining.\n\nResets refresh every ${config.hwidResetPeriodDays} days.`
    );
    return;
  }
  
  const success = resetHwid(user.id);
  
  if (success) {
    await respondEphemeral(bot, interaction, 
      `✅ HWID reset successfully!\n\nYou have **${resetsRemaining - 1}** resets remaining this period.`
    );
  } else {
    await respondEphemeral(bot, interaction, "❌ Failed to reset HWID. Please try again.");
  }
}

// ---------- /change-password ----------
async function handleChangePassword(bot: any, interaction: any, discordId: string) {
  const user = getUserByDiscordId(discordId);
  
  if (!user) {
    await respondEphemeral(bot, interaction, "❌ No account linked to your Discord. Use `/link` first.");
    return;
  }
  
  const options = interaction.data?.options;
  const newPassword = options?.find((o: any) => o.name === "new_password")?.value as string;
  
  if (!newPassword || newPassword.length < 4) {
    await respondEphemeral(bot, interaction, "❌ Password must be at least 4 characters.");
    return;
  }
  
  updateUserPassword(user.id, newPassword);
  
  await respondEphemeral(bot, interaction, "✅ Password changed successfully!");
}

// ---------- /buy ----------
async function handleBuy(bot: any, interaction: any, discordId: string) {
  if (!config.stripeSecretKey) {
    await respondEphemeral(bot, interaction, "❌ Payments are not configured. Please contact an admin.");
    return;
  }
  
  try {
    const session = await createCheckoutSession(discordId);
    
    if (!session?.url) {
      await respondEphemeral(bot, interaction, "❌ Failed to create payment session. Please try again.");
      return;
    }
    
    // Store pending payment
    createPendingPayment(session.id, discordId);
    
    await respondEphemeral(bot, interaction, 
      `🛒 **Purchase Subscription**\n\n` +
      `Click the link below to complete your purchase:\n\n` +
      `🔗 ${session.url}\n\n` +
      `*This link expires in 30 minutes.*`
    );
  } catch (error) {
    console.error("Failed to create checkout session:", error);
    await respondEphemeral(bot, interaction, "❌ Failed to create payment link. Please try again later.");
  }
}

// ---------- /link ----------
async function handleLink(bot: any, interaction: any, discordId: string) {
  // Check if already linked
  const existingUser = getUserByDiscordId(discordId);
  if (existingUser) {
    await respondEphemeral(bot, interaction, 
      `❌ Your Discord is already linked to account \`${existingUser.username}\`.\n\n` +
      `Contact an admin if you need to unlink it.`
    );
    return;
  }
  
  const options = interaction.data?.options;
  const username = options?.find((o: any) => o.name === "username")?.value as string;
  const password = options?.find((o: any) => o.name === "password")?.value as string;
  
  if (!username || !password) {
    await respondEphemeral(bot, interaction, "❌ Please provide both username and password.");
    return;
  }
  
  const user = getUserByUsername(username);
  
  if (!user) {
    await respondEphemeral(bot, interaction, "❌ Account not found.");
    return;
  }
  
  if (user.password !== password) {
    await respondEphemeral(bot, interaction, "❌ Invalid password.");
    return;
  }
  
  if (user.discord_id && user.discord_id !== discordId) {
    await respondEphemeral(bot, interaction, "❌ This account is already linked to another Discord user.");
    return;
  }
  
  linkDiscordToUser(user.id, discordId);
  
  await respondEphemeral(bot, interaction, `✅ Successfully linked to account \`${username}\`!`);
}
