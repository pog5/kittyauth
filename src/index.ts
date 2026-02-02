import { Elysia, t } from "elysia";
import { db } from "./db";
import nacl from "tweetnacl";
import { decode as b64decode } from "base64-arraybuffer";
import { encode as b64encode } from "base64-arraybuffer";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { startDiscordBot } from "./bot/bot";
import { handleStripeWebhook, verifySession, isStripeConfigured } from "./bot/stripe";
import { 
  getUserByDiscordId, 
  getUserByUsername,
  logLoginAttempt,
  isIpBlacklisted,
  checkRateLimit,
  recordHwidUsage,
  detectHwidSharing,
  isUserBanned,
  User,
} from "./bot/database";

const KEYS_FILE = "server-keys.json";

// ---------- Helper: decrypt ----------
function decryptPayload(
  base64: string,
  clientPublicKey: Uint8Array,
  serverSecretKey: Uint8Array,
) {
  const ciphertext = new Uint8Array(b64decode(base64));
  // NaCl box expects: nonce (24) + message
  const nonce = ciphertext.slice(0, 24);
  const encrypted = ciphertext.slice(24);
  const decrypted = nacl.box.open(encrypted, nonce, clientPublicKey, serverSecretKey);
  if (!decrypted) throw new Error("Decryption failed");
  return new TextDecoder().decode(decrypted);
}

// ---------- HWID Parsing ----------
interface HardwareInfo {
  hostname: string;
  osName: string;
  osVersion: string;
  osArch: string;
  userName: string;
  userHome: string;
  javaVersion: string;
  processors: string;
  maxMemory: string;
  processorId: string;
  computerName: string;
  numProcessors: string;
}

function parseHwid(hwidString: string): HardwareInfo {
  const parts = hwidString.split("|");
  return {
    hostname: parts[0] || "",
    osName: parts[1] || "",
    osVersion: parts[2] || "",
    osArch: parts[3] || "",
    userName: parts[4] || "",
    userHome: parts[5] || "",
    javaVersion: parts[6] || "",
    processors: parts[7] || "",
    maxMemory: parts[8] || "",
    processorId: parts[9] || "",
    computerName: parts[10] || "",
    numProcessors: parts[11] || "",
  };
}

// Generate a fingerprint from all hardware info (for DB matching)
function generateHwidFingerprint(hwid: HardwareInfo): string {
  // Use all identifiers
  const all = [
    hwid.hostname,
    hwid.osName,
    hwid.osVersion,
    hwid.osArch,
    hwid.userName,
    hwid.userHome,
    hwid.javaVersion,
    hwid.processors,
    hwid.maxMemory,
    hwid.processorId,
    hwid.computerName,
    hwid.numProcessors,
  ].join("|");
  
  // Create a hash for consistent storage
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(all);
  return hasher.digest("hex").slice(0, 32);
}

// ---------- Key Persistence ----------
interface StoredKeys {
  boxPublicKey: string;   // hex
  boxSecretKey: string;   // hex
  signPublicKey: string;  // hex
  signSecretKey: string;  // hex
}

function loadOrCreateKeys() {
  if (existsSync(KEYS_FILE)) {
    console.log("Loading existing keys from", KEYS_FILE);
    const data: StoredKeys = JSON.parse(readFileSync(KEYS_FILE, "utf-8"));
    return {
      boxKeyPair: {
        publicKey: Uint8Array.from(Buffer.from(data.boxPublicKey, "hex")),
        secretKey: Uint8Array.from(Buffer.from(data.boxSecretKey, "hex")),
      },
      signKeyPair: {
        publicKey: Uint8Array.from(Buffer.from(data.signPublicKey, "hex")),
        secretKey: Uint8Array.from(Buffer.from(data.signSecretKey, "hex")),
      },
    };
  }

  console.log("Generating new keys...");
  const boxKeyPair = nacl.box.keyPair();
  const signKeyPair = nacl.sign.keyPair();

  const keysToStore: StoredKeys = {
    boxPublicKey: Buffer.from(boxKeyPair.publicKey).toString("hex"),
    boxSecretKey: Buffer.from(boxKeyPair.secretKey).toString("hex"),
    signPublicKey: Buffer.from(signKeyPair.publicKey).toString("hex"),
    signSecretKey: Buffer.from(signKeyPair.secretKey).toString("hex"),
  };

  writeFileSync(KEYS_FILE, JSON.stringify(keysToStore, null, 2));
  console.log("Keys saved to", KEYS_FILE);

  return { boxKeyPair, signKeyPair };
}

// ---------- Server Keys ----------
const { boxKeyPair: SERVER_KEYPAIR, signKeyPair: SERVER_SIGN_KEYPAIR } = loadOrCreateKeys();
new Elysia()
  // ---------- Challenge endpoint for MITM protection ----------
  .post(
    "/challenge",
    ({ body: { nonce } }) => {
      // Client sends a random nonce, server signs it to prove identity
      const nonceBytes = new Uint8Array(b64decode(nonce));
      const signature = nacl.sign.detached(nonceBytes, SERVER_SIGN_KEYPAIR.secretKey);
      
      return {
        signature: b64encode(signature.buffer as ArrayBuffer),
        serverBoxPubKey: Buffer.from(SERVER_KEYPAIR.publicKey).toString("hex"),
        serverSignPubKey: Buffer.from(SERVER_SIGN_KEYPAIR.publicKey).toString("hex"),
      };
    },
    {
      body: t.Object({
        nonce: t.String(), // base64 encoded random bytes
      }),
    },
  )
  // ---------- Auth endpoint ----------
  .post(
    "/auth",
    ({ body: { payload, clientPubKey }, request }) => {
      // Get client IP from request
      const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() 
        || request.headers.get("x-real-ip")
        || "unknown";
      
      // 1️⃣ Rate limiting check (5 attempts per 10 seconds per IP)
      const rateCheck = checkRateLimit(ip);
      if (!rateCheck.allowed) {
        return { ok: false, message: `Rate limited. Try again in ${rateCheck.retryAfter} seconds.` };
      }
      
      // 2️⃣ Check IP blacklist
      if (isIpBlacklisted(ip)) {
        return { ok: false, message: "Access denied" };
      }
      
      // 3️⃣ decode client public key (hex → Uint8Array)
      const clientPub = Uint8Array.from(Buffer.from(clientPubKey, "hex"));
      
      // 4️⃣ decrypt the payload
      let data: { username: string; password: string; hardwareId: string };
      let hwidFingerprint: string;
      
      try {
        const json = decryptPayload(payload, clientPub, SERVER_KEYPAIR.secretKey);
        data = JSON.parse(json) as {
          username: string;
          password: string;
          hardwareId: string;
        };
        
        const hwidString = decryptPayload(data.hardwareId, clientPub, SERVER_KEYPAIR.secretKey);
        const hwid = parseHwid(hwidString);
        hwidFingerprint = generateHwidFingerprint(hwid);
      } catch (error) {
        logLoginAttempt("unknown", null, ip, null, false, "Decryption failed");
        return { ok: false, message: "Invalid payload" };
      }
      
      console.log("Auth attempt for user:", data.username, "from IP:", ip);
      
      // 5️⃣ First check username + password
      const user = getUserByUsername(data.username);
      
      if (!user || user.password !== data.password) {
        logLoginAttempt(data.username, user?.id || null, ip, hwidFingerprint, false, "Invalid credentials");
        return { ok: false, message: "Invalid credentials" };
      }
      
      // 6️⃣ Check if user is banned
      if (isUserBanned(user)) {
        logLoginAttempt(data.username, user.id, ip, hwidFingerprint, false, "User banned");
        return { ok: false, message: `Account banned: ${user.ban_reason || "No reason provided"}` };
      }
      
      // 7️⃣ Check subscription status
      if (user.subscription_expires_at !== null) {
        const now = Math.floor(Date.now() / 1000);
        if (user.subscription_expires_at < now) {
          logLoginAttempt(data.username, user.id, ip, hwidFingerprint, false, "Subscription expired");
          return { ok: false, message: "Subscription expired" };
        }
      }
      
      // 8️⃣ Record HWID usage and check for sharing
      recordHwidUsage(user.id, hwidFingerprint);
      const sharingCheck = detectHwidSharing(hwidFingerprint, user.id);
      if (sharingCheck.shared) {
        console.warn(`HWID sharing detected for ${data.username}! Also used by: ${sharingCheck.users.join(", ")}`);
        // Log but don't block - you can change this to block if desired
      }
      
      // 9️⃣ Handle HWID: if null/empty, set it; otherwise verify it matches
      if (!user.hardware_id) {
        const updateStmt = db.prepare(
          "UPDATE users SET hardware_id = ?, updated_at = unixepoch() WHERE id = ?",
        );
        updateStmt.run(hwidFingerprint, user.id);
        console.log("HWID bound for user:", data.username, "->", hwidFingerprint);
        logLoginAttempt(data.username, user.id, ip, hwidFingerprint, true);
        return { ok: true, message: "Authenticated (HWID bound)" };
      }
      
      // 🔟 HWID is set - verify it matches
      if (user.hardware_id !== hwidFingerprint) {
        logLoginAttempt(data.username, user.id, ip, hwidFingerprint, false, "Hardware mismatch");
        return { ok: false, message: "Hardware mismatch" };
      }
      
      logLoginAttempt(data.username, user.id, ip, hwidFingerprint, true);
      return { ok: true, message: "Authenticated" };
    },
    {
      // 👇 validation (see Elysia docs on schema)【source: essential/validation#schema-type】
      body: t.Object({
        payload: t.String(),        // base64 encrypted blob
        clientPubKey: t.String(),   // hex‑encoded public key
      }),
    },
  )
  // ---------- Stripe Webhook ----------
  .post(
    "/webhook/stripe",
    async ({ request }) => {
      const signature = request.headers.get("stripe-signature");
      if (!signature) {
        return { success: false, message: "Missing signature" };
      }
      
      const body = await request.text();
      const result = await handleStripeWebhook(body, signature);
      return result;
    },
  )
  // ---------- Payment Success Page ----------
  .get(
    "/payment/success",
    async ({ query }) => {
      const sessionId = query.session_id;
      if (!sessionId) {
        return new Response("Invalid session", { status: 400 });
      }
      
      const isPaid = await verifySession(sessionId);
      
      if (isPaid) {
        return new Response(
          `<!DOCTYPE html>
          <html>
          <head><title>Payment Successful</title></head>
          <body style="font-family: system-ui; text-align: center; padding: 50px;">
            <h1>✅ Payment Successful!</h1>
            <p>Your subscription has been activated.</p>
            <p>Use <code>/status</code> in Discord to see your account details.</p>
          </body>
          </html>`,
          { headers: { "Content-Type": "text/html" } }
        );
      }
      
      return new Response("Payment not verified", { status: 400 });
    },
  )
  // ---------- Payment Cancel Page ----------
  .get(
    "/payment/cancel",
    () => {
      return new Response(
        `<!DOCTYPE html>
        <html>
        <head><title>Payment Cancelled</title></head>
        <body style="font-family: system-ui; text-align: center; padding: 50px;">
          <h1>❌ Payment Cancelled</h1>
          <p>You can try again anytime using <code>/buy</code> in Discord.</p>
        </body>
        </html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    },
  )
  .listen({
    hostname: "0.0.0.0",   // ← IPv4 bind
    port: 3000,
  });

// Start Discord bot
startDiscordBot();

console.log(`Server listening on http://localhost:3000`);
console.log("Server box public key (hex):", Buffer.from(SERVER_KEYPAIR.publicKey).toString("hex"));
console.log("Server sign public key (hex):", Buffer.from(SERVER_SIGN_KEYPAIR.publicKey).toString("hex"));
