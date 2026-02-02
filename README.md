# KittyAuth (Judgment Backend)

The official authentication and backend server for **KittyMace (Judgment Client)**.
Built with [Bun](https://bun.sh) and [Elysia](https://elysiajs.com).

> [!WARNING]
> **Educational Purpose Only**
> Like the client, this project is created for educational purposes to demonstrate secure authentication concepts (NaCl crypto, HWID locking, etc.). Use responsibly.

## Features

- **Secure Crypto**: Uses `TweetNaCl` (X25519 + XSalsa20-Poly1305) for all sensitive payload encryption.
- **MITM Protection**: Challenge-response handshake signed by the server's private key.
- **Hardware ID Locking**: Binds users to specific hardware with sharing detection.
- **Discord Integration**: Syncs roles and authentication with a Discord bot.
- **Stripe Integration**: Handles subscriptions and payments via webhooks.
- **Security**: Built-in rate limiting and IP blacklisting.

## Architecture

```mermaid
sequenceDiagram
    participant C as Java Client
    participant S as KittyAuth Server
    
    Note over C,S: 1. Handshake (MITM Protection)
    C->>S: POST /challenge {nonce}
    S-->>C: {signature, serverBoxPubKey, serverSignPubKey}
    C->>C: Verify signature with embedded TRUSTED_KEY
    
    Note over C,S: 2. Authentication
    C->>C: Encrypt(username, password, hwid)
    C->>S: POST /auth {encryptedPayload, clientPubKey}
    S->>S: Decrypt & Verify Checks (DB, HWID, Sub)
    S-->>C: {ok, message}
```

## Getting Started

### Prerequisites

- [Bun](https://bun.sh) (v1.0 or later)
- SQLite (usually included or auto-created)

### Installation

1.  Clone the repository:
    ```bash
    git clone https://github.com/yourusername/kittyauth.git
    cd kittyauth
    ```

2.  Install dependencies:
    ```bash
    bun install
    ```

3.  **Configuration**:
    Copy the example environment file and configure your secrets.
    ```bash
    cp .env.example .env
    ```
    Edit `.env` and fill in the required fields:
    -   `DISCORD_TOKEN` / `APP_ID`: For bot functionality.
    -   `STRIPE_*`: For payments (optional).
    -   `HWID_*`: Security settings.

4.  Start the server:
    ```bash
    bun run dev
    ```

### First Run & Key Generation

On the first run, the server will generate a **key pair** in `server-keys.json`.
You will see output similar to this:

```text
Server listening on http://localhost:3000
Server box public key (hex): <32-byte-hex-key>
Server sign public key (hex): <32-byte-hex-key>  <-- IMPORTANT
```

You **MUST** copy the `Server sign public key` and embed it into your client for the security verification to work.

## Client Integration (KittyMace)

To connect KittyMace (Judgment Client) to this backend:

1.  Open `AuthClient.java` in the client source.
2.  Set authentication to enabled:
    ```java
    private static final boolean AUTH_ENABLED = true;
    ```
3.  Update the `SERVER_URL` to your hosted instance.
4.  **Critical**: Replace `TRUSTED_SERVER_SIGN_PUBKEY` with the key printed during your server startup:
    ```java
    private static final String TRUSTED_SERVER_SIGN_PUBKEY = "your-server-sign-public-key-here";
    ```

## API Extensions

### Stripe Webhooks
The server listens on `/webhook/stripe` for payment events (`checkout.session.completed`, `invoice.payment_succeeded`) to automatically update user subscription status in the database.

### Hardware ID (HWID)
The server tracks user HWIDs.
- **First Login**: The HWID is bound to the account.
- **Subsequent Logins**: The HWID must match exactly.
- **Sharing**: If an HWID is seen on multiple accounts, a warning is logged (configurable to auto-ban).

## License

Unlicense (Public Domain) - See [LICENSE](LICENSE) for details.