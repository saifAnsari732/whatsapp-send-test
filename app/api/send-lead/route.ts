import {
  randomInt,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { lead } from "../../../lib/schema";
import {
  configured,
  delivery,
  sendOtp,
  sendWelcome,
  sendWhatsAppNotification,
} from "../../../lib/whatsappService";

const schema = lead.extend({
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
const challenges = new Map<
  string,
  {
    digest: Buffer;
    expires: number;
    tries: number;
    busy: boolean;
    welcomeSent?: boolean;
  }
>();
const limits = new Map<string, { expires: number; count: number }>();
const secret = randomBytes(32);
const hash = (input: unknown) =>
  createHmac("sha256", secret).update(JSON.stringify(input)).digest();
function allowed(id: string, max: number) {
  let entry = limits.get(id);
  if (!entry || entry.expires <= Date.now()) {
    entry = { expires: Date.now() + 600000, count: 0 };
    limits.set(id, entry);
  }
  return ++entry.count <= max;
}
function fail(error: string, status: number, retry?: number) {
  return Response.json(
    { error },
    { status, headers: retry ? { "Retry-After": String(retry) } : {} },
  );
}
export async function POST(req: Request) {
  try {
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return fail("Expected JSON", 415);
    if (Number(req.headers.get("content-length")) > 8192)
      return fail("Request too large", 413);
    const ip =
      process.env.TRUST_REAL_IP === "true"
        ? req.headers.get("x-real-ip")
        : null;
    const now = Date.now();
    for (const map of [limits, challenges])
      for (const [key, item] of map) if (item.expires <= now) map.delete(key);
    if (
      !allowed("global", 1200) ||
      !allowed("ip:" + (ip || "shared"), ip ? 40 : 600)
    )
      return fail("Please try again later.", 429);
    const reader = req.body?.getReader();
    let body = "";
    const decoder = new TextDecoder();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
      if (body.length > 8192) {
        await reader.cancel();
        return fail("Request too large", 413);
      }
    }
    let parsed;
    try {
      parsed = schema.safeParse(JSON.parse(body + decoder.decode()));
    } catch {
      return fail("Invalid JSON", 400);
    }
    if (!parsed.success)
      return fail("Check your contact details and code.", 400);
    const { code, ...details } = parsed.data;
    const key = hash(details.phone).toString("hex");
    if (process.env.NEXT_PUBLIC_REQUIRE_OTP !== "true") {
      if (code) return fail("Unexpected code", 400);
      if (!process.env.TECHMINE_API_KEY)
        return fail("WhatsApp setup is incomplete.", 503);
      if (!allowed("direct" + key, 3) || !allowed("sends", 100))
        return fail("Please try again in 10 minutes.", 429, 600);
      const lock = "busy" + key;
      if (limits.has(lock))
        return fail("Already submitted. Please wait a minute.", 429, 60);
      limits.set(lock, { count: 1, expires: Date.now() + 60000 });
      const greeting = await sendWelcome(details);
      if (!greeting.success) {
        limits.delete(lock);
        return fail(greeting.error, greeting.status, greeting.retry);
      }
      console.info(
        "Lead",
        process.env.LOG_LEAD_PII === "true"
          ? details
          : { phoneEnding: details.phone.slice(-4) },
      );
      const [state] = await Promise.all([
        delivery(greeting.data),
        configured() ? sendWhatsAppNotification(details) : null,
      ]);
      if (state === "failed")
        return fail("WhatsApp delivery failed. Please contact support.", 502);
      return Response.json({
        success: true,
        welcomeSent: true,
        delivery: state,
      });
    }
    if (!configured())
      return fail("WhatsApp setup is incomplete. Contact support.", 503);
    const current = challenges.get(key);
    if (current?.busy) return fail("Request in progress.", 409);
    if (!code) {
      if (current && current.expires > Date.now() + 540000)
        return fail("Wait a minute before requesting another code.", 429, 60);
      if (!allowed("send" + key, 3) || !allowed("sends", 100))
        return fail("Code limit reached. Try again in 10 minutes.", 429, 600);
      const pin = String(randomInt(100000, 1000000));
      const record = {
        digest: hash({ ...details, code: pin }),
        expires: Date.now() + 600000,
        tries: 0,
        busy: true,
      };
      challenges.set(key, record);
      const result = await sendOtp(details, pin);
      if (!result.success) {
        challenges.delete(key);
        return fail(result.error, result.status, result.retry);
      }
      record.busy = false;
      return Response.json({ sent: true }, { status: 201 });
    }
    // Bind verification to the complete validated submission and lock concurrent retries.
    if (
      !current ||
      current.expires <= Date.now() ||
      !timingSafeEqual(current.digest, hash({ ...details, code }))
    ) {
      if (current && ++current.tries >= 5) challenges.delete(key);
      return fail(
        "Invalid or expired code. Request a new code if needed.",
        400,
      );
    }
    current.busy = true;
    console.info(
      "Verified lead",
      process.env.LOG_LEAD_PII === "true"
        ? details
        : { phoneEnding: details.phone.slice(-4) },
    );
    // Start both requests immediately. Keep a successful greeting across admin retries.
    const [welcome, result] = await Promise.all([
      current.welcomeSent
        ? Promise.resolve({ success: true } as const)
        : sendWelcome(details),
      sendWhatsAppNotification(details),
    ]);
    current.welcomeSent = welcome.success;
    if (!welcome.success)
      console.warn("Customer welcome failed", welcome.status, welcome.retry);
    if (!result.success) {
      current.busy = false;
      return fail(result.error, result.status, result.retry);
    }
    challenges.delete(key);
    return Response.json({ success: true, welcomeSent: welcome.success });
  } catch {
    console.error("Lead processing failed");
    return fail("Unable to process request.", 500);
  }
}
