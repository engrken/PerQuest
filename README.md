# PerkQuest

Mobile-first, Vercel-hosted rewards and affiliate app. Built with Next.js App Router, TypeScript, Tailwind CSS v4, Framer Motion, Prisma ORM 7 and PostgreSQL.

## Product and financial principles

- The balance is derived from credited ledger transactions. The cashout bar never starts at an artificial percentage.
- A welcome reward can be configured as a percentage of the withdrawal threshold (default setting: 70%), but it is disabled by default and only posts when the global rewards pool is funded. A first-time profile completion reward is separately configurable and is also paid only from that funded pool. Optional promotional top-ups on partner tasks follow an admin-configurable diminishing curve (early, middle and final progress bands); the full partner-funded task reward is never reduced.
- Check-in and promotional draw rewards are funded from the global pool. Check-ins can still update a streak when the pool is empty, but no monetary amount is presented as earned.
- Tasks are payable only after a valid signed partner postback. Task reward + referral bounty + referral revenue share must not exceed that event's confirmed net revenue.
- A referral bounty is granted only once, after the invited account's first qualifying verified partner conversion. The ongoing direct referral share is calculated from confirmed net revenue.
- Withdrawal requests reserve funds immediately. Rejection creates a compensating ledger entry; a payout is marked paid only by an administrator.
- Ledger entries are append-only. Status changes are appended as sequenced events; users' cached balances are updated inside the same transaction.
- The prize chest is disabled by default. Before enabling a chance-based promotion, obtain jurisdiction-specific legal advice and all applicable permits. The admin requires a recorded approval reference as a second guard; that field is an administrative attestation and does not replace an approval.

## Stack

- Next.js 16 App Router / React 19 / TypeScript
- Tailwind CSS v4 and Framer Motion
- Prisma ORM 7 with the PostgreSQL driver adapter (`@prisma/adapter-pg`)
- PostgreSQL (recommended: a dedicated Neon database attached to this Vercel project)
- Vercel Functions in Singapore (`sin1`)

## Local setup

Requirements: Node.js 24.x, npm 10+, PostgreSQL 14+.

```bash
npm install
cp .env.example .env.local
# Populate the secrets and PostgreSQL URLs before running database commands.
npm run db:generate
npm run db:migrate:dev # creates and applies the initial local migration
npm run dev
```

`DIRECT_URL` should be a direct Postgres connection suitable for Prisma migrations. `DATABASE_URL` should be a pooled application connection string. Both must point to the same dedicated PerkQuest database. Commit the generated `prisma/migrations/*` directory; Vercel production uses `npm run db:migrate` to apply committed migrations.

Generate independent high-entropy secrets. `PAYOUT_ENCRYPTION_KEY` must decode from base64 to exactly 32 random bytes. Do not commit `.env.local` or paste secrets into source control.

## First administrator

1. Sign up using an email address that you control and verify it through the email OTP flow.
2. Run the promotion script once from a trusted terminal with database access:

```bash
npm run admin:promote -- admin@example.com
```

3. Sign out and sign in again. The `/admin` route checks the database role on every request.

Never expose this command as a public API. The script requires a direct database connection.

## Partner postback contract

The route is `POST /api/postbacks/{partnerKey}`. It expects JSON:

```json
{
  "externalEventId": "unique-partner-event-id",
  "completionId": "completion-reference-from-task-link",
  "grossRevenueCents": 1000,
  "netRevenueCents": 700,
  "currency": "PHP"
}
```

Headers:

- `x-pq-timestamp`: Unix epoch seconds or milliseconds
- `x-pq-signature`: lower-case hex HMAC-SHA256 of `timestamp + "." + rawRequestBody`, using the exact partner-specific secret in `PARTNER_POSTBACK_SECRETS`; the optional `PARTNER_POSTBACK_SECRET` fallback is used only when the partner-secret map is empty

Callbacks older than five minutes are rejected. `externalEventId` is globally unique and replay-safe. The task-start response appends `pq_completion_id` to the configured HTTPS destination URL. The partner must echo that reference as `completionId`; the server resolves the user and task from its own database, checks the callback partner key against the task, and accepts only a verified account with a pending completion. Currency is currently PHP only. Configure a distinct 32-byte-or-longer secret for each real partner before production rollout. When the partner-secret map contains entries, callbacks for unknown partner keys are rejected rather than falling back to a shared secret. The optional single-secret fallback should be used only for local single-partner testing.

## API surface

| Area | Routes |
|---|---|
| Email OTP | `POST /api/auth/request-otp`, `POST /api/auth/verify-otp`, `POST /api/auth/logout` |
| Profile | `PUT /api/profile` (one-time funded profile milestone) |
| Player dashboard | `GET /api/dashboard`, `GET /api/activity` |
| Streak and chest | `POST /api/checkin`, `POST /api/chest` |
| Tasks | `GET /api/tasks`, `POST /api/tasks/:id/start` |
| Referrals | `GET /api/referrals` |
| Wallet | `GET/POST /api/withdrawals` |
| Partner callback | `POST /api/postbacks/:partnerKey` |
| Admin | `/api/admin/config`, `/api/admin/metrics`, `/api/admin/pool`, `/api/admin/fraud`, `/api/admin/tasks`, `/api/admin/withdrawals`, `/api/admin/leaderboard/award` |

All browser mutation endpoints enforce same-origin requests. Rate limits and cooldown buckets live in PostgreSQL. OTP verification uses attempt limits and single-use challenges. Payout recipient details are encrypted with AES-256-GCM before they are stored.

## Vercel project

A dedicated Vercel project named `perkquest` has been created with Next.js, Node.js 24 and the Singapore Serverless Functions region (`sin1`). The source bundle is not yet connected to a Git repository or deployed, and no production database or environment secrets are attached. After connecting the dedicated Postgres database and adding the variables from `.env.example`, link this folder using `vercel link --project perkquest` and deploy from the project root with `vercel deploy --prod`. Run `npm run db:migrate` against the production database before accepting users.

## Initial launch checklist

- [ ] Provision a **dedicated** PerkQuest PostgreSQL database and attach its production and development connection strings to the Vercel project.
- [ ] Set all required secrets in Vercel; verify environment names/targets and keep secret values encrypted.
- [ ] Apply the first Prisma migration and run `npm run db:validate`.
- [ ] Verify Resend sending domain, OTP delivery and email rate limits.
- [ ] Promote the first administrator, then remove terminal access from any untrusted operator.
- [ ] Record real sponsor/settlement funding before enabling any welcome/check-in/leaderboard rewards.
- [ ] Create partner tasks as drafts. Complete a test conversion and validate the exact partner signature, idempotency and revenue accounting before activation.
- [ ] Complete DTI/legal review for any chance-based sales promotion before enabling the chest. See the [DTI Sales Promotion Division](https://fairtrade.dti.gov.ph/about/business-regulations/sales-promotion-division/) and the [FTEB permit guidance](https://fairtrade.dti.gov.ph/services/sales-promotion-permits/).
- [ ] Run payout staging tests, including approval, rejection/refund, and paid states, with a test wallet/bank account.
- [ ] Complete a security review, privacy notice, terms, data-retention schedule and payout/KYC policy before public launch.

## What is not configured by this scaffold

Email OTP is implemented; phone/SMS OTP is not connected. No live ad network, offerwall, bank/e-wallet payout provider, email sender, legal sales-promotion permit, partner callback credential, or PostgreSQL project is preconfigured. These need the actual account/provider credentials and production contracts. The task center, signed callback interface and payout review queue are ready for those integrations, but the presence of the UI does not mean an advertiser or payout provider is connected.
