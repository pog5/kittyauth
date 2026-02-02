import {
  createBot,
  Intents,
  InteractionTypes,
  InteractionResponseTypes,
  ApplicationCommandOptionTypes,
  MessageFlags,
} from "@discordeno/bot";
import { config, validateConfig } from "./config";
import { handleUserCommand } from "./commands/user";
import { handleAdminCommand } from "./commands/admin";
import { handleMenuCommand, handleMenuComponent, handleMenuModal } from "./commands/menu";
import { getUsersExpiringWithin, cleanupRateLimits } from "./database";

validateConfig();

// Create the bot with desired properties
export const bot = createBot({
  token: config.discordToken,
  intents: Intents.Guilds,
  desiredProperties: {
    interaction: {
      id: true,
      type: true,
      data: true,
      token: true,
      user: true,
      member: true,
      guildId: true,
      channelId: true,
    },
    user: {
      id: true,
      username: true,
    },
    member: {
      id: true,
      roles: true,
    },
  },
  events: {
    ready: (payload) => {
      console.log(`✅ Discord bot ready!`);
      registerCommands();
    },
    interactionCreate: async (interaction) => {
      await handleInteraction(interaction);
    },
  },
});

// Register slash commands
async function registerCommands() {
  const commands = [
    // ---------- Test Command ----------
    {
      name: "ping",
      description: "Test if the bot is responding",
    },
    // ---------- Menu Command ----------
    {
      name: "menu",
      description: "Open the interactive KittyAuth menu",
    },
    // ---------- User Commands ----------
    {
      name: "status",
      description: "View your account status and subscription info",
    },
    {
      name: "reset-hwid",
      description: "Reset your hardware ID (limited uses per month)",
    },
    {
      name: "change-password",
      description: "Change your account password",
      options: [
        {
          name: "new_password",
          description: "Your new password",
          type: ApplicationCommandOptionTypes.String,
          required: true,
        },
      ],
    },
    {
      name: "buy",
      description: "Purchase a subscription",
    },
    {
      name: "link",
      description: "Link your Discord to an existing account",
      options: [
        {
          name: "username",
          description: "Your account username",
          type: ApplicationCommandOptionTypes.String,
          required: true,
        },
        {
          name: "password",
          description: "Your account password",
          type: ApplicationCommandOptionTypes.String,
          required: true,
        },
      ],
    },
    // ---------- Admin Commands ----------
    {
      name: "admin",
      description: "Admin commands",
      options: [
        {
          name: "user",
          description: "Manage users",
          type: ApplicationCommandOptionTypes.SubCommandGroup,
          options: [
            {
              name: "create",
              description: "Create a new user",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
                {
                  name: "password",
                  description: "Password",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
                {
                  name: "discord_id",
                  description: "Discord user ID to link",
                  type: ApplicationCommandOptionTypes.String,
                  required: false,
                },
              ],
            },
            {
              name: "delete",
              description: "Delete a user",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username to delete",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
            {
              name: "info",
              description: "View user info",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username to lookup",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
            {
              name: "set-password",
              description: "Set a user's password",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
                {
                  name: "password",
                  description: "New password",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
            {
              name: "list",
              description: "List all users or search",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "search",
                  description: "Search query",
                  type: ApplicationCommandOptionTypes.String,
                  required: false,
                },
              ],
            },
          ],
        },
        {
          name: "hwid",
          description: "Manage HWIDs",
          type: ApplicationCommandOptionTypes.SubCommandGroup,
          options: [
            {
              name: "set",
              description: "Set a user's HWID",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
                {
                  name: "hwid",
                  description: "Hardware ID fingerprint",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
            {
              name: "clear",
              description: "Clear a user's HWID",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
          ],
        },
        {
          name: "subscription",
          description: "Manage subscriptions",
          type: ApplicationCommandOptionTypes.SubCommandGroup,
          options: [
            {
              name: "give",
              description: "Give subscription days to a user",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
                {
                  name: "days",
                  description: "Number of days to add",
                  type: ApplicationCommandOptionTypes.Integer,
                  required: true,
                },
              ],
            },
            {
              name: "remove",
              description: "Remove subscription from a user",
              type: ApplicationCommandOptionTypes.SubCommand,
              options: [
                {
                  name: "username",
                  description: "Username",
                  type: ApplicationCommandOptionTypes.String,
                  required: true,
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  try {
    await bot.helpers.upsertGlobalApplicationCommands(commands);
    console.log("✅ Slash commands registered globally");
  } catch (error) {
    console.error("Failed to register commands:", error);
  }
}

// Handle interactions
async function handleInteraction(interaction: any) {
  // Debug: log the interaction
//   console.log("Received interaction type:", interaction.type, "data:", interaction.data?.name || interaction.data?.customId);
  
  const interactionType = interaction.type;
  
  try {
    // Handle button/select menu interactions
    if (interactionType === InteractionTypes.MessageComponent) {
      const customId = interaction.data?.customId;
      if (customId?.startsWith("menu_") || customId?.startsWith("admin_") || customId?.startsWith("confirm_") || customId?.startsWith("cancel_")) {
        await handleMenuComponent(bot, interaction);
      }
      return;
    }
    
    // Handle modal submissions
    if (interactionType === InteractionTypes.ModalSubmit) {
      const customId = interaction.data?.customId;
      if (customId?.startsWith("modal_")) {
        await handleMenuModal(bot, interaction);
      }
      return;
    }
    
    // Handle slash commands
    if (interactionType !== InteractionTypes.ApplicationCommand) return;
    
    const commandName = interaction.data?.name;
    if (!commandName) return;
    
    // Ping command for testing
    if (commandName === "ping") {
      await respondEphemeral(bot, interaction, "🏓 Pong! Bot is working.");
      return;
    }
    
    // Menu command
    if (commandName === "menu") {
      await handleMenuCommand(bot, interaction);
      return;
    }
    
    // Admin commands
    if (commandName === "admin") {
      await handleAdminCommand(bot, interaction);
      return;
    }
    
    // User commands
    await handleUserCommand(bot, interaction);
  } catch (error) {
    console.error("Error handling interaction:", error);
    try {
      await respondEphemeral(bot, interaction, "❌ An error occurred. Please try again.");
    } catch (e) {
      console.error("Failed to send error response:", e);
    }
  }
}

// Helper to send ephemeral response
export async function respondEphemeral(b: any, interaction: any, content: string) {
  console.log("Sending ephemeral response to interaction:", interaction.id);
  try {
    await b.helpers.sendInteractionResponse(interaction.id, interaction.token, {
      type: InteractionResponseTypes.ChannelMessageWithSource,
      data: {
        content,
        flags: MessageFlags.Ephemeral,
      },
    });
    console.log("Response sent successfully");
  } catch (error) {
    console.error("Error sending interaction response:", error);
    throw error;
  }
}

// Start the bot
export function startDiscordBot() {
  console.log("Starting Discord bot...");
  bot.start();
  
  // Start subscription reminder check (every hour)
  setInterval(checkSubscriptionReminders, 60 * 60 * 1000);
  // Start rate limit cleanup (every 5 minutes)
  setInterval(cleanupRateLimits, 5 * 60 * 1000);
  
  // Initial check after 30 seconds (give time for bot to be ready)
  setTimeout(checkSubscriptionReminders, 30 * 1000);
}

// Send DMs to users whose subscription expires within 24 hours
async function checkSubscriptionReminders() {
//   console.log("Checking subscription reminders...");
  
  try {
    // Get users expiring within 24 hours
    const expiringUsers = getUsersExpiringWithin(24);
    
    for (const user of expiringUsers) {
      if (!user.discord_id) continue;
      
      try {
        // Create DM channel
        const dmChannel = await bot.helpers.getDmChannel(BigInt(user.discord_id));
        
        const expiryDate = new Date(user.subscription_expires_at! * 1000);
        const hoursLeft = Math.round((user.subscription_expires_at! - Math.floor(Date.now() / 1000)) / 3600);
        
        await bot.helpers.sendMessage(dmChannel.id, {
          embeds: [{
            title: "⚠️ Subscription Expiring Soon!",
            description: `Your subscription expires in **${hoursLeft} hours** (${expiryDate.toLocaleDateString()}).\n\nUse \`/menu\` to renew your subscription!`,
            color: 0xf39c12,
          }],
        });
        
        console.log(`Sent expiry reminder to user ${user.username} (${user.discord_id})`);
      } catch (e) {
        // User may have DMs disabled or left the server
        console.log(`Could not send reminder to ${user.username}: ${e}`);
      }
    }
  } catch (error) {
    console.error("Error checking subscription reminders:", error);
  }
}
