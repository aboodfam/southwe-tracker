"use node";

import { scrypt, timingSafeEqual } from "node:crypto";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

// Match Lucia 3 Scrypt, including its use of the hex salt as UTF-8 text.
export async function matchesPassword(password: string, hash: string) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)) return false;
  const [salt, expected] = hash.split(":");
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 64,
      { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, result) => error ? reject(error) : resolve(result));
  });
  return timingSafeEqual(key, Buffer.from(expected, "hex"));
}

export const verify = internalAction({
  args: { password: v.string(), hash: v.string() },
  handler: (_, { password, hash }) => matchesPassword(password, hash),
});
