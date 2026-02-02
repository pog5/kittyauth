import { db } from "../db";
import { config } from "./config";
import { randomBytes } from "crypto";

export interface User {
  id: number;
  username: string;
  password: string;
  hardware_id: string | null;
  discord_id: string | null;
  subscription_expires_at: number | null;
  banned_at: number | null;
  ban_reason: string | null;
  referral_code: string | null;
  referred_by: number | null;
  created_at: number;
  updated_at: number;
}

export interface HwidReset {
  id: number;
  user_id: number;
  reset_at: number;
}

// ---------- User Operations ----------

export function getUserByDiscordId(discordId: string): User | null {
  return db.prepare("SELECT * FROM users WHERE discord_id = ?").get(discordId) as User | null;
}

export function getUserByUsername(username: string): User | null {
  return db.prepare("SELECT * FROM users WHERE username = ?").get(username) as User | null;
}

export function getUserById(id: number): User | null {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as User | null;
}

export function createUser(username: string, password: string, discordId?: string): User {
  const stmt = db.prepare(`
    INSERT INTO users (username, password, discord_id)
    VALUES (?, ?, ?)
  `);
  const result = stmt.run(username, password, discordId || null);
  return getUserById(Number(result.lastInsertRowid))!;
}

export function updateUserPassword(userId: number, newPassword: string): void {
  db.prepare("UPDATE users SET password = ?, updated_at = unixepoch() WHERE id = ?")
    .run(newPassword, userId);
}

export function updateUserHwid(userId: number, hwid: string | null): void {
  db.prepare("UPDATE users SET hardware_id = ?, updated_at = unixepoch() WHERE id = ?")
    .run(hwid, userId);
}

export function linkDiscordToUser(userId: number, discordId: string): void {
  db.prepare("UPDATE users SET discord_id = ?, updated_at = unixepoch() WHERE id = ?")
    .run(discordId, userId);
}

export function deleteUser(userId: number): void {
  db.prepare("DELETE FROM hwid_resets WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
}

export function setSubscriptionExpiry(userId: number, expiresAt: number | null): void {
  db.prepare("UPDATE users SET subscription_expires_at = ?, updated_at = unixepoch() WHERE id = ?")
    .run(expiresAt, userId);
}

export function extendSubscription(userId: number, days: number): void {
  const user = getUserById(userId);
  if (!user) return;
  
  const now = Math.floor(Date.now() / 1000);
  const currentExpiry = user.subscription_expires_at || now;
  const baseTime = currentExpiry > now ? currentExpiry : now;
  const newExpiry = baseTime + (days * 24 * 60 * 60);
  
  setSubscriptionExpiry(userId, newExpiry);
}

export function isSubscriptionActive(user: User): boolean {
  if (!user.subscription_expires_at) return false;
  return user.subscription_expires_at > Math.floor(Date.now() / 1000);
}

// ---------- HWID Reset Operations ----------

export function getHwidResetCount(userId: number): number {
  const periodStart = Math.floor(Date.now() / 1000) - (config.hwidResetPeriodDays * 24 * 60 * 60);
  const result = db.prepare(`
    SELECT COUNT(*) as count FROM hwid_resets 
    WHERE user_id = ? AND reset_at > ?
  `).get(userId, periodStart) as { count: number };
  return result.count;
}

export function canResetHwid(userId: number): boolean {
  return getHwidResetCount(userId) < config.hwidResetsPerPeriod;
}

export function resetHwid(userId: number): boolean {
  if (!canResetHwid(userId)) return false;
  
  db.prepare("INSERT INTO hwid_resets (user_id) VALUES (?)").run(userId);
  updateUserHwid(userId, null);
  return true;
}

export function getResetsRemaining(userId: number): number {
  return Math.max(0, config.hwidResetsPerPeriod - getHwidResetCount(userId));
}

// ---------- Pending Payments ----------

export function createPendingPayment(sessionId: string, discordId: string): void {
  db.prepare("INSERT INTO pending_payments (stripe_session_id, discord_id) VALUES (?, ?)")
    .run(sessionId, discordId);
}

export function getPendingPayment(sessionId: string): { discord_id: string } | null {
  return db.prepare("SELECT discord_id FROM pending_payments WHERE stripe_session_id = ?")
    .get(sessionId) as { discord_id: string } | null;
}

export function deletePendingPayment(sessionId: string): void {
  db.prepare("DELETE FROM pending_payments WHERE stripe_session_id = ?").run(sessionId);
}

// ---------- Admin Operations ----------

export function getAllUsers(): User[] {
  return db.prepare("SELECT * FROM users ORDER BY created_at DESC").all() as User[];
}

export function searchUsers(query: string): User[] {
  return db.prepare(`
    SELECT * FROM users 
    WHERE username LIKE ? OR discord_id LIKE ?
    ORDER BY created_at DESC
    LIMIT 25
  `).all(`%${query}%`, `%${query}%`) as User[];
}

// ---------- Login History ----------

export interface LoginHistory {
  id: number;
  user_id: number | null;
  username: string;
  ip_address: string | null;
  hwid_fingerprint: string | null;
  success: number;
  failure_reason: string | null;
  created_at: number;
}

export function logLoginAttempt(
  username: string,
  userId: number | null,
  ip: string | null,
  hwid: string | null,
  success: boolean,
  failureReason?: string
): void {
  db.prepare(`
    INSERT INTO login_history (user_id, username, ip_address, hwid_fingerprint, success, failure_reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, username, ip, hwid, success ? 1 : 0, failureReason || null);
}

export function getLoginHistory(userId: number, limit: number = 20): LoginHistory[] {
  return db.prepare(`
    SELECT * FROM login_history 
    WHERE user_id = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `).all(userId, limit) as LoginHistory[];
}

export function getLoginHistoryByUsername(username: string, limit: number = 20): LoginHistory[] {
  return db.prepare(`
    SELECT * FROM login_history 
    WHERE username = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `).all(username, limit) as LoginHistory[];
}

export function getRecentLogins(limit: number = 50): LoginHistory[] {
  return db.prepare(`
    SELECT * FROM login_history 
    ORDER BY created_at DESC 
    LIMIT ?
  `).all(limit) as LoginHistory[];
}

// ---------- IP Blacklist ----------

export interface IpBlacklist {
  id: number;
  ip_address: string;
  reason: string | null;
  added_by: string | null;
  created_at: number;
}

export function isIpBlacklisted(ip: string): boolean {
  const result = db.prepare("SELECT 1 FROM ip_blacklist WHERE ip_address = ?").get(ip);
  return !!result;
}

export function blacklistIp(ip: string, reason: string | null, addedBy: string): void {
  db.prepare(`
    INSERT OR IGNORE INTO ip_blacklist (ip_address, reason, added_by) VALUES (?, ?, ?)
  `).run(ip, reason, addedBy);
}

export function unblacklistIp(ip: string): boolean {
  const result = db.prepare("DELETE FROM ip_blacklist WHERE ip_address = ?").run(ip);
  return result.changes > 0;
}

export function getBlacklistedIps(): IpBlacklist[] {
  return db.prepare("SELECT * FROM ip_blacklist ORDER BY created_at DESC").all() as IpBlacklist[];
}

// ---------- Audit Log ----------

export interface AuditLog {
  id: number;
  admin_id: string;
  admin_username: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string | null;
  created_at: number;
}

export function logAuditAction(
  adminId: string,
  adminUsername: string | null,
  action: string,
  targetType?: string,
  targetId?: string,
  details?: string
): void {
  db.prepare(`
    INSERT INTO audit_log (admin_id, admin_username, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(adminId, adminUsername, action, targetType || null, targetId || null, details || null);
}

export function getAuditLog(limit: number = 50): AuditLog[] {
  return db.prepare(`
    SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?
  `).all(limit) as AuditLog[];
}

// ---------- User Notes ----------

export interface UserNote {
  id: number;
  user_id: number;
  admin_id: string;
  note: string;
  created_at: number;
}

export function addUserNote(userId: number, adminId: string, note: string): void {
  db.prepare(`
    INSERT INTO user_notes (user_id, admin_id, note) VALUES (?, ?, ?)
  `).run(userId, adminId, note);
}

export function getUserNotes(userId: number): UserNote[] {
  return db.prepare(`
    SELECT * FROM user_notes WHERE user_id = ? ORDER BY created_at DESC
  `).all(userId) as UserNote[];
}

export function deleteUserNote(noteId: number): boolean {
  const result = db.prepare("DELETE FROM user_notes WHERE id = ?").run(noteId);
  return result.changes > 0;
}

// ---------- License Keys ----------

export interface LicenseKey {
  id: number;
  key: string;
  days: number;
  max_uses: number;
  uses: number;
  created_by: string | null;
  created_at: number;
  expires_at: number | null;
}

function generateLicenseKey(): string {
  return randomBytes(16).toString("hex").toUpperCase().match(/.{4}/g)!.join("-");
}

export function createLicenseKey(
  days: number,
  maxUses: number = 1,
  createdBy: string,
  expiresInDays?: number
): LicenseKey {
  const key = generateLicenseKey();
  const expiresAt = expiresInDays 
    ? Math.floor(Date.now() / 1000) + (expiresInDays * 24 * 60 * 60)
    : null;
  
  db.prepare(`
    INSERT INTO license_keys (key, days, max_uses, created_by, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(key, days, maxUses, createdBy, expiresAt);
  
  return getLicenseByKey(key)!;
}

export function getLicenseByKey(key: string): LicenseKey | null {
  return db.prepare("SELECT * FROM license_keys WHERE key = ?").get(key) as LicenseKey | null;
}

export function redeemLicense(userId: number, key: string): { success: boolean; message: string; days?: number } {
  const license = getLicenseByKey(key);
  
  if (!license) {
    return { success: false, message: "Invalid license key" };
  }
  
  if (license.uses >= license.max_uses) {
    return { success: false, message: "License key has been fully redeemed" };
  }
  
  if (license.expires_at && license.expires_at < Math.floor(Date.now() / 1000)) {
    return { success: false, message: "License key has expired" };
  }
  
  // Check if user already redeemed this key
  const existing = db.prepare(`
    SELECT 1 FROM license_redemptions WHERE license_id = ? AND user_id = ?
  `).get(license.id, userId);
  
  if (existing) {
    return { success: false, message: "You have already redeemed this license" };
  }
  
  // Redeem the license
  db.prepare("UPDATE license_keys SET uses = uses + 1 WHERE id = ?").run(license.id);
  db.prepare(`
    INSERT INTO license_redemptions (license_id, user_id) VALUES (?, ?)
  `).run(license.id, userId);
  
  extendSubscription(userId, license.days);
  
  return { success: true, message: `Added ${license.days} days to your subscription!`, days: license.days };
}

export function getAllLicenses(): LicenseKey[] {
  return db.prepare("SELECT * FROM license_keys ORDER BY created_at DESC").all() as LicenseKey[];
}

export function deleteLicense(key: string): boolean {
  const license = getLicenseByKey(key);
  if (!license) return false;
  db.prepare("DELETE FROM license_redemptions WHERE license_id = ?").run(license.id);
  const result = db.prepare("DELETE FROM license_keys WHERE key = ?").run(key);
  return result.changes > 0;
}

// ---------- HWID History ----------

export interface HwidHistory {
  id: number;
  user_id: number;
  hwid_fingerprint: string;
  first_seen: number;
  last_seen: number;
}

export function recordHwidUsage(userId: number, hwid: string): void {
  db.prepare(`
    INSERT INTO hwid_history (user_id, hwid_fingerprint)
    VALUES (?, ?)
    ON CONFLICT(user_id, hwid_fingerprint) DO UPDATE SET last_seen = unixepoch()
  `).run(userId, hwid);
}

export function getHwidHistory(userId: number): HwidHistory[] {
  return db.prepare(`
    SELECT * FROM hwid_history WHERE user_id = ? ORDER BY last_seen DESC
  `).all(userId) as HwidHistory[];
}

export function getUsersWithHwid(hwid: string): { user_id: number; username: string; first_seen: number; last_seen: number }[] {
  return db.prepare(`
    SELECT h.user_id, u.username, h.first_seen, h.last_seen
    FROM hwid_history h
    JOIN users u ON h.user_id = u.id
    WHERE h.hwid_fingerprint = ?
    ORDER BY h.last_seen DESC
  `).all(hwid) as { user_id: number; username: string; first_seen: number; last_seen: number }[];
}

export function detectHwidSharing(hwid: string, currentUserId: number): { shared: boolean; users: string[] } {
  const users = getUsersWithHwid(hwid);
  const otherUsers = users.filter(u => u.user_id !== currentUserId);
  return {
    shared: otherUsers.length > 0,
    users: otherUsers.map(u => u.username)
  };
}

// ---------- Rate Limiting ----------

const RATE_LIMIT_WINDOW = 10; // seconds
const RATE_LIMIT_MAX = 5; // attempts per window

export function checkRateLimit(identifier: string): { allowed: boolean; retryAfter?: number } {
  const now = Math.floor(Date.now() / 1000);
  
  const existing = db.prepare(`
    SELECT attempts, window_start FROM rate_limits WHERE identifier = ?
  `).get(identifier) as { attempts: number; window_start: number } | null;
  
  if (!existing) {
    db.prepare(`
      INSERT INTO rate_limits (identifier, attempts, window_start) VALUES (?, 1, ?)
    `).run(identifier, now);
    return { allowed: true };
  }
  
  // Check if window expired
  if (now - existing.window_start >= RATE_LIMIT_WINDOW) {
    db.prepare(`
      UPDATE rate_limits SET attempts = 1, window_start = ? WHERE identifier = ?
    `).run(now, identifier);
    return { allowed: true };
  }
  
  // Within window
  if (existing.attempts >= RATE_LIMIT_MAX) {
    const retryAfter = RATE_LIMIT_WINDOW - (now - existing.window_start);
    return { allowed: false, retryAfter };
  }
  
  db.prepare(`
    UPDATE rate_limits SET attempts = attempts + 1 WHERE identifier = ?
  `).run(identifier);
  return { allowed: true };
}

export function cleanupRateLimits(): void {
  const cutoff = Math.floor(Date.now() / 1000) - RATE_LIMIT_WINDOW * 2;
  db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(cutoff);
}

// ---------- Ban System ----------

export function banUser(userId: number, reason: string): void {
  db.prepare(`
    UPDATE users SET banned_at = unixepoch(), ban_reason = ?, updated_at = unixepoch() WHERE id = ?
  `).run(reason, userId);
}

export function unbanUser(userId: number): void {
  db.prepare(`
    UPDATE users SET banned_at = NULL, ban_reason = NULL, updated_at = unixepoch() WHERE id = ?
  `).run(userId);
}

export function isUserBanned(user: User): boolean {
  return user.banned_at !== null;
}

// ---------- Referral System ----------

function generateReferralCode(): string {
  return "REF-" + randomBytes(4).toString("hex").toUpperCase();
}

export function ensureReferralCode(userId: number): string {
  const user = getUserById(userId);
  if (!user) throw new Error("User not found");
  
  if (user.referral_code) return user.referral_code;
  
  const code = generateReferralCode();
  db.prepare("UPDATE users SET referral_code = ? WHERE id = ?").run(code, userId);
  return code;
}

export function getUserByReferralCode(code: string): User | null {
  return db.prepare("SELECT * FROM users WHERE referral_code = ?").get(code) as User | null;
}

export function applyReferral(userId: number, referralCode: string): { success: boolean; message: string } {
  const referrer = getUserByReferralCode(referralCode);
  if (!referrer) {
    return { success: false, message: "Invalid referral code" };
  }
  
  const user = getUserById(userId);
  if (!user) {
    return { success: false, message: "User not found" };
  }
  
  if (referrer.id === userId) {
    return { success: false, message: "You cannot refer yourself" };
  }
  
  if (user.referred_by !== null) {
    return { success: false, message: "You have already used a referral code" };
  }
  
  // Apply referral
  db.prepare("UPDATE users SET referred_by = ? WHERE id = ?").run(referrer.id, userId);
  
  // Award bonus days to referrer (e.g., 7 days)
  const REFERRAL_BONUS_DAYS = 7;
  extendSubscription(referrer.id, REFERRAL_BONUS_DAYS);
  
  return { success: true, message: `Referral applied! ${referrer.username} received ${REFERRAL_BONUS_DAYS} bonus days.` };
}

export function getReferralCount(userId: number): number {
  const result = db.prepare("SELECT COUNT(*) as count FROM users WHERE referred_by = ?").get(userId) as { count: number };
  return result.count;
}

export function getReferrals(userId: number): User[] {
  return db.prepare("SELECT * FROM users WHERE referred_by = ? ORDER BY created_at DESC").all(userId) as User[];
}

// ---------- Subscription Expiry Check ----------

export function getUsersExpiringWithin(hours: number): User[] {
  const now = Math.floor(Date.now() / 1000);
  const threshold = now + (hours * 60 * 60);
  return db.prepare(`
    SELECT * FROM users 
    WHERE subscription_expires_at IS NOT NULL 
    AND subscription_expires_at > ? 
    AND subscription_expires_at <= ?
  `).all(now, threshold) as User[];
}
