# GoHighLevel (GHL): customer email, CRM and site forms

Last verified live: 2026-12-28, with read-only API calls using the production token.

## Where it lives

3DPrintYou runs inside the existing **Texas AI Consulting** GHL sub-account:

| | |
|---|---|
| Location | Texas AI Consulting, `d2K8peAv7MftCHYvXMjv` (Schertz, TX) |
| Agency company | `7MB8CtUSMyLJbn1NXoVd` (Starter plan) |
| UI | `https://app.gohighlevel.com/v2/location/d2K8peAv7MftCHYvXMjv/` |
| Decision | PRD **D1** (Elliott, 2026-11-22). Use the TxAI sub-account and create no new one, so the Starter plan's third slot stays free for a paying GHL client. |

The sub-account that no longer exists is the **old dedicated 3DPrintYou location `rBEgeDDx3w48sUxW8oIj`**. It was deleted in the 2026-11-19 to 11-21 cleanup, and its token is rejected. Nothing in the app uses it. "There is no 3DPrintYou sub-account" is true and expected. It does not mean GHL is gone.

Inside the TxAI sub-account, 3DPrintYou assets stay apart from TxAI's by:
- the name prefix `3DPY – ` on pipelines, forms, workflows, templates, smart lists and custom fields
- the brand tag `3dprintyou`, plus tags starting `3dpy-`
- the `3DPrintYou` folder for custom fields and workflows
- the `3DPY – Customers` pipeline

GHL keeps no version history of its configuration. The full build record is in the old site repo:
- `E:\PROJECTS\3DPrintyou\GHL-build-spec.md`: every asset ID, the build log, the test plan and rollback.
- `E:\PROJECTS\3DPrintyou\PRD-customer-engagement.md`: requirements R1 to R18, decisions D1 to D27, and open questions.

Change GHL in that spec first, then in GHL. This file is the in-repo summary.

## How email works

The app sends no email itself. For each event, a Function upserts the customer as a GHL contact, matched on email, and adds a tag. A published GHL workflow on that tag sends the email and then removes the tag, so the next order can trigger it again.

- **Sender:** `3DPrintYou <support@3dprintyou.com>`, through GHL's dedicated sending domain `mail.3dprintyou.com`. The domain is delivered by Mailgun, with DKIM selector `pic`, and SPF, DKIM and DMARC all pass. TxAI's own workflows send from `mail.texasaiconsulting.com` (PRD D22).
- **Replies:** customer replies land in GHL Conversations.
- **Staff alerts:** go to `elliott@texasaiconsulting.com`.
- **support@3dprintyou.com:** a Google Workspace alias on `elliott@texasaiconsulting.com`, with send-as enabled.

| Event in the app | Tag | Workflow (published) | Customer email (template) | Also |
|---|---|---|---|---|
| Job reaches `preview_ready` | `3dpy-proof-ready` | WF3 `3DPY – Order: proof ready` `14efb6a8-b6b7-4324-856d-b78c9ed717c2` | T4 "Your hero's proof is ready" `6b046c3e208c95a6cb07dd54`, links to `/jobs/{id}` | |
| Job reaches `paid` | `3dpy-paid` | WF4 `3DPY – Order: payment received` `631363ad-a060-43de-9ab0-98e253a81e1b` | T5 "We received your order" `6b046c4e208c95a6cb07e0b9` | Staff alert "New 3DPrintYou order #…". The app moves the opportunity to **Ordered** and clears Email DND only (D23) |
| Job reaches `in_production` | `3dpy-in-production` | WF5 `3DPY – Order: in production` `50b210c5-e249-4cda-9593-2e37f955036e` | T6 "Your figurine is in production" `6b046c51ac1c196edf542b44` | |
| Job reaches `shipped` | `3dpy-shipped` | WF6 `3DPY – Order: shipped` `b00e79a8-a510-4d46-94b4-c5eda786860f` | T7 "Your figurine has shipped" `6b046c52cc2b124093ac1ceb`, with `{{contact.3dpy__tracking}}` | |
| Job reaches `completed` | `3dpy-delivered` | WF7 `3DPY – Order: delivered` `e9f12b14-a0ac-46b3-8397-b624e015f36b` | T8 "Your figurine has arrived" `6b046c54208c95a6cb07e18a` | Puts Email DND back if the contact has `unsubscribed` |
| Customer sends "Contact support about this order" on `/orders/{id}` | `3dpy-support-request` | WF8 `3DPY – Order support request` `e293172d-2463-4736-afa9-3947f89cc708` | none | The message becomes a contact note, and WF8 alerts staff with "3DPrintYou support request: order #…" |

Each order email shows `#{{contact.3dpy__last_order_id}}`, and its button opens `{{contact.3dpy__order_link}}`. That link is the proof page for T4 and `/orders/{id}` afterwards. The footer links to `https://3dprintyou.com/unsubscribe`.

## Site forms

The forms are embedded from `link.texasaiconsulting.com`. They render only when `NEXT_PUBLIC_FIREBASE_PROJECT_ID` is `app-3dprintyou`; dev shows a placeholder instead.

| Page | GHL form | Workflow | What it does |
|---|---|---|---|
| `/contact` | `3DPY – Contact` `JtOvAiX4th5XmUBlSKPg` | WF2 `3DPY – Contact form inquiry` `fe034b99-7ff2-4fa4-80e3-e3b6e20805da` | Adds tags `3dprintyou` and `3dpy-src-contact-form`, plus `3dpy-email-optin` when the box is ticked. Puts an opportunity at *New inquiry*, alerts staff, and sends T2 "We got your message" |
| `/unsubscribe` | `Unsubscribe` `EYoKQV0jzJZGZHkFNqaN` | TxAI's shared `Unsubscribe DND Activation` `aca250fc-848f-4006-9067-547c9bbec7b2` | Always adds `unsubscribed`. It sets DND on all channels **unless** the contact has a `3DPY – Customers` opportunity at *Ordered*, so updates about an active order still arrive (D23) |
| *(none)* | `3DPY – Launch List` `evlJIJY8qUYK7yQiEOw0` | WF1 `3DPY – Launch list sign-up` `fe25bd21-d6db-4388-a7f3-8ed46cb2e9de` | Still published, but nothing in this app embeds it. The popup lived on the old coming-soon site, which the 2026-12-23 cutover replaced |

The app keeps no unsubscribe record of its own. The unsubscribe state lives on the GHL contact as the `unsubscribed` tag plus DND. `customerContacts/{uid}` holds only the account email, the GHL contact ID and the marketing opt-in consent.

## Assets (live-verified 2026-12-28)

- **Pipeline** `3DPY – Customers` `IfEr7QGaZx10t7xxYuMM`. Stages:
  - New inquiry `4ccce258-9990-4c3d-81dd-d89aad5b311b`
  - Waiting for launch `7176dec5-be05-4360-81a6-72e7b5c783d4`
  - In conversation `d026d749-815e-46c2-86b1-003c3edbe9ca`
  - Ordered `08467dce-570b-4f5a-aec4-554e421eab76`
  - Closed – not a fit `bd31dfb0-355b-4638-94d9-75408a2e59a0`

  It had 0 opportunities on 2026-12-28.
- **Tags:**
  - brand: `3dprintyou`
  - source: `3dpy-src-app`, `3dpy-src-contact-form`, `3dpy-src-launch-list`, `3dpy-src-chat` (reserved for chat)
  - consent: `3dpy-email-optin`
  - triggers: `3dpy-proof-ready`, `3dpy-paid`, `3dpy-in-production`, `3dpy-shipped`, `3dpy-delivered`, `3dpy-support-request`
  - shared with TxAI: `unsubscribed`, `newsletter-unsubscribed`
- **Contact custom fields** (folder `3DPrintYou`). The merge keys use double underscores:

  | Key | ID |
  |---|---|
  | `contact.3dpy__firebase_uid` | `K7BswNYsRoXEwXxwudNc` |
  | `contact.3dpy__last_order_id` | `WIgOqW7eoFnIR8eoTtxN` |
  | `contact.3dpy__last_order_status` | `ERt4gvCHWWZuRpg7nQj0` |
  | `contact.3dpy__admin_link` | `e3Th6GobuRwe8BfCn2wC` |
  | `contact.3dpy__order_link` | `InpWiV2862onCqwjGmGx` |
  | `contact.3dpy__tracking` | `CO6mvfeJvpEbUTugHqXS` |
  | `contact.3dpy__topic` | `iHZ5W8HEjMXLBrRRjPT5` |
  | `contact.3dpy__message` | `qgzhjw8FSFJYyAIBVklr` |
  | `contact.3dpy__email_optin` | `xfD8KwSmm3Z3dUV6yABe` |
- **Templates:** T1 Launch list welcome `6b03961c1483057280b2a51f`, T2 Message received `6b03961dd256b704f7a05b1d`, T3 Launch announcement (draft) `6b03961e08d3f7b89ea5de68`, and T4 to T8 as in the email table.
- **Smart lists** (from the spec; the public API can't read them): `3DPY – All contacts` `lPxu4ymnWrMGZKCODmNX`, `3DPY – Email opt-in` `QU7hVsIcOE7l8qyqsvpz`. Marketing sends go only to the opt-in list.
- **Location setting:** `allowDuplicateContact = false` (D20). Leave it off: turning it on breaks unsubscribe, because the unsubscribe form then creates a duplicate contact.

## App side

- `apps/functions/src/ghlSync.ts` is pure: the IDs above, the tags, building the sync plan, the HTTP client and Email DND clearing.
- `apps/functions/src/ghlSyncFunctions.ts`:
  - `onJobStageQueueGhlSync` (trigger on `jobs/{jobId}` writes)
  - `processGhlSyncTask` (trigger on `ghlSyncTasks` creates; retries for up to 24 hours)
  - `syncCustomerContact` (callable, on account creation, carries the marketing opt-in)
  - `requestOrderSupport` (callable; also writes `jobs/{id}/supportNotes`)
  - `ghlContactLinkForUid` (feeds the admin "GHL contact" link)
- **Task queue:** app events never call GHL inline; they write a `ghlSyncTasks` document, and a GHL outage never blocks signup or checkout.
  - Document IDs: `order_{jobId}_{milestone}`, `support_{jobId}_{noteId}` and `account_{uid}_{optin|basic}`.
  - The document ID makes each milestone happen once per order, and `triggerSent` stops a retry from sending it twice.
- **Web:** `AuthPanel` calls `syncCustomerContact`, `OrderSupportPanel` calls `requestOrderSupport`, and `AdminSupportJobs` shows the "GHL contact" button.

## Environments

- **Production (`app-3dprintyou`):** the Functions secret `GHL_API_TOKEN` is the TxAI sub-account's Private Integration token (version 1, 2026-11-23), and it is live. The first production sync was on 2026-12-28: one proof-ready task for Elliott's own TxAI address, and GHL sent T4. By then no outside customer had synced.
- **Dev (`app-3dprintyou-dev`):** there is no `GHL_API_TOKEN` secret, and `processGhlSyncTask` also forces GHL off in that project and in the emulator, so tasks finish as `skipped` and no dev data reaches GHL. `scripts/firebase/dev-functions.mjs` refuses to start when `GHL_API_TOKEN` is set locally. The 2026-11-23 end-to-end tests ran on the old shared project `gen-lang-client-0675309660`, before the move to dedicated projects.

## Things to know

- The contact record is shared with Texas AI Consulting. Unsubscribing on 3dprintyou.com also stops TxAI email to that person.
- TxAI automation was audited so it doesn't pick up 3DPrintYou contacts (spec §2, A1 to A8). The Texas AI Weekly invite skips `3dprintyou`.
- GHL's own footer unsubscribe link sets Email DND directly, without running `Unsubscribe DND Activation`.
- A GHL billing or account problem stops every 3DPrintYou email and the two site forms at once.

## Stopping or changing it

- **Stop order emails and support alerts:** set WF3 to WF8 to Draft. The app keeps tagging, but nothing sends.
- **Stop the app calling GHL:** release Functions in which `processGhlSyncTask` no longer binds or uses `GHL_API_TOKEN`, then delete the secret. Deleting the secret first would break the function's deploy and startup. Production deploys need Elliot's go-ahead.
- **Remove the site forms:** replace the embeds on `/contact` and `/unsubscribe`. Unsubscribe then needs a home in the app.
