import "server-only";
import { e164, type Lead, lead } from "./schema";
const env = process.env;
type Result =
  | { success: true; data: unknown }
  | { success: false; error: string; status: number; retry?: number };
export function configured() {
  return !!(
    env.TECHMINE_API_KEY &&
    lead.shape.phone.safeParse(env.ADMIN_WHATSAPP_NUMBER).success &&
    env.ADMIN_TEMPLATE &&
    (env.ADMIN_PROVIDER === "techmine" ||
      (["interakt", "ultramsg", "generic"].includes(env.ADMIN_PROVIDER || "") &&
        env.THIRD_PARTY_API_URL &&
        env.THIRD_PARTY_API_KEY))
  );
}
async function post(
  provider: string,
  payload: object,
  otp = false,
): Promise<Result> {
  try {
    const tech = provider === "techmine";
    const key = (tech ? env.TECHMINE_API_KEY : env.THIRD_PARTY_API_KEY)
      ?.trim()
      .replace(/^Bearer\s+/i, "");
    const url = new URL(
      (tech
        ? env.TECHMINE_API_URL || "https://www.techmine.online/api/v1/messages"
        : env.THIRD_PARTY_API_URL)!,
    );
    if (
      !key ||
      url.protocol !== "https:" ||
      (tech && url.href !== "https://www.techmine.online/api/v1/messages")
    )
      throw Error();
    const ultra = provider === "ultramsg";
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: ultra
        ? {}
        : {
            "Content-Type": "application/json",
            Authorization:
              (provider === "interakt" ? "Basic " : "Bearer ") + key,
          },
      body: ultra
        ? new URLSearchParams({ token: key, ...payload })
        : JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    const receipt = data?.data ?? data;
    const status = response.status;
    const sent = tech
      ? (status === 201 || (!otp && status === 200)) &&
        !data?.error &&
        data?.success !== false &&
        ["sent", "delivered", "read"].includes(
          receipt?.status?.toLowerCase?.(),
        ) &&
        !!receipt.message_id &&
        (!otp ||
          ["message_id", "whatsapp_message_id", "conversation_id"].every(
            (k) => receipt[k] != null,
          ))
      : ultra
        ? String(data?.sent) === "true"
        : provider === "interakt"
          ? data?.result === true
          : data && data.success !== false && !data.error;
    if (response.ok && sent)
      return {
        success: true,
        data: tech ? receipt : (data.data ?? data.id ?? null),
      };
    const reason = String(
      data?.error?.message ?? data?.message ?? data?.error ?? "",
    );
    const category = /allowlist|whitelist|ip address/i.test(reason)
      ? "ip-policy"
      : /scope|permission/i.test(reason)
        ? "permission"
        : /template/i.test(reason)
          ? "template"
          : /credit|balance|billing/i.test(reason)
            ? "billing"
            : data
              ? "provider"
              : "non-json";
    console.warn("WhatsApp rejected request", {
      provider,
      status,
      category,
      region: env.VERCEL_REGION,
    });
    if (status === 429) {
      const value = response.headers.get("retry-after") || "60";
      const retry = Math.max(
        1,
        Math.ceil(
          Number(value) || (Date.parse(value) - Date.now()) / 1000 || 60,
        ),
      );
      return {
        success: false,
        status: 429,
        retry,
        error: "Too many requests. Try again in " + retry + " seconds.",
      };
    }
    return {
      success: false,
      status: status === 401 ? 503 : 502,
      error:
        status === 400
          ? "Message rejected. Check your details or contact support."
          : status === 401
            ? "Messaging is unavailable. Contact support."
            : status === 403
              ? "WhatsApp access denied (403). Please contact support."
              : status >= 500
                ? "WhatsApp service unavailable (" +
                  status +
                  "). Please try later."
                : response.ok
                  ? "Message status is unclear. Please check WhatsApp before retrying."
                  : "WhatsApp request rejected (" +
                    status +
                    "). Please contact support.",
    };
  } catch {
    console.error("WhatsApp connection failed", provider);
    return {
      success: false,
      status: 502,
      error: "Messaging unavailable. Please try again later.",
    };
  }
}
export function sendOtp({ name, phone }: Lead, code: string) {
  return post(
    "techmine",
    {
      to: e164(phone),
      name,
      type: "template",
      channel: "cloud",
      otp_code: code,
      template: {
        name: "otp_verify",
        language: "en_US",
        params: [code],
        button_params: { "0": code },
      },
    },
    true,
  );
}
export async function delivery(receipt: unknown) {
  const data = receipt as { message_id: string; status: string };
  if (["delivered", "read"].includes(data.status)) return "delivered";
  console.info("Techmine message ID", data.message_id);
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    try {
      const response = await fetch(
        "https://www.techmine.online/api/v1/messages/status?message_id=" +
          encodeURIComponent(data.message_id),
        {
          headers: { Authorization: "Bearer " + env.TECHMINE_API_KEY },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(4000),
        },
      );
      if (!response.ok) {
        console.warn("Status unavailable", response.status);
        break;
      }
      const result = await response.json();
      const state = result.data?.status ?? result.status;
      if (state === "failed") return "failed";
      if (state === "read" || state === "delivered") return "delivered";
    } catch {
      break;
    }
  }
  return "sent";
}
export function sendWelcome({ name, phone }: Lead) {
  if (env.WELCOME_TEMPLATE === "")
    return post("techmine", {
      to: e164(phone),
      name,
      type: "text",
      text: "Welcome!",
    });
  // Migrate the original sample template even on deployments with the old setting.
  const configuredTemplate = env.WELCOME_TEMPLATE?.trim();
  const template =
    !configuredTemplate || configuredTemplate === "hello_world"
      ? "lead_test"
      : configuredTemplate;
  return post("techmine", {
    to: e164(phone),
    name,
    type: "template",
    template: {
      name: template,
      language: env.WELCOME_LANGUAGE?.trim() || "en_US",
      // Techmine uses params[0] for {{1}}. Contact metadata alone won't fill it.
      ...(template === "lead_test" ? { params: [name] } : {}),
    },
  });
}
export function sendWhatsAppNotification({ name, phone, address }: Lead) {
  const to = e164(env.ADMIN_WHATSAPP_NUMBER!);
  const time =
    new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
  const params = [name, e164(phone), address, time];
  const message = `*New Lead Alert!*\n\nName: ${name}\nPhone: ${params[1]}\nAddress: ${address}\nTime: ${time}`;
  const provider = env.ADMIN_PROVIDER!;
  const language = env.ADMIN_LANGUAGE;
  const template = env.ADMIN_TEMPLATE;
  switch (provider) {
    case "techmine":
      return post(provider, {
        to,
        name: "Admin",
        type: "template",
        channel: "cloud",
        template: { name: template, language, params },
      });
    case "interakt":
      return post(provider, {
        countryCode: "+91",
        phoneNumber: to.slice(3),
        type: "Template",
        template: {
          name: template,
          languageCode: language,
          bodyValues: params,
        },
      });
    case "ultramsg":
      return post(provider, { to, body: message });
    default:
      return post(provider, {
        phoneNumber: to.slice(1),
        type: "Text",
        message,
      });
  }
}
