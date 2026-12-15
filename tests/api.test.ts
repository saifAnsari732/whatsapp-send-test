import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/send-lead/route";
Object.assign(process.env, {
  NEXT_PUBLIC_REQUIRE_OTP: "true",
  ADMIN_PROVIDER: "techmine",
  ADMIN_TEMPLATE: "lead_alert",
  WELCOME_TEMPLATE: "",
  WELCOME_LANGUAGE: "en_US",
  ADMIN_LANGUAGE: "en_US",
  TECHMINE_API_KEY: "test",
  TECHMINE_API_URL: "https://www.techmine.online/api/v1/messages",
  ADMIN_WHATSAPP_NUMBER: "9999999999",
});
const input = {
  name: "  Test  User ",
  phone: "+919876543210",
  address: "Test\nStreet Mumbai",
};
let status = 201;
const calls: any[] = [];
global.fetch = async (url, init) => {
  assert.equal(String(url), process.env.TECHMINE_API_URL);
  assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test");
  calls.push(JSON.parse(String(init?.body)));
  return Response.json(
    {
      data: {
        message_id: 1,
        conversation_id: "c",
        whatsapp_message_id: "w",
        status: "sent",
      },
    },
    {
      status: calls.at(-1).type === "text" ? 201 : status,
      headers: { "Retry-After": "17" },
    },
  );
};
const submit = (override: object = {}) =>
  POST(
    new Request("https://example.org/api/send-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, ...override }),
    }),
  );
test("invalid leads never send", async () => {
  for (const override of [
    { phone: "1234567890" },
    { name: " A " },
    { address: "short" },
    { code: "abc" },
  ])
    assert.equal((await submit(override)).status, 400);
  assert.equal(calls.length, 0);
});
test("OTP payload, cooldown, tampering, retry and replay protection", async () => {
  const res = await submit();
  assert.equal(res.status, 201);
  const { otp_code: code, ...payload } = calls[0];
  assert.match(code, /^\d{6}$/);
  assert.deepEqual(payload, {
    to: input.phone,
    name: "Test User",
    channel: "cloud",
    type: "template",
    template: {
      name: "otp_verify",
      language: "en_US",
      params: [code],
      button_params: { 0: code },
    },
  });
  assert.deepEqual(await res.json(), { sent: true });
  assert.equal((await submit()).status, 429);
  assert.equal((await submit({ code, name: "Another" })).status, 400);
  status = 502;
  assert.equal((await submit({ code })).status, 502);
  status = 201;
  const responses = await Promise.all([submit({ code }), submit({ code })]);
  assert.equal(responses.filter((r) => r.ok).length, 1);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[1], {
    to: input.phone,
    name: "Test User",
    type: "text",
    text: "Welcome!",
  });
  assert.equal((await responses.find((r) => r.ok)!.json()).welcomeSent, true);
  assert.equal(calls[2].to, "+919999999999");
  assert.deepEqual(calls[2].template.params.slice(0, 3), [
    "Test User",
    input.phone,
    "Test Street Mumbai",
  ]);
  assert.equal((await submit({ code })).status, 400);
});
test("welcome failure preserves the submission and blocks duplicate sends", async (t) => {
  const phone = "9876543212";
  await submit({ phone });
  const code = calls.at(-1).otp_code;
  const start = calls.length;
  const original = global.fetch;
  t.mock.method(global, "fetch", async (url: URL, init: RequestInit) => {
    if (JSON.parse(String(init.body)).type === "text")
      return new Response(null, { status: 502 });
    return original(url, init);
  });
  assert.deepEqual(await (await submit({ phone, code })).json(), {
    success: true,
    welcomeSent: false,
  });
  assert.equal((await submit({ phone, code })).status, 400);
  assert.equal(calls.length, start + 1);
});
test("five wrong attempts invalidate the code", async () => {
  await submit();
  const code = calls.at(-1).otp_code;
  for (let i = 0; i < 5; i++)
    assert.equal((await submit({ code: "000000" })).status, 400);
  assert.equal((await submit({ code })).status, 400);
});
test("ten minute expiry", async (t) => {
  await submit();
  const code = calls.at(-1).otp_code;
  const future = Date.now() + 600001;
  t.mock.method(Date, "now", () => future);
  assert.equal((await submit({ code })).status, 400);
});
for (const [upstream, expected] of [
  [400, 502],
  [401, 503],
  [429, 429],
  [502, 502],
  [200, 502],
])
  test("provider status " + upstream, async () => {
    status = upstream;
    const result = await submit({ phone: "9876543" + status });
    assert.equal(result.status, expected);
    if (status === 429) assert.equal(result.headers.get("Retry-After"), "17");
  });
test("direct form sends to submitted number and checks delivery", async (t) => {
  process.env.NEXT_PUBLIC_REQUIRE_OTP = "false";
  process.env.ADMIN_WHATSAPP_NUMBER = "";
  delete process.env.WELCOME_TEMPLATE;
  let state = "delivered";
  const messages: any[] = [];
  t.mock.method(global, "fetch", async (url: URL, init: RequestInit) => {
    if (init.body) {
      messages.push(JSON.parse(String(init.body)));
      return Response.json({ data: { message_id: "123", status: "sent" } });
    }
    return Response.json({ data: { status: state } });
  });
  assert.equal((await (await submit()).json()).delivery, "delivered");
  assert.deepEqual(messages, [
    {
      name: "Test User",
      to: input.phone,
      type: "template",
      template: { name: "lead_test", language: "en_US", params: ["Test User"] },
    },
  ]);
  assert.equal((await submit()).status, 429);
  state = "failed";
  assert.equal((await submit({ phone: "9876543213" })).status, 502);
});
test("lead_test maps each submitted name to both the contact and {{1}}", async (t) => {
  process.env.NEXT_PUBLIC_REQUIRE_OTP = "false";
  process.env.ADMIN_WHATSAPP_NUMBER = "";
  const messages: unknown[] = [];
  t.mock.method(global, "fetch", async (_url: URL, init: RequestInit) => {
    messages.push(JSON.parse(String(init.body)));
    return Response.json(
      { data: { message_id: "abc", status: "delivered" } },
      { status: 201 },
    );
  });
  for (const [setting, phone, value, name] of [
    ["hello_world", "9876543216", "  Asha   Singh ", "Asha Singh"],
    ["lead_test", "9876543217", "राहुल शर्मा", "राहुल शर्मा"],
  ]) {
    process.env.WELCOME_TEMPLATE = setting;
    assert.equal((await submit({ phone, name: value })).status, 200);
    assert.deepEqual(messages.shift(), {
      to: "+91" + phone,
      name,
      type: "template",
      template: { name: "lead_test", language: "en_US", params: [name] },
    });
  }
  assert.equal(messages.length, 0);
});
test("direct form distinguishes forbidden, outage and flat sent receipt", async (t) => {
  process.env.NEXT_PUBLIC_REQUIRE_OTP = "false";
  process.env.ADMIN_WHATSAPP_NUMBER = "";
  let status = 403;
  t.mock.method(global, "fetch", async () =>
    Response.json(
      status === 201
        ? { message_id: "abc", status: "delivered" }
        : { error: "secret details" },
      { status },
    ),
  );
  for (const s of [403, 502]) {
    status = s;
    const result = await submit({ phone: "9876543215" });
    const body = await result.json();
    assert.equal(result.ok, false);
    assert.ok(body.error.includes(String(s)));
    assert.ok(!body.error.includes("secret"));
  }
  status = 201;
  assert.equal(
    (await (await submit({ phone: "9876543215" })).json()).delivery,
    "delivered",
  );
});
