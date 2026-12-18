import { pbkdf2 } from "@noble/hashes/pbkdf2";
import { sha256 as sha256Digest } from "@noble/hashes/sha256";
import { json } from "./http.js";

const SESSION_COOKIE = "__Host-moneta_session";

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256(value) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

// Workers caps each PBKDF2 operation at 100,000 iterations. Version 2
// feeds each 256-bit result into the next stage, keeping 400k total rounds.
// This is a distinct format, never reinterpret an old hash as a chained one.
export function passwordSalt() {
  return "v2:" + randomHex(16);
}

async function derive(input, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", input, "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
}

export async function passwordHash(password, saltHex) {
  const versioned = saltHex.startsWith("v2:");
  const salt = Uint8Array.from(saltHex.replace(/^v2:/, "").match(/.{2}/g), byte => parseInt(byte, 16));
  let input = new TextEncoder().encode(password);
  if (!versioned) {
    try {
      return bytesToHex(await derive(input, salt, 310000));
    } catch (error) {
      if (error.name !== "NotSupportedError") throw error;
      return bytesToHex(pbkdf2(sha256Digest, input, salt, { c: 310000, dkLen: 32 }));
    }
  }
  for (let stage = 0; stage < 4; stage++) input = await derive(input, salt, 100000);
  return bytesToHex(input);
}

export async function verifyPassword(password, saltHex, stored) {
  // Untagged accounts may also have been created with the Workers limit.
  if (/^[0-9a-f]{32}$/i.test(saltHex)) {
    const salt = Uint8Array.from(saltHex.match(/../g), byte => parseInt(byte, 16));
    const candidate = await derive(new TextEncoder().encode(password), salt, 100000);
    if (constantTimeEqual(bytesToHex(candidate), stored)) return true;
  }
  return constantTimeEqual(await passwordHash(password, saltHex), stored);
}

export function randomHex(byteLength) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToHex(bytes);
}

export function secureToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
  }
  return difference === 0;
}

function getCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return "";
}

export async function authenticate(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!/^[a-f0-9]{64}$/.test(token)) return { response: json({ error: "Authentication required." }, 401) };
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  try {
    const row = await env.DB.prepare(
      "SELECT users.id, users.full_name, users.email, users.created_at, sessions.token_hash FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ? LIMIT 1"
    ).bind(tokenHash, now).first();
    if (!row) return { response: json({ error: "Session expired. Please sign in again." }, 401) };
    const expected = request.headers.get("X-Moneta-User");
    if (expected && expected !== row.id) return { response: json({ error: "Account changed. Reload Moneta." }, 401) };
    return { user: { id: row.id, fullName: row.full_name, email: row.email, createdAt: row.created_at }, tokenHash };
  } catch (error) {
    console.error("Authentication database lookup failed.");
    return { response: json({ error: "Authentication service is temporarily unavailable." }, 503) };
  }
}

export async function requireUser(context) {
  return authenticate(context.request, context.env);
}
