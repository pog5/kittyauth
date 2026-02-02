import { respondEphemeral } from "../bot";
import { config } from "../config";
import {
  getUserByUsername,
  createUser,
  deleteUser,
  updateUserPassword,
  updateUserHwid,
  extendSubscription,
  setSubscriptionExpiry,
  searchUsers,
  getAllUsers,
  isSubscriptionActive,
  type User,
} from "../database";

export async function handleAdminCommand(bot: any, interaction: any) {
  // In discordeno v21, user id is a bigint
  let userId: string | undefined;
  if (interaction.user?.id) {
    userId = String(interaction.user.id);
  } else if (interaction.member?.id) {
    userId = String(interaction.member.id);
  }
  
  if (!userId || !config.adminUserIds.includes(userId)) {
    await respondEphemeral(bot, interaction, "❌ You don't have permission to use admin commands.");
    return;
  }
  
  const options = interaction.data?.options;
  if (!options || options.length === 0) {
    await respondEphemeral(bot, interaction, "❌ Invalid command.");
    return;
  }
  
  const subCommandGroup = options[0];
  const subCommand = subCommandGroup.options?.[0];
  
  if (!subCommand) {
    await respondEphemeral(bot, interaction, "❌ Invalid command.");
    return;
  }
  
  const subCommandName = subCommand.name;
  const subCommandOptions = subCommand.options || [];
  
  const getOption = (name: string) => subCommandOptions.find((o: any) => o.name === name)?.value;
  
  switch (subCommandGroup.name) {
    case "user":
      await handleUserSubcommand(bot, interaction, subCommandName, getOption);
      break;
    case "hwid":
      await handleHwidSubcommand(bot, interaction, subCommandName, getOption);
      break;
    case "subscription":
      await handleSubscriptionSubcommand(bot, interaction, subCommandName, getOption);
      break;
    default:
      await respondEphemeral(bot, interaction, "❌ Unknown subcommand group.");
  }
}

// ---------- User Subcommands ----------
async function handleUserSubcommand(
  bot: any,
  interaction: any,
  subCommand: string,
  getOption: (name: string) => unknown
) {
  switch (subCommand) {
    case "create": {
      const username = getOption("username") as string;
      const password = getOption("password") as string;
      const discordId = getOption("discord_id") as string | undefined;
      
      if (!username || !password) {
        await respondEphemeral(bot, interaction, "❌ Username and password are required.");
        return;
      }
      
      const existing = getUserByUsername(username);
      if (existing) {
        await respondEphemeral(bot, interaction, `❌ User \`${username}\` already exists.`);
        return;
      }
      
      try {
        const user = createUser(username, password, discordId);
        await respondEphemeral(bot, interaction, 
          `✅ User created!\n\n` +
          `**Username:** \`${user.username}\`\n` +
          `**Password:** \`${password}\`\n` +
          `**Discord:** ${discordId ? `<@${discordId}>` : "Not linked"}`
        );
      } catch (error) {
        await respondEphemeral(bot, interaction, `❌ Failed to create user: ${error}`);
      }
      break;
    }
    
    case "delete": {
      const username = getOption("username") as string;
      const user = getUserByUsername(username);
      
      if (!user) {
        await respondEphemeral(bot, interaction, `❌ User \`${username}\` not found.`);
        return;
      }
      
      deleteUser(user.id);
      await respondEphemeral(bot, interaction, `✅ User \`${username}\` deleted.`);
      break;
    }
    
    case "info": {
      const username = getOption("username") as string;
      const user = getUserByUsername(username);
      
      if (!user) {
        await respondEphemeral(bot, interaction, `❌ User \`${username}\` not found.`);
        return;
      }
      
      const isActive = isSubscriptionActive(user);
      const expiryDate = user.subscription_expires_at 
        ? new Date(user.subscription_expires_at * 1000).toLocaleString()
        : "Never";
      
      const info = [
        `📋 **User Info: ${user.username}**`,
        "",
        `**ID:** ${user.id}`,
        `**Discord:** ${user.discord_id ? `<@${user.discord_id}>` : "Not linked"}`,
        `**Password:** \`${user.password}\``,
        `**HWID:** ${user.hardware_id ? `\`${user.hardware_id}\`` : "Not set"}`,
        `**Subscription:** ${isActive ? "✅ Active" : "❌ Expired/None"}`,
        `**Expires:** ${expiryDate}`,
        `**Created:** ${new Date(user.created_at * 1000).toLocaleString()}`,
        `**Updated:** ${new Date(user.updated_at * 1000).toLocaleString()}`,
      ].join("\n");
      
      await respondEphemeral(bot, interaction, info);
      break;
    }
    
    case "set-password": {
      const username = getOption("username") as string;
      const password = getOption("password") as string;
      const user = getUserByUsername(username);
      
      if (!user) {
        await respondEphemeral(bot, interaction, `❌ User \`${username}\` not found.`);
        return;
      }
      
      updateUserPassword(user.id, password);
      await respondEphemeral(bot, interaction, `✅ Password for \`${username}\` set to \`${password}\`.`);
      break;
    }
    
    case "list": {
      const search = getOption("search") as string | undefined;
      const users = search ? searchUsers(search) : getAllUsers().slice(0, 25);
      
      if (users.length === 0) {
        await respondEphemeral(bot, interaction, search 
          ? `❌ No users found matching "${search}".`
          : "❌ No users in database."
        );
        return;
      }
      
      const list = users.map(u => {
        const active = isSubscriptionActive(u) ? "✅" : "❌";
        return `${active} \`${u.username}\` - ${u.discord_id ? `<@${u.discord_id}>` : "No Discord"}`;
      }).join("\n");
      
      await respondEphemeral(bot, interaction, 
        `📋 **Users** (${users.length}):\n\n${list}`
      );
      break;
    }
  }
}

// ---------- HWID Subcommands ----------
async function handleHwidSubcommand(
  bot: any,
  interaction: any,
  subCommand: string,
  getOption: (name: string) => unknown
) {
  const username = getOption("username") as string;
  const user = getUserByUsername(username);
  
  if (!user) {
    await respondEphemeral(bot, interaction, `❌ User \`${username}\` not found.`);
    return;
  }
  
  switch (subCommand) {
    case "set": {
      const hwid = getOption("hwid") as string;
      updateUserHwid(user.id, hwid);
      await respondEphemeral(bot, interaction, 
        `✅ HWID for \`${username}\` set to \`${hwid}\`.`
      );
      break;
    }
    
    case "clear": {
      updateUserHwid(user.id, null);
      await respondEphemeral(bot, interaction, `✅ HWID for \`${username}\` cleared.`);
      break;
    }
  }
}

// ---------- Subscription Subcommands ----------
async function handleSubscriptionSubcommand(
  bot: any,
  interaction: any,
  subCommand: string,
  getOption: (name: string) => unknown
) {
  const username = getOption("username") as string;
  const user = getUserByUsername(username);
  
  if (!user) {
    await respondEphemeral(bot, interaction, `❌ User \`${username}\` not found.`);
    return;
  }
  
  switch (subCommand) {
    case "give": {
      const days = getOption("days") as number;
      extendSubscription(user.id, days);
      
      const updated = getUserByUsername(username)!;
      const expiryDate = new Date(updated.subscription_expires_at! * 1000).toLocaleString();
      
      await respondEphemeral(bot, interaction, 
        `✅ Added ${days} days to \`${username}\`.\n\n` +
        `New expiry: ${expiryDate}`
      );
      break;
    }
    
    case "remove": {
      setSubscriptionExpiry(user.id, null);
      await respondEphemeral(bot, interaction, `✅ Subscription removed from \`${username}\`.`);
      break;
    }
  }
}
