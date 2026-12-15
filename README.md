# WhatsApp lead form

Use Node 24 and run `npm ci`, then `npm run dev`. Open http://localhost:3000. Run `npm test`, then `npm run build` and `npm start` for a single persistent Node process.

## Vercel deployment

Import the GitHub repository in Vercel with the Next.js preset and the repository root. Set TECHMINE_API_KEY as a sensitive production environment variable, then deploy. The Techmine URL, lead_test and en_US are defaults. Keep NEXT_PUBLIC_REQUIRE_OTP unset. Set ADMIN_WHATSAPP_NUMBER only after configuring an approved admin template. Memory-based quotas apply per function instance. Configure shared rate limiting before opening to public traffic.

## Configuration

Use the included blank .env.local in the project root or copy .env.example. Supply a fresh TECHMINE_API_KEY and optionally the actual ADMIN_WHATSAPP_NUMBER (91 followed by ten digits). Restart after edits. On hosting platforms set these values as server secrets. Only NEXT_PUBLIC_APP_NAME is public.

The form sends the lead_test template (en_US, automatic routing, one name parameter) to the entered phone on submit without OTP. Admin notifications are optional and run only when configured. The success card distinguishes sent from confirmed delivery. The documented status lookup returned 404 during testing. Check Techmine CRM for final delivery. Set NEXT_PUBLIC_REQUIRE_OTP=true before building only to opt into the legacy verification flow with admin alerts.

For Techmine admin alerts, the default assumes the same cloud template envelope and sent response as the OTP endpoint. Confirm this with Techmine. Create and approve a separate template named lead_alert or set ADMIN_TEMPLATE and ADMIN_LANGUAGE to the approved values. Use four body variables in this order.

    New lead alert
    Name {{1}}
    Phone {{2}}
    Address {{3}}
    Time {{4}}

Do not use the authentication template for lead alerts. To change the admin provider only, replace the corresponding lines in .env.local with one example below. Keep Techmine enabled for OTPs.

### [UltraMsg](https://docs.ultramsg.com/api/post/messages/chat)

    ADMIN_PROVIDER=ultramsg
    THIRD_PARTY_API_URL=https://api.ultramsg.com/instance12345/messages/chat
    THIRD_PARTY_API_KEY=your_instance_token

Replace instance12345 with your connected instance. Uses form-encoded token, to and body.

### [Interakt](https://www.interakt.shop/resource-center/how-to-send-whatsapp-templates-using-apis-webhooks/)

    ADMIN_PROVIDER=interakt
    THIRD_PARTY_API_URL=https://api.interakt.ai/v1/public/message/
    THIRD_PARTY_API_KEY=your_interakt_key
    ADMIN_TEMPLATE=lead_alert
    ADMIN_LANGUAGE=en

Use the raw key without Basic and match the approved four-variable template. ADMIN_PROVIDER=generic supports an HTTPS Bearer endpoint accepting phoneNumber, type Text and message and returning JSON success.

## Customer welcome

A failed welcome request shows an error. Successful sends have a one-minute cooldown per number.

Submitting a form or receiving an OTP does not open the WhatsApp customer service window. Set WELCOME_TEMPLATE=lead_test and WELCOME_LANGUAGE=en_US. The validated Full name goes into both the CRM contact name and template.params[0], which fills {{1}} in the greeting. The previous hello_world setting also selects lead_test after this update. Other custom templates still receive zero parameters. Leave WELCOME_TEMPLATE empty for free-form text within 24 hours of an incoming WhatsApp message. See [WhatsApp policy](https://business.whatsapp.com/policy).

## Operations

Use one long-lived Node worker. Memory limits and OTPs reset on restart. For multiple workers or serverless hosting first move challenges, atomic verification locks and counters to a shared TTL store. Set TRUST_REAL_IP=true only behind a trusted proxy that overwrites X-Real-IP and blocks direct traffic. Otherwise the request quota is shared. Add edge abuse controls before public traffic.

Logs contain a masked receipt by default. LOG_LEAD_PII=true enables full validated lead logging only if appropriate for your retention policy. No database is included. For durable records add a database or outbox before the admin call. An ambiguous timeout followed by a retry can duplicate a notification.

Test with a consenting customer. Check the greeting and delivery state in Techmine CRM.

## Files

    app/layout.tsx
    app/page.tsx
    app/globals.css
    app/api/send-lead/route.ts
    components/LeadForm.tsx
    lib/schema.ts
    lib/whatsappService.ts
    tests/api.test.ts
    .env.example
    .env.local
    .gitignore
    next.config.mjs
    next-env.d.ts
    package.json
    package-lock.json
    postcss.config.js
    tailwind.config.js
    tsconfig.json
    README.md



