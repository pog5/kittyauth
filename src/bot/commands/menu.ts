import {
  InteractionResponseTypes,
  MessageComponentTypes,
  ButtonStyles,
  TextStyles,
  MessageFlags,
  Bot,
} from "@discordeno/bot";
import { config } from "../config";
import {
  getUserByDiscordId,
  getUserByUsername,
  isSubscriptionActive,
  getResetsRemaining,
  resetHwid,
  updateUserPassword,
  updateUserHwid,
  extendSubscription,
  createUser,
  deleteUser,
  searchUsers,
  getAllUsers,
  setSubscriptionExpiry,
  linkDiscordToUser,
  // New imports for added features
  getLoginHistory,
  getRecentLogins,
  getLoginHistoryByUsername,
  banUser,
  unbanUser,
  isUserBanned,
  blacklistIp,
  unblacklistIp,
  getBlacklistedIps,
  logAuditAction,
  getAuditLog,
  addUserNote,
  getUserNotes,
  createLicenseKey,
  redeemLicense,
  getAllLicenses,
  deleteLicense,
  getHwidHistory,
  getUsersWithHwid,
  ensureReferralCode,
  applyReferral,
  getReferralCount,
  getReferrals,
  User,
} from "../database";
import { createCheckoutSession, isStripeConfigured } from "../stripe";

// Check if user is admin
function isAdmin(userId: string): boolean {
  return config.adminUserIds.includes(userId);
}

// Format timestamp
function formatExpiry(timestamp: number | null): string {
  if (!timestamp) return "No subscription";
  const date = new Date(timestamp * 1000);
  const now = Date.now();
  if (timestamp * 1000 < now) return `Expired on ${date.toLocaleDateString()}`;
  return date.toLocaleDateString();
}

// ==================== MAIN MENU ====================

export async function handleMenuCommand(bot: any, interaction: any) {
  const userId = interaction.user?.id?.toString() || interaction.member?.id?.toString();
  if (!userId) {
    return sendEphemeralResponse(bot, interaction, "❌ Could not identify user.");
  }

  await showMainMenu(bot, interaction, userId, false);
}

async function showMainMenu(bot: any, interaction: any, userId: string, isUpdate: boolean) {
  const user = getUserByDiscordId(userId);
  const admin = isAdmin(userId);

  let description = "";
  if (user) {
    const active = isSubscriptionActive(user);
    description = `**Account:** ${user.username}\n**Status:** ${active ? "✅ Active" : "❌ Inactive"}\n**Expires:** ${formatExpiry(user.subscription_expires_at)}`;
  } else {
    description = "You don't have a linked account yet.\nUse **Link Account** to connect an existing account or **Buy** to purchase access.";
  }

  const components: any[] = [
    {
      type: MessageComponentTypes.ActionRow,
      components: [
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Primary,
          label: "📊 Status",
          customId: "menu_status",
          disabled: !user,
        },
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Secondary,
          label: "🔄 Reset HWID",
          customId: "menu_reset_hwid",
          disabled: !user,
        },
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Secondary,
          label: "🔑 Change Password",
          customId: "menu_change_password",
          disabled: !user,
        },
      ],
    },
    {
      type: MessageComponentTypes.ActionRow,
      components: [
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Secondary,
          label: "📜 Login History",
          customId: "menu_login_history",
          disabled: !user,
        },
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Success,
          label: "🎟️ Redeem License",
          customId: "menu_redeem_license",
          disabled: !user,
        },
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Primary,
          label: "👥 Referrals",
          customId: "menu_referrals",
          disabled: !user,
        },
      ],
    },
    {
      type: MessageComponentTypes.ActionRow,
      components: [
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Success,
          label: "💳 Buy",
          customId: "menu_buy",
        },
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Primary,
          label: "🔗 Link Account",
          customId: "menu_link",
          disabled: !!user,
        },
      ],
    },
  ];

  // Add admin button if user is admin
  if (admin) {
    components.push({
      type: MessageComponentTypes.ActionRow,
      components: [
        {
          type: MessageComponentTypes.Button,
          style: ButtonStyles.Danger,
          label: "⚙️ Admin Panel",
          customId: "menu_admin",
        },
      ],
    });
  }

  const responseData = {
    embeds: [
      {
        title: "🔨 Judgment Menu",
        description,
        color: 0x9b59b6,
        footer: { text: admin ? "Admin access enabled" : "Thank you for using Judgment" },
      },
    ],
    components,
  };

  // Only add flags for new messages, not updates
  if (!isUpdate) {
    (responseData as any).flags = MessageFlags.Ephemeral;
  }

  if (isUpdate) {
    await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
      type: InteractionResponseTypes.UpdateMessage,
      data: responseData,
    });
  } else {
    await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
      type: InteractionResponseTypes.ChannelMessageWithSource,
      data: responseData,
    });
  }
}

// ==================== COMPONENT HANDLERS ====================

export async function handleMenuComponent(bot: any, interaction: any) {
  const customId = interaction.data?.customId;
  const userId = interaction.user?.id?.toString() || interaction.member?.id?.toString();

  if (!userId || !customId) return;

//   console.log("Menu component interaction:", customId);

  try {
    switch (customId) {
      case "menu_status":
        await handleStatusButton(bot, interaction, userId);
        break;
      case "menu_reset_hwid":
        await handleResetHwidButton(bot, interaction, userId);
        break;
      case "menu_change_password":
        await showChangePasswordModal(bot, interaction);
        break;
      case "menu_buy":
        await handleBuyButton(bot, interaction, userId);
        break;
      case "menu_link":
        await showLinkAccountModal(bot, interaction);
        break;
      case "menu_admin":
        await showAdminPanel(bot, interaction, userId);
        break;
      case "menu_back":
        await showMainMenu(bot, interaction, userId, true);
        break;
      // Admin actions
      case "admin_user_manage":
        await showAdminUserPanel(bot, interaction, userId);
        break;
      case "admin_search_user":
        await showSearchUserModal(bot, interaction);
        break;
      case "admin_create_user":
        await showCreateUserModal(bot, interaction);
        break;
      case "admin_give_sub":
        await showGiveSubModal(bot, interaction);
        break;
      case "admin_set_hwid":
        await showSetHwidModal(bot, interaction);
        break;
      case "admin_clear_hwid":
        await showClearHwidModal(bot, interaction);
        break;
      case "admin_delete_user":
        await showDeleteUserModal(bot, interaction);
        break;
      case "admin_set_password":
        await showAdminSetPasswordModal(bot, interaction);
        break;
      case "admin_link_discord":
        await showAdminLinkDiscordModal(bot, interaction);
        break;
      // New user features
      case "menu_login_history":
        await handleLoginHistoryButton(bot, interaction, userId);
        break;
      case "menu_redeem_license":
        await showRedeemLicenseModal(bot, interaction);
        break;
      case "menu_referrals":
        await handleReferralsButton(bot, interaction, userId);
        break;
      case "menu_use_referral":
        await showUseReferralModal(bot, interaction);
        break;
      // New admin features
      case "admin_ban_user":
        await showBanUserModal(bot, interaction);
        break;
      case "admin_unban_user":
        await showUnbanUserModal(bot, interaction);
        break;
      case "admin_ip_blacklist":
        await showIpBlacklistPanel(bot, interaction, userId);
        break;
      case "admin_add_ip":
        await showAddIpModal(bot, interaction);
        break;
      case "admin_remove_ip":
        await showRemoveIpModal(bot, interaction);
        break;
      case "admin_audit_log":
        await handleAuditLogButton(bot, interaction, userId);
        break;
      case "admin_user_notes":
        await showUserNotesModal(bot, interaction);
        break;
      case "admin_add_note":
        await showAddNoteModal(bot, interaction);
        break;
      case "admin_licenses":
        await showLicensePanel(bot, interaction, userId);
        break;
      case "admin_create_license":
        await showCreateLicenseModal(bot, interaction);
        break;
      case "admin_delete_license":
        await showDeleteLicenseModal(bot, interaction);
        break;
      case "admin_hwid_history":
        await showHwidHistoryModal(bot, interaction);
        break;
      case "admin_login_history":
        await showAdminLoginHistoryModal(bot, interaction);
        break;
      case "admin_back":
        await showAdminPanel(bot, interaction, userId);
        break;
      default:
        if (customId.startsWith("confirm_reset_hwid")) {
          await confirmResetHwid(bot, interaction, userId);
        } else if (customId.startsWith("cancel_")) {
          await showMainMenu(bot, interaction, userId, true);
        }
        break;
    }
  } catch (error) {
    console.error("Error handling menu component:", error);
    await sendEphemeralResponse(bot, interaction, "❌ An error occurred. Please try again.");
  }
}

// ==================== MODAL HANDLERS ====================

export async function handleMenuModal(bot: any, interaction: any) {
  const customId = interaction.data?.customId;
  const userId = interaction.user?.id?.toString() || interaction.member?.id?.toString();

  if (!userId || !customId) return;

  console.log("Menu modal submission:", customId);

  try {
    switch (customId) {
      case "modal_change_password":
        await handleChangePasswordSubmit(bot, interaction, userId);
        break;
      case "modal_link_account":
        await handleLinkAccountSubmit(bot, interaction, userId);
        break;
      case "modal_search_user":
        await handleSearchUserSubmit(bot, interaction, userId);
        break;
      case "modal_create_user":
        await handleCreateUserSubmit(bot, interaction, userId);
        break;
      case "modal_give_sub":
        await handleGiveSubSubmit(bot, interaction, userId);
        break;
      case "modal_set_hwid":
        await handleSetHwidSubmit(bot, interaction, userId);
        break;
      case "modal_clear_hwid":
        await handleClearHwidSubmit(bot, interaction, userId);
        break;
      case "modal_delete_user":
        await handleDeleteUserSubmit(bot, interaction, userId);
        break;
      case "modal_set_password":
        await handleAdminSetPasswordSubmit(bot, interaction, userId);
        break;
      case "modal_link_discord":
        await handleAdminLinkDiscordSubmit(bot, interaction, userId);
        break;
      // New modals
      case "modal_redeem_license":
        await handleRedeemLicenseSubmit(bot, interaction, userId);
        break;
      case "modal_use_referral":
        await handleUseReferralSubmit(bot, interaction, userId);
        break;
      case "modal_ban_user":
        await handleBanUserSubmit(bot, interaction, userId);
        break;
      case "modal_unban_user":
        await handleUnbanUserSubmit(bot, interaction, userId);
        break;
      case "modal_add_ip":
        await handleAddIpSubmit(bot, interaction, userId);
        break;
      case "modal_remove_ip":
        await handleRemoveIpSubmit(bot, interaction, userId);
        break;
      case "modal_view_notes":
        await handleViewNotesSubmit(bot, interaction, userId);
        break;
      case "modal_add_note":
        await handleAddNoteSubmit(bot, interaction, userId);
        break;
      case "modal_create_license":
        await handleCreateLicenseSubmit(bot, interaction, userId);
        break;
      case "modal_delete_license":
        await handleDeleteLicenseSubmit(bot, interaction, userId);
        break;
      case "modal_hwid_history":
        await handleHwidHistorySubmit(bot, interaction, userId);
        break;
      case "modal_admin_login_history":
        await handleAdminLoginHistorySubmit(bot, interaction, userId);
        break;
    }
  } catch (error) {
    console.error("Error handling menu modal:", error);
    await sendEphemeralResponse(bot, interaction, "❌ An error occurred. Please try again.");
  }
}

// ==================== STATUS ====================

async function handleStatusButton(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return updateMessage(bot, interaction, "❌ No linked account found.");
  }

  const active = isSubscriptionActive(user);
  const resetsRemaining = getResetsRemaining(user.id);

  const embed = {
    title: "📊 Account Status",
    color: active ? 0x2ecc71 : 0xe74c3c,
    fields: [
      { name: "Username", value: user.username, inline: true },
      { name: "Status", value: active ? "✅ Active" : "❌ Inactive", inline: true },
      { name: "Expires", value: formatExpiry(user.subscription_expires_at), inline: true },
      { name: "HWID", value: user.hardware_id ? `\`${user.hardware_id.slice(0, 16)}...\`` : "Not set", inline: true },
      { name: "HWID Resets", value: `${resetsRemaining}/${config.hwidResetsPerPeriod} remaining`, inline: true },
    ],
  };

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [embed],
      components: [backButtonRow()],
    },
  });
}

// ==================== RESET HWID ====================

async function handleResetHwidButton(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return updateMessage(bot, interaction, "❌ No linked account found.");
  }

  const resetsRemaining = getResetsRemaining(user.id);
  if (resetsRemaining <= 0) {
    return updateMessage(bot, interaction, `❌ You have no HWID resets remaining this period.`);
  }

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [
        {
          title: "🔄 Confirm HWID Reset",
          description: `Are you sure you want to reset your HWID?\n\n**Resets remaining:** ${resetsRemaining}/${config.hwidResetsPerPeriod}\n\nYour next login will bind your new hardware.`,
          color: 0xf39c12,
        },
      ],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "Yes, Reset HWID",
              customId: "confirm_reset_hwid",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "Cancel",
              customId: "cancel_reset",
            },
          ],
        },
      ],
    },
  });
}

async function confirmResetHwid(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return updateMessage(bot, interaction, "❌ No linked account found.");
  }

  const success = resetHwid(user.id);
  if (success) {
    await updateMessageWithBack(bot, interaction, "✅ HWID reset successfully! Your next login will bind your new hardware.");
  } else {
    await updateMessageWithBack(bot, interaction, "❌ Failed to reset HWID. You may have no resets remaining.");
  }
}

// ==================== CHANGE PASSWORD ====================

async function showChangePasswordModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Change Password",
      customId: "modal_change_password",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "new_password",
              label: "New Password",
              style: TextStyles.Short,
              placeholder: "Enter your new password",
              required: true,
              minLength: 4,
              maxLength: 100,
            },
          ],
        },
      ],
    },
  });
}

async function handleChangePasswordSubmit(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, "❌ No linked account found.");
  }

  const newPassword = getModalValue(interaction, "new_password");
  if (!newPassword) {
    return sendEphemeralResponse(bot, interaction, "❌ Password is required.");
  }

  updateUserPassword(user.id, newPassword);
  await sendEphemeralResponse(bot, interaction, "✅ Password changed successfully!");
}

// ==================== BUY ====================

async function handleBuyButton(bot: Bot, interaction: any, userId: string) {
//   console.log("Handling Buy button for user:", userId);
  if (!isStripeConfigured()) {
    return updateMessage(bot, interaction, "❌ Payments are not configured. Please contact an admin.");
  }
//   console.log("Stripe is configured.");

  const checkout = await createCheckoutSession(userId);
  if (!checkout) {
    return updateMessage(bot, interaction, "❌ Failed to create checkout session. Please try again.");
  }
    // console.log("Checkout URL created:", checkoutUrl);

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [
        {
          title: "💳 Purchase Subscription",
          description: `Click the button below to complete your purchase.\n\n**Duration:** ${config.subscriptionDays} days`,
          color: 0x2ecc71,
        },
      ],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              label: "Complete Purchase",
              style: ButtonStyles.Link,
              url: "https://www.youtube.com/watch?v=PXqcHi2fkXI"
            //   url: checkout.url as string,
            },
            {
                type: MessageComponentTypes.Button,
                style: ButtonStyles.Link,
                label: "Cancel Purchase",
                url: checkout.cancel_url as string,
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "Back",
              customId: "menu_back",
            },
          ],
        },
      ],
    },
  });
}

// ==================== LINK ACCOUNT ====================

async function showLinkAccountModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Link Account",
      customId: "modal_link_account",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              placeholder: "Your account username",
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "password",
              label: "Password",
              style: TextStyles.Short,
              placeholder: "Your account password",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleLinkAccountSubmit(bot: any, interaction: any, userId: string) {
  const username = getModalValue(interaction, "username");
  const password = getModalValue(interaction, "password");

  if (!username || !password) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and password are required.");
  }

  const user = getUserByUsername(username);
  if (!user || user.password !== password) {
    return sendEphemeralResponse(bot, interaction, "❌ Invalid username or password.");
  }

  if (user.discord_id && user.discord_id !== userId) {
    return sendEphemeralResponse(bot, interaction, "❌ This account is already linked to another Discord user.");
  }

  linkDiscordToUser(user.id, userId);
  await sendEphemeralResponse(bot, interaction, `✅ Successfully linked to account **${username}**!`);
}

// ==================== ADMIN PANEL ====================

async function showAdminPanel(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return updateMessage(bot, interaction, "❌ Access denied.");
  }

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [
        {
          title: "⚙️ Admin Panel",
          description: "Select an action below:",
          color: 0xe74c3c,
        },
      ],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Primary,
              label: "🔍 Search User",
              customId: "admin_search_user",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Success,
              label: "➕ Create User",
              customId: "admin_create_user",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "🗑️ Delete User",
              customId: "admin_delete_user",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "🚫 Ban/Unban",
              customId: "admin_ban_user",
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Primary,
              label: "🎁 Give Sub",
              customId: "admin_give_sub",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "🔑 Password",
              customId: "admin_set_password",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "🔗 Link Discord",
              customId: "admin_link_discord",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "📝 Notes",
              customId: "admin_user_notes",
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "📝 Set HWID",
              customId: "admin_set_hwid",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "🧹 Clear HWID",
              customId: "admin_clear_hwid",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Primary,
              label: "📊 HWID History",
              customId: "admin_hwid_history",
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Success,
              label: "🎟️ Licenses",
              customId: "admin_licenses",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "🌐 IP Blacklist",
              customId: "admin_ip_blacklist",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Primary,
              label: "📜 Login History",
              customId: "admin_login_history",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "📋 Audit Log",
              customId: "admin_audit_log",
            },
          ],
        },
        backButtonRow(),
      ],
    },
  });
}

async function showAdminUserPanel(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) return;
  await showAdminPanel(bot, interaction, userId);
}

// ==================== ADMIN MODALS ====================

async function showSearchUserModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Search User",
      customId: "modal_search_user",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "query",
              label: "Username or Discord ID (leave empty for all)",
              style: TextStyles.Short,
              placeholder: "Enter search query or leave empty for all users",
              required: false,
            },
          ],
        },
      ],
    },
  });
}

async function handleSearchUserSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const query = getModalValue(interaction, "query");
  
  // If empty or *, show all users
  const users = (!query || query.trim() === "" || query.trim() === "*") 
    ? getAllUsers() 
    : searchUsers(query);
    
  if (users.length === 0) {
    return sendEphemeralResponse(bot, interaction, query ? `❌ No users found matching "${query}".` : "❌ No users found.");
  }

  const userList = users.slice(0, 15).map((u) => {
    const active = isSubscriptionActive(u);
    return `• **${u.username}** - ${active ? "✅" : "❌"} - HWID: ${u.hardware_id ? "Set" : "None"}`;
  }).join("\n");

  const title = (!query || query.trim() === "" || query.trim() === "*") ? "**All Users:**" : "**Search Results:**";
  await sendEphemeralResponse(bot, interaction, `${title}\n${userList}${users.length > 15 ? `\n\n...and ${users.length - 15} more` : ""}`);
}

async function showCreateUserModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Create User",
      customId: "modal_create_user",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "password",
              label: "Password",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "discord_id",
              label: "Discord ID (optional)",
              style: TextStyles.Short,
              required: false,
            },
          ],
        },
      ],
    },
  });
}

async function handleCreateUserSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const password = getModalValue(interaction, "password");
  const discordId = getModalValue(interaction, "discord_id");

  if (!username || !password) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and password are required.");
  }

  try {
    const user = createUser(username, password, discordId || undefined);
    await sendEphemeralResponse(bot, interaction, `✅ User **${user.username}** created successfully!`);
  } catch (error: any) {
    await sendEphemeralResponse(bot, interaction, `❌ Failed to create user: ${error.message}`);
  }
}

async function showGiveSubModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Give Subscription",
      customId: "modal_give_sub",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "days",
              label: "Days to add",
              style: TextStyles.Short,
              placeholder: "30",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleGiveSubSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const daysStr = getModalValue(interaction, "days");

  if (!username || !daysStr) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and days are required.");
  }

  const days = parseInt(daysStr, 10);
  if (isNaN(days) || days <= 0) {
    return sendEphemeralResponse(bot, interaction, "❌ Days must be a positive number.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  extendSubscription(user.id, days);
  await sendEphemeralResponse(bot, interaction, `✅ Added ${days} days to **${username}**'s subscription!`);
}

async function showSetHwidModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Set HWID",
      customId: "modal_set_hwid",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "hwid",
              label: "HWID Fingerprint",
              style: TextStyles.Short,
              placeholder: "32-character hex string",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleSetHwidSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const hwid = getModalValue(interaction, "hwid");

  if (!username || !hwid) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and HWID are required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  updateUserHwid(user.id, hwid);
  await sendEphemeralResponse(bot, interaction, `✅ HWID set for **${username}**!`);
}

async function showClearHwidModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Clear HWID",
      customId: "modal_clear_hwid",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleClearHwidSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  if (!username) {
    return sendEphemeralResponse(bot, interaction, "❌ Username is required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  updateUserHwid(user.id, null);
  await sendEphemeralResponse(bot, interaction, `✅ HWID cleared for **${username}**! Their next login will bind a new HWID.`);
}

async function showDeleteUserModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Delete User",
      customId: "modal_delete_user",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username to delete",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "confirm",
              label: "Type DELETE to confirm",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleDeleteUserSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const confirm = getModalValue(interaction, "confirm");

  if (!username) {
    return sendEphemeralResponse(bot, interaction, "❌ Username is required.");
  }

  if (confirm !== "DELETE") {
    return sendEphemeralResponse(bot, interaction, "❌ You must type DELETE to confirm.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  deleteUser(user.id);
  await sendEphemeralResponse(bot, interaction, `✅ User **${username}** has been deleted.`);
}

async function showAdminSetPasswordModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Set User Password",
      customId: "modal_set_password",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "password",
              label: "New Password",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleAdminSetPasswordSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const password = getModalValue(interaction, "password");

  if (!username || !password) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and password are required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  updateUserPassword(user.id, password);
  await sendEphemeralResponse(bot, interaction, `✅ Password updated for **${username}**!`);
}

async function showAdminLinkDiscordModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Link Discord to User",
      customId: "modal_link_discord",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              placeholder: "The account username to link",
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "discord_id",
              label: "Discord User ID",
              style: TextStyles.Short,
              placeholder: "The Discord user ID to link (e.g. 123456789012345678)",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleAdminLinkDiscordSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const discordId = getModalValue(interaction, "discord_id");

  if (!username || !discordId) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and Discord ID are required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  // Check if this Discord ID is already linked to another account
  const existingUser = getUserByDiscordId(discordId);
  if (existingUser && existingUser.id !== user.id) {
    return sendEphemeralResponse(bot, interaction, `❌ Discord ID is already linked to user **${existingUser.username}**.`);
  }

  linkDiscordToUser(user.id, discordId);
  logAuditAction(userId, null, "LINK_DISCORD", "user", username, `Linked Discord ${discordId}`);
  await sendEphemeralResponse(bot, interaction, `✅ Linked Discord ID \`${discordId}\` to **${username}**!`);
}

// ==================== USER LOGIN HISTORY ====================

async function handleLoginHistoryButton(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return updateMessage(bot, interaction, "❌ No linked account found.");
  }

  const history = getLoginHistory(user.id, 10);
  if (history.length === 0) {
    return updateMessageWithBack(bot, interaction, "📜 No login history found.");
  }

  const historyList = history.map((h) => {
    const date = new Date(h.created_at * 1000).toLocaleString();
    const status = h.success ? "✅" : "❌";
    const reason = h.failure_reason ? ` (${h.failure_reason})` : "";
    return `${status} \`${date}\` - ${h.ip_address || "Unknown IP"}${reason}`;
  }).join("\n");

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [{
        title: "📜 Your Login History",
        description: historyList,
        color: 0x3498db,
        footer: { text: "Showing last 10 attempts" },
      }],
      components: [backButtonRow()],
    },
  });
}

// ==================== LICENSE REDEMPTION ====================

async function showRedeemLicenseModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Redeem License Key",
      customId: "modal_redeem_license",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "license_key",
              label: "License Key",
              style: TextStyles.Short,
              placeholder: "XXXX-XXXX-XXXX-XXXX",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleRedeemLicenseSubmit(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, "❌ No linked account found.");
  }

  const key = getModalValue(interaction, "license_key");
  if (!key) {
    return sendEphemeralResponse(bot, interaction, "❌ License key is required.");
  }

  const result = redeemLicense(user.id, key.trim().toUpperCase());
  if (result.success) {
    await sendEphemeralResponse(bot, interaction, `✅ ${result.message}`);
  } else {
    await sendEphemeralResponse(bot, interaction, `❌ ${result.message}`);
  }
}

// ==================== REFERRALS ====================

async function handleReferralsButton(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return updateMessage(bot, interaction, "❌ No linked account found.");
  }

  const referralCode = ensureReferralCode(user.id);
  const referralCount = getReferralCount(user.id);
  const referrals = getReferrals(user.id);

  const referralList = referrals.length > 0 
    ? referrals.slice(0, 5).map(r => `• ${r.username}`).join("\n")
    : "No referrals yet";

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [{
        title: "👥 Referral Program",
        description: `Share your referral code with friends!\nWhen they use it, you get **7 bonus days**!`,
        color: 0x9b59b6,
        fields: [
          { name: "Your Referral Code", value: `\`${referralCode}\``, inline: true },
          { name: "Total Referrals", value: `${referralCount}`, inline: true },
          { name: "Recent Referrals", value: referralList, inline: false },
        ],
      }],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Primary,
              label: "🎁 Use a Referral Code",
              customId: "menu_use_referral",
              disabled: user.referred_by !== null,
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "← Back",
              customId: "menu_back",
            },
          ],
        },
      ],
    },
  });
}

async function showUseReferralModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Use Referral Code",
      customId: "modal_use_referral",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "referral_code",
              label: "Referral Code",
              style: TextStyles.Short,
              placeholder: "REF-XXXXXXXX",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleUseReferralSubmit(bot: any, interaction: any, userId: string) {
  const user = getUserByDiscordId(userId);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, "❌ No linked account found.");
  }

  const code = getModalValue(interaction, "referral_code");
  if (!code) {
    return sendEphemeralResponse(bot, interaction, "❌ Referral code is required.");
  }

  const result = applyReferral(user.id, code.trim().toUpperCase());
  if (result.success) {
    await sendEphemeralResponse(bot, interaction, `✅ ${result.message}`);
  } else {
    await sendEphemeralResponse(bot, interaction, `❌ ${result.message}`);
  }
}

// ==================== BAN/UNBAN ====================

async function showBanUserModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Ban User",
      customId: "modal_ban_user",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "reason",
              label: "Reason",
              style: TextStyles.Paragraph,
              placeholder: "Reason for the ban",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleBanUserSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const reason = getModalValue(interaction, "reason");

  if (!username || !reason) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and reason are required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  if (isUserBanned(user)) {
    return sendEphemeralResponse(bot, interaction, `❌ User **${username}** is already banned.`);
  }

  banUser(user.id, reason);
  logAuditAction(userId, null, "BAN_USER", "user", username, reason);
  await sendEphemeralResponse(bot, interaction, `✅ Banned **${username}**. Reason: ${reason}`);
}

async function showUnbanUserModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Unban User",
      customId: "modal_unban_user",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleUnbanUserSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  if (!username) {
    return sendEphemeralResponse(bot, interaction, "❌ Username is required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  if (!isUserBanned(user)) {
    return sendEphemeralResponse(bot, interaction, `❌ User **${username}** is not banned.`);
  }

  unbanUser(user.id);
  logAuditAction(userId, null, "UNBAN_USER", "user", username, undefined);
  await sendEphemeralResponse(bot, interaction, `✅ Unbanned **${username}**.`);
}

// ==================== IP BLACKLIST ====================

async function showIpBlacklistPanel(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return updateMessage(bot, interaction, "❌ Access denied.");
  }

  const blacklist = getBlacklistedIps();
  const ipList = blacklist.length > 0
    ? blacklist.slice(0, 10).map(ip => `• \`${ip.ip_address}\` - ${ip.reason || "No reason"}`).join("\n")
    : "No IPs blacklisted";

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [{
        title: "🌐 IP Blacklist",
        description: ipList,
        color: 0xe74c3c,
        footer: blacklist.length > 10 ? { text: `Showing 10 of ${blacklist.length}` } : undefined,
      }],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "➕ Add IP",
              customId: "admin_add_ip",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "➖ Remove IP",
              customId: "admin_remove_ip",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "← Back",
              customId: "admin_back",
            },
          ],
        },
      ],
    },
  });
}

async function showAddIpModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Add IP to Blacklist",
      customId: "modal_add_ip",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "ip_address",
              label: "IP Address",
              style: TextStyles.Short,
              placeholder: "e.g., 192.168.1.1",
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "reason",
              label: "Reason",
              style: TextStyles.Short,
              required: false,
            },
          ],
        },
      ],
    },
  });
}

async function handleAddIpSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const ip = getModalValue(interaction, "ip_address");
  const reason = getModalValue(interaction, "reason");

  if (!ip) {
    return sendEphemeralResponse(bot, interaction, "❌ IP address is required.");
  }

  blacklistIp(ip.trim(), reason, userId);
  logAuditAction(userId, null, "BLACKLIST_IP", "ip", ip, reason || undefined);
  await sendEphemeralResponse(bot, interaction, `✅ Added \`${ip}\` to blacklist.`);
}

async function showRemoveIpModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Remove IP from Blacklist",
      customId: "modal_remove_ip",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "ip_address",
              label: "IP Address",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleRemoveIpSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const ip = getModalValue(interaction, "ip_address");
  if (!ip) {
    return sendEphemeralResponse(bot, interaction, "❌ IP address is required.");
  }

  const success = unblacklistIp(ip.trim());
  if (success) {
    logAuditAction(userId, null, "UNBLACKLIST_IP", "ip", ip, undefined);
    await sendEphemeralResponse(bot, interaction, `✅ Removed \`${ip}\` from blacklist.`);
  } else {
    await sendEphemeralResponse(bot, interaction, `❌ IP \`${ip}\` not found in blacklist.`);
  }
}

// ==================== AUDIT LOG ====================

async function handleAuditLogButton(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return updateMessage(bot, interaction, "❌ Access denied.");
  }

  const logs = getAuditLog(15);
  if (logs.length === 0) {
    return updateMessageWithBack(bot, interaction, "📋 No audit log entries found.");
  }

  const logList = logs.map((log) => {
    const date = new Date(log.created_at * 1000).toLocaleDateString();
    const target = log.target_id ? ` → ${log.target_id}` : "";
    return `\`${date}\` **${log.action}**${target}`;
  }).join("\n");

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [{
        title: "📋 Audit Log",
        description: logList,
        color: 0x95a5a6,
        footer: { text: "Showing last 15 actions" },
      }],
      components: [adminBackButtonRow()],
    },
  });
}

// ==================== USER NOTES ====================

async function showUserNotesModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "View User Notes",
      customId: "modal_view_notes",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleViewNotesSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  if (!username) {
    return sendEphemeralResponse(bot, interaction, "❌ Username is required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  const notes = getUserNotes(user.id);
  const notesList = notes.length > 0
    ? notes.slice(0, 10).map(n => {
        const date = new Date(n.created_at * 1000).toLocaleDateString();
        return `**${date}**: ${n.note}`;
      }).join("\n\n")
    : "No notes for this user";

  await sendEphemeralResponse(bot, interaction, `📝 **Notes for ${username}:**\n\n${notesList}`);
}

async function showAddNoteModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Add Note to User",
      customId: "modal_add_note",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "note",
              label: "Note",
              style: TextStyles.Paragraph,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleAddNoteSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  const note = getModalValue(interaction, "note");

  if (!username || !note) {
    return sendEphemeralResponse(bot, interaction, "❌ Username and note are required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  addUserNote(user.id, userId, note);
  logAuditAction(userId, null, "ADD_NOTE", "user", username, note.slice(0, 50));
  await sendEphemeralResponse(bot, interaction, `✅ Note added to **${username}**.`);
}

// ==================== LICENSE MANAGEMENT ====================

async function showLicensePanel(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return updateMessage(bot, interaction, "❌ Access denied.");
  }

  const licenses = getAllLicenses();
  const licenseList = licenses.length > 0
    ? licenses.slice(0, 8).map(l => {
        const status = l.uses >= l.max_uses ? "✅ Used" : `🎟️ ${l.uses}/${l.max_uses}`;
        return `\`${l.key}\` - ${l.days}d - ${status}`;
      }).join("\n")
    : "No license keys created";

  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      embeds: [{
        title: "🎟️ License Keys",
        description: licenseList,
        color: 0x2ecc71,
        footer: licenses.length > 8 ? { text: `Showing 8 of ${licenses.length}` } : undefined,
      }],
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Success,
              label: "➕ Create License",
              customId: "admin_create_license",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Danger,
              label: "🗑️ Delete License",
              customId: "admin_delete_license",
            },
            {
              type: MessageComponentTypes.Button,
              style: ButtonStyles.Secondary,
              label: "← Back",
              customId: "admin_back",
            },
          ],
        },
      ],
    },
  });
}

async function showCreateLicenseModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Create License Key",
      customId: "modal_create_license",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "days",
              label: "Subscription Days",
              style: TextStyles.Short,
              placeholder: "30",
              required: true,
            },
          ],
        },
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "max_uses",
              label: "Max Uses (default: 1)",
              style: TextStyles.Short,
              placeholder: "1",
              required: false,
            },
          ],
        },
      ],
    },
  });
}

async function handleCreateLicenseSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const daysStr = getModalValue(interaction, "days");
  const maxUsesStr = getModalValue(interaction, "max_uses");

  const days = parseInt(daysStr || "30", 10);
  const maxUses = parseInt(maxUsesStr || "1", 10);

  if (isNaN(days) || days <= 0) {
    return sendEphemeralResponse(bot, interaction, "❌ Days must be a positive number.");
  }

  const license = createLicenseKey(days, maxUses || 1, userId);
  logAuditAction(userId, null, "CREATE_LICENSE", "license", license.key, `${days} days, ${maxUses} uses`);
  await sendEphemeralResponse(bot, interaction, `✅ License created!\n\n**Key:** \`${license.key}\`\n**Days:** ${days}\n**Max Uses:** ${maxUses || 1}`);
}

async function showDeleteLicenseModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "Delete License Key",
      customId: "modal_delete_license",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "license_key",
              label: "License Key",
              style: TextStyles.Short,
              placeholder: "XXXX-XXXX-XXXX-XXXX",
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleDeleteLicenseSubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const key = getModalValue(interaction, "license_key");
  if (!key) {
    return sendEphemeralResponse(bot, interaction, "❌ License key is required.");
  }

  const success = deleteLicense(key.trim().toUpperCase());
  if (success) {
    logAuditAction(userId, null, "DELETE_LICENSE", "license", key, undefined);
    await sendEphemeralResponse(bot, interaction, `✅ License \`${key}\` deleted.`);
  } else {
    await sendEphemeralResponse(bot, interaction, `❌ License \`${key}\` not found.`);
  }
}

// ==================== HWID HISTORY ====================

async function showHwidHistoryModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "View HWID History",
      customId: "modal_hwid_history",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username",
              style: TextStyles.Short,
              required: true,
            },
          ],
        },
      ],
    },
  });
}

async function handleHwidHistorySubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  if (!username) {
    return sendEphemeralResponse(bot, interaction, "❌ Username is required.");
  }

  const user = getUserByUsername(username);
  if (!user) {
    return sendEphemeralResponse(bot, interaction, `❌ User "${username}" not found.`);
  }

  const history = getHwidHistory(user.id);
  if (history.length === 0) {
    return sendEphemeralResponse(bot, interaction, `📊 No HWID history for **${username}**.`);
  }

  let response = `📊 **HWID History for ${username}:**\n\n`;
  
  for (const h of history.slice(0, 5)) {
    const firstSeen = new Date(h.first_seen * 1000).toLocaleDateString();
    const lastSeen = new Date(h.last_seen * 1000).toLocaleDateString();
    const hwid = h.hwid_fingerprint.slice(0, 12) + "...";
    
    // Check if this HWID is shared
    const sharedWith = getUsersWithHwid(h.hwid_fingerprint)
      .filter(u => u.user_id !== user.id)
      .map(u => u.username);
    
    response += `• \`${hwid}\`\n  First: ${firstSeen} | Last: ${lastSeen}`;
    if (sharedWith.length > 0) {
      response += `\n  ⚠️ **Shared with:** ${sharedWith.join(", ")}`;
    }
    response += "\n\n";
  }

  await sendEphemeralResponse(bot, interaction, response);
}

// ==================== ADMIN LOGIN HISTORY ====================

async function showAdminLoginHistoryModal(bot: any, interaction: any) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.Modal,
    data: {
      title: "View Login History",
      customId: "modal_admin_login_history",
      components: [
        {
          type: MessageComponentTypes.ActionRow,
          components: [
            {
              type: MessageComponentTypes.InputText,
              customId: "username",
              label: "Username (leave empty for all)",
              style: TextStyles.Short,
              required: false,
            },
          ],
        },
      ],
    },
  });
}

async function handleAdminLoginHistorySubmit(bot: any, interaction: any, userId: string) {
  if (!isAdmin(userId)) {
    return sendEphemeralResponse(bot, interaction, "❌ Access denied.");
  }

  const username = getModalValue(interaction, "username");
  
  const history = username 
    ? getLoginHistoryByUsername(username, 15)
    : getRecentLogins(15);

  if (history.length === 0) {
    return sendEphemeralResponse(bot, interaction, username 
      ? `📜 No login history for **${username}**.`
      : "📜 No login history found.");
  }

  const historyList = history.map((h) => {
    const date = new Date(h.created_at * 1000).toLocaleString();
    const status = h.success ? "✅" : "❌";
    const reason = h.failure_reason ? ` (${h.failure_reason})` : "";
    return `${status} **${h.username}** \`${date}\`\n   IP: ${h.ip_address || "?"}${reason}`;
  }).join("\n");

  const title = username ? `📜 Login History for ${username}` : "📜 Recent Login Attempts";
  await sendEphemeralResponse(bot, interaction, `**${title}**\n\n${historyList}`);
}

function adminBackButtonRow() {
  return {
    type: MessageComponentTypes.ActionRow,
    components: [
      {
        type: MessageComponentTypes.Button,
        style: ButtonStyles.Secondary,
        label: "← Back to Admin",
        customId: "admin_back",
      },
    ],
  };
}

// ==================== HELPERS ====================

function getModalValue(interaction: any, fieldId: string): string | null {
  const components = interaction.data?.components;
  if (!components) return null;

  for (const row of components) {
    for (const comp of row.components || []) {
      if (comp.customId === fieldId) {
        return comp.value || null;
      }
    }
  }
  return null;
}

function backButtonRow() {
  return {
    type: MessageComponentTypes.ActionRow,
    components: [
      {
        type: MessageComponentTypes.Button,
        style: ButtonStyles.Secondary,
        label: "← Back to Menu",
        customId: "menu_back",
      },
    ],
  };
}

async function sendEphemeralResponse(bot: any, interaction: any, content: string) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.ChannelMessageWithSource,
    data: {
      content,
      flags: MessageFlags.Ephemeral,
    },
  });
}

async function updateMessage(bot: any, interaction: any, content: string) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      content,
      embeds: [],
      components: [backButtonRow()],
    },
  });
}

async function updateMessageWithBack(bot: any, interaction: any, content: string) {
  await bot.helpers.sendInteractionResponse(interaction.id, interaction.token, {
    type: InteractionResponseTypes.UpdateMessage,
    data: {
      content,
      embeds: [],
      components: [backButtonRow()],
    },
  });
}
