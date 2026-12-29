import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt)).toString("base64")}`;
}

/** An empty hash takes just as long as a real one and never matches. */
export async function checkPassword(password: string, hash: string): Promise<boolean> {
  const [salt = "", expected = ""] = hash.split(".");
  const key = await derive(password, Buffer.from(salt, "base64"));
  const want = Buffer.from(expected, "base64");
  return want.length === key.length && timingSafeEqual(want, key);
}
