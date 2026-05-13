const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function base64UrlEncode(value) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 ? "=".repeat(4 - (normalized.length % 4)) : "";
  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

class AuthStore {
  constructor(baseDir, userName = "Sri") {
    this.filePath = path.join(baseDir, "auth.json");
    this.defaultUserName = String(userName || "Sri").trim();
    this.ensureLoaded();
  }

  ensureLoaded() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });

    if (fs.existsSync(this.filePath)) {
      return;
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const secret = crypto.randomBytes(32).toString("hex");
    const username = this.defaultUserName.toLowerCase();
    const password = "letswork";

    const payload = {
      username,
      displayName: this.defaultUserName,
      salt,
      passwordHash: hashPassword(password, salt),
      tokenSecret: secret
    };

    fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), "utf8");
  }

  read() {
    return JSON.parse(fs.readFileSync(this.filePath, "utf8"));
  }

  verifyCredentials(username, password) {
    const auth = this.read();
    const normalizedUser = String(username || "").trim().toLowerCase();
    const passwordHash = hashPassword(String(password || ""), auth.salt);

    if (normalizedUser !== auth.username || passwordHash !== auth.passwordHash) {
      return null;
    }

    return {
      username: auth.username,
      displayName: auth.displayName
    };
  }

  createToken(user) {
    const auth = this.read();
    const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payload = base64UrlEncode(JSON.stringify({
      sub: user.username,
      name: user.displayName,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    }));
    const signature = crypto
      .createHmac("sha256", auth.tokenSecret)
      .update(`${header}.${payload}`)
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

    return `${header}.${payload}.${signature}`;
  }

  verifyToken(token) {
    const auth = this.read();
    const parts = String(token || "").split(".");
    if (parts.length !== 3) {
      return null;
    }

    const [header, payload, signature] = parts;
    const expected = crypto
      .createHmac("sha256", auth.tokenSecret)
      .update(`${header}.${payload}`)
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

    if (expected !== signature) {
      return null;
    }

    try {
      const parsed = JSON.parse(base64UrlDecode(payload));
      if (parsed.exp < Date.now()) {
        return null;
      }

      return {
        username: parsed.sub,
        displayName: parsed.name
      };
    } catch (error) {
      return null;
    }
  }
}

module.exports = {
  AuthStore
};
