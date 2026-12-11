---
name: hubtel-integrate
description: Use when building any Hubtel integration (payments, payouts, SMS, verification) or moving one from the Hubtel Sandbox to production. Covers where to read the docs and exact schemas, building against the production APIs, using the sandbox only when asked, and the switch to production. Works in any AI coding tool, with or without the Hubtel MCP server.
---

# Integrating Hubtel

Fetch the docs and schemas instead of guessing endpoints or field names. If the `hubtel` MCP server is connected, its `search_docs`, `get_doc` and `get_operation` tools return the same content; otherwise read it over HTTP:

## Where to read
- `https://developers.hubtel.com/llms.txt`: an index of every docs page. Add `.md` to any docs URL for Markdown, e.g. `https://developers.hubtel.com/docs/get-started/keys.md`.
- `https://developers.hubtel.com/openapi/v1/<service>.json`: each API's production host, paths, request and response schemas (for example `online-checkout`, `receive-money`, `transaction-status`, `send-money`, `sms`). The list is at `https://developers.hubtel.com/openapi/v1/index.json`.
- Copy field names exactly from the schema: casing differs between products (`PrimaryCallbackUrl` and `ClientReference` in Receive Money, `callbackUrl` and `clientReference` in Online Checkout).
- The other Hubtel skills go deeper on one topic: `https://developers.hubtel.com/.well-known/skills/index.json`.

## Production by default
Build against Hubtel's production APIs unless the developer asks for the sandbox.
- Use each API's production host from `/docs/get-started/keys#base-urls` (for example `https://payproxyapi.hubtel.com` for Online Checkout, `https://rmp.hubtel.com` for Receive Money, `https://api-txnstatus.hubtel.com` for status checks).
- Read credentials from env vars and keep them on the server: `HUBTEL_API_ID`, `HUBTEL_API_KEY`, `HUBTEL_COLLECTION_ACCOUNT` (and `HUBTEL_DISBURSEMENT_ACCOUNT` for payouts, or `HUBTEL_SMS_CLIENT_ID` and `HUBTEL_SMS_CLIENT_SECRET` for SMS). Add them to a git-ignored env file with empty values.
- Tell the developer where each value comes from (`/docs/get-started/keys`): payment keys in Programmable keys → Payment keys, account numbers under Account IDs. They fill in the env file themselves. Never ask them to paste a key into the chat, and never commit one.
- Point out what production needs before the first live request (`/docs/get-started/go-live`): a Hubtel merchant account, server IP addresses allowlisted by their Retail Systems Engineer (`/docs/networking`), and an approved sender ID for SMS.

## Build in this order
1. **Pick the product.** Website checkout → Online Checkout (`/docs/api-documentation/payment-apis/online-checkout`). Your own UI with a known customer number → Direct Receive Money (`/docs/api-documentation/payment-apis/direct-receive-money`). Payouts → `/docs/api-documentation/payment-apis/direct-send-money`. SMS → `/docs/api-documentation/notification-apis/sms`. Not sure → `/docs/guides/choose-a-payment-method`.
2. **Read that product's guide and schema**, then write the code.
3. **Handle callbacks and reconciliation** (rules below) before calling the integration done.

## Rules that make it correct
- Call Hubtel from the server only. Auth is HTTP Basic `API_ID:API_KEY`.
- `ClientReference` identifies a transaction; duplicate references may be rejected rather than replaying the original response. On a timeout, check the original reference with the product’s status API. Keep an unknown result unresolved; do not resubmit automatically or create a new reference until the outcome is established.
- A redirect back from checkout proves nothing. Only a callback confirmed by the Status Check API (`/docs/api/v1/transaction-status`) marks an order paid.
- Callbacks aren't signed. Accept them only from Hubtel's callback addresses (`/docs/callbacks`), fulfil once per `ClientReference`, never move a paid order backwards, and acknowledge with a 2xx quickly.
- Reconcile anything still pending after 5 minutes with the Status Check API.

## Only when the developer asks for the sandbox
- Keep the code the same and make the base URL configurable: when `HUBTEL_SANDBOX_URL` is set, send every request to `https://developers.hubtel.com/sandbox/v1/<first part of the production host>/<production path>` instead (for example `https://rmp.hubtel.com/merchantaccount/…` → `https://developers.hubtel.com/sandbox/v1/rmp/merchantaccount/…`). `/docs/testing` has the full mapping.
- Sandbox keys are test keys (`sk_test_…`) from `https://developers.hubtel.com/dashboard/keys`, with the sandbox's own account numbers. They only work against the sandbox.
- To make sandbox requests, act as the customer and run the integration checks from the agent, use the sandbox tools of the `hubtel` MCP server (`https://developers.hubtel.com/mcp`). The first one asks the developer to sign in through the portal; tell them how if their tool doesn't prompt, and keep working while they do.
- Test numbers: `233240000001` approved, `233240000003` declined, `233240000005` paid but the callback is lost, `233240000006` callback sent twice. The full list is at `/docs/testing`.
- The hosted sandbox only sends callbacks to public URLs. Expose the local app with a tunnel (`cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`) and use the tunnel URL as the callback URL.
- Sandbox callbacks come from the sandbox, not Hubtel's production callback addresses, so the callback address allowlist must be configurable.

## Moving from the sandbox to production
When the developer asks to go live:
1. Remove `HUBTEL_SANDBOX_URL` (or point the base URLs back at the production hosts) so requests go to production.
2. Have the developer replace the test key and sandbox account numbers with their production API ID, API Key and account numbers in the server's environment, not in the repository.
3. Set the callback address allowlist to Hubtel's production addresses from `/docs/callbacks`, and set callback URLs to the production domain.
4. Check the go-live list in `/docs/get-started/go-live`: integration checks passed (Workbench → Integration checks), server IPs allowlisted, unsolicited prompts prevented for Direct Receive Money, sender ID approved for SMS.
5. Search the code for leftover sandbox values: `sk_test_`, the sandbox URL, test numbers such as `23324000000`, and sandbox account numbers.
