#!/usr/bin/env node
// Encrypts or decrypts JSON files with a password (AES-256-GCM, PBKDF2-SHA256).
//
//   RETRO_PASSWORD='long passphrase' node scripts/crypt.mjs encrypt private/team-x.json campaigns/team-x.json
//   RETRO_PASSWORD='long passphrase' node scripts/crypt.mjs decrypt campaigns/team-x.json private/team-x.json
//
// Without RETRO_PASSWORD the script asks for it. Keep plaintext in private/ (gitignored).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { webcrypto as crypto } from "node:crypto";

const ITER = 600_000;
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const unb64 = (s) => new Uint8Array(Buffer.from(s, "base64"));

async function key(password, salt, iter, usage) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}

async function encrypt(plainText, password) {
  JSON.parse(plainText); // fail early on invalid JSON
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await key(password, salt, ITER, "encrypt");
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(plainText)));
  return JSON.stringify({ encrypted: "tavern-v1", iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }, null, 2) + "\n";
}

async function decrypt(envText, password) {
  const env = JSON.parse(envText);
  if (env.encrypted !== "tavern-v1") throw new Error("not an encrypted file");
  const k = await key(password, unb64(env.salt), env.iter, "decrypt");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, k, unb64(env.ct));
  return new TextDecoder().decode(plain);
}

const [mode, input, output] = process.argv.slice(2);
if (!["encrypt", "decrypt"].includes(mode) || !input || !output) {
  console.error("usage: node scripts/crypt.mjs encrypt|decrypt <input> <output>");
  process.exit(1);
}
let password = process.env.RETRO_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question("Password: ");
  rl.close();
}
if (mode === "encrypt" && password.length < 12) {
  console.error("✗ Use a password of at least 12 characters (a sentence works well).");
  process.exit(1);
}
try {
  const result = mode === "encrypt" ? await encrypt(readFileSync(input, "utf8"), password) : await decrypt(readFileSync(input, "utf8"), password);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, result);
  console.log(`✓ ${mode}ed ${input} → ${output}`);
} catch (err) {
  console.error(`✗ ${mode} failed: ${mode === "decrypt" ? "wrong password or damaged file" : err.message}`);
  process.exit(1);
}
