import { createHash, createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from "node:crypto";

const secret = () => {
  const value = process.env.APP_SECRET;
  if (!value) {
    if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET is not configured");
    return "development-only-change-this-secret-before-launch";
  }
  if (Buffer.byteLength(value) < 32) throw new Error("APP_SECRET must contain at least 32 bytes");
  return value;
};
export function authSecretsReady() {
  const required = ["APP_SECRET", "OTP_SECRET", "IP_HASH_SECRET", "DEVICE_HASH_SECRET"];
  return required.every(name => typeof process.env[name] === "string" && Buffer.byteLength(process.env[name]!) >= 32);
}
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const hmac = (value: string, key = secret()) => createHmac("sha256", key).update(value).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const codeHash = (email: string, code: string) => hmac(`${email.toLowerCase()}:${code}`, process.env.OTP_SECRET ?? secret());
export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a, "hex"), right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}
export function encryptPayoutDetails(value: unknown) {
  const keyText = process.env.PAYOUT_ENCRYPTION_KEY;
  if (!keyText) throw new Error("PAYOUT_ENCRYPTION_KEY is not configured");
  const key = Buffer.from(keyText, "base64");
  if (key.length !== 32) throw new Error("PAYOUT_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}
export function decryptPayoutDetails(value: string) {
  const [ivText, tagText, bodyText] = value.split(".");
  const key = Buffer.from(process.env.PAYOUT_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32 || !ivText || !tagText || !bodyText) throw new Error("Invalid payout encryption configuration");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(bodyText, "base64url")), decipher.final()]).toString("utf8"));
}
export function clientIp(request: Request) {
  const real = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return real || forwarded || "unknown";
}
export function localDayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: process.env.APP_TIME_ZONE ?? "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function isStreakActive(lastCheckInDay: string | null | undefined, now = new Date()) {
  if (!lastCheckInDay) return false;
  const today = localDayKey(now);
  const yesterdayDate = new Date(`${today}T12:00:00+08:00`);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.APP_TIME_ZONE ?? "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(yesterdayDate);
  return lastCheckInDay === today || lastCheckInDay === yesterday;
}
