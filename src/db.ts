import Database from "bun:sqlite";
export const db = new Database("users.db");

// Create tables if they don't exist
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    hardware_id TEXT,
    discord_id TEXT UNIQUE,
    subscription_expires_at INTEGER,
    banned_at INTEGER,
    ban_reason TEXT,
    referral_code TEXT UNIQUE,
    referred_by INTEGER,
    created_at INTEGER DEFAULT (unixepoch()),
    updated_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (referred_by) REFERENCES users(id)
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS hwid_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    reset_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stripe_session_id TEXT UNIQUE,
    discord_id TEXT NOT NULL,
    created_at INTEGER DEFAULT (unixepoch())
  )
`);

// Login history - track all auth attempts
db.exec(`
  CREATE TABLE IF NOT EXISTS login_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL,
    ip_address TEXT,
    hwid_fingerprint TEXT,
    success INTEGER NOT NULL,
    failure_reason TEXT,
    created_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

// IP blacklist
db.exec(`
  CREATE TABLE IF NOT EXISTS ip_blacklist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL UNIQUE,
    reason TEXT,
    added_by TEXT,
    created_at INTEGER DEFAULT (unixepoch())
  )
`);

// Audit log - track admin actions
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id TEXT NOT NULL,
    admin_username TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    details TEXT,
    created_at INTEGER DEFAULT (unixepoch())
  )
`);

// User notes
db.exec(`
  CREATE TABLE IF NOT EXISTS user_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    admin_id TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

// License keys
db.exec(`
  CREATE TABLE IF NOT EXISTS license_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    days INTEGER NOT NULL,
    max_uses INTEGER DEFAULT 1,
    uses INTEGER DEFAULT 0,
    created_by TEXT,
    created_at INTEGER DEFAULT (unixepoch()),
    expires_at INTEGER
  )
`);

// License key redemptions
db.exec(`
  CREATE TABLE IF NOT EXISTS license_redemptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    license_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    redeemed_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (license_id) REFERENCES license_keys(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

// HWID history - track all HWIDs used by each user
db.exec(`
  CREATE TABLE IF NOT EXISTS hwid_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    hwid_fingerprint TEXT NOT NULL,
    first_seen INTEGER DEFAULT (unixepoch()),
    last_seen INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (user_id) REFERENCES users(id),
    UNIQUE(user_id, hwid_fingerprint)
  )
`);

// Rate limiting
db.exec(`
  CREATE TABLE IF NOT EXISTS rate_limits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identifier TEXT NOT NULL,
    attempts INTEGER DEFAULT 1,
    window_start INTEGER DEFAULT (unixepoch())
  )
`);

// Migration: Add new columns to existing users table if they don't exist
// SQLite doesn't have IF NOT EXISTS for ALTER TABLE, so we catch errors
function safeAddColumn(table: string, column: string, type: string) {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch (e) {
    // Column already exists, ignore
  }
}

safeAddColumn("users", "banned_at", "INTEGER");
safeAddColumn("users", "ban_reason", "TEXT");
safeAddColumn("users", "referral_code", "TEXT");
safeAddColumn("users", "referred_by", "INTEGER");

// Create indexes for faster lookups
db.exec(`CREATE INDEX IF NOT EXISTS idx_users_discord_id ON users(discord_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_hwid_resets_user_id ON hwid_resets(user_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_login_history_user_id ON login_history(user_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_login_history_created_at ON login_history(created_at)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_ip_blacklist_ip ON ip_blacklist(ip_address)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_hwid_history_hwid ON hwid_history(hwid_fingerprint)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_rate_limits_identifier ON rate_limits(identifier)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_license_keys_key ON license_keys(key)`);
