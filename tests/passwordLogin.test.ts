// @vitest-environment node
import { expect, test } from "vitest";
import { Scrypt } from "lucia";
import { matchesPassword } from "../convex/passwordNode";

test("existing Lucia passwords retain normalization and reject incorrect input", async () => {
  const hash = await new Scrypt().hash("café-123456");
  expect(await matchesPassword("cafe\u0301-123456", hash)).toBe(true);
  expect(await matchesPassword("incorrect", hash)).toBe(false);
  expect(await matchesPassword("anything", "invalid")).toBe(false);
});

import { generateKeyPairSync } from "node:crypto";
import { vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";

test("password sign-in issues a session only for valid credentials", async () => {
  const t = convexTest(schema, import.meta.glob("../convex/**/*.{ts,js}"));
  const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  vi.stubEnv("JWT_PRIVATE_KEY", key.export({ type: "pkcs8", format: "pem" }).toString());
  vi.stubEnv("CONVEX_SITE_URL", "https://example.invalid");
  try {
    const email = "login@example.invalid";
    const password = "synthetic-password";
    const secret = await new Scrypt().hash(password);
    await t.run(async ctx => {
      const userId = await ctx.db.insert("users", { email });
      await ctx.db.insert("authAccounts", { userId, provider: "password", providerAccountId: email, secret });
    });
    const login = (value: string) => t.action(api.auth.signIn, {
      provider: "password", params: { flow: "signIn", email, password: value },
    });
    await expect(login("wrong")).rejects.toThrow("Invalid credentials");
    expect(await t.run(ctx => ctx.db.query("authRateLimits").first())).toMatchObject({ attemptsLeft: 9 });
    expect((await login(password)).tokens?.token).toBeTruthy();
    expect(await t.run(ctx => ctx.db.query("authRateLimits").first())).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
