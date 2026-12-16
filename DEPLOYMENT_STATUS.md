# PerkQuest deployment status

Updated: 2026-12-16 (Asia/Manila)

## Source control
- Repository: engrken/PerQuest.
- This review branch restores the source bundle into normal application paths.
- The main branch remains untouched pending review and verification.
- Node is pinned to 24.x.
- The Prisma schema diff script uses the supported --to-schema option.

## Vercel
- Project: perkquest (prj_ZfTZ5SfEUCOjc9bL5qLjzqAS9pJ3).
- Framework: Next.js; Node.js 24.x; functions region sin1.
- Latest known deployment dpl_HMht6L7NmbRnwxxbPWdavTcjTPZe is in ERROR.
- The build failed because the previous bootstrap script used the removed --to-schema-datamodel option.
- Preview deployments are disabled to avoid unnecessary builds and quota use.
- No successful application deployment has been verified.

## PostgreSQL
- Neon project: perquest (square-cell-74698310).
- Region: aws-ap-southeast-1.
- Default branch: main (br-summer-queen-bisf2g9h).
- Current application database inventory contains Neon Auth tables only.
- No PerkQuest application migration has been applied.
- Prisma resolves its direct connection from DIRECT_URL, then DATABASE_URL_UNPOOLED, then DATABASE_URL.

## Application configuration
The Vercel environment inventory does not currently include these application-specific settings:
- APP_SECRET, OTP_SECRET, IP_HASH_SECRET, DEVICE_HASH_SECRET.
- PAYOUT_ENCRYPTION_KEY.
- RESEND_API_KEY, EMAIL_FROM.
- PARTNER_POSTBACK_SECRETS or the applicable partner-specific HMAC secret.

## Release gates
1. Complete GitHub Actions lint, TypeScript, Prisma validation and production build checks.
2. Review the generated initial migration SQL; do not apply it from a build.
3. Confirm target database and backup/recovery plan, then apply the reviewed migration as a separate controlled operation.
4. Configure and verify application secrets, email sending identity and partner postback secrets.
5. Test OTP, signed postbacks, idempotency, funded reward caps, withdrawal reserve/reject/paid flows and admin authorization.
6. Deploy only after all gates pass; Vercel builds must never apply database migrations.

## Financial safeguards
- Cash rewards must be covered by verified partner revenue or a recorded funded pool.
- Welcome bonuses and chance-based draws remain disabled by default.
- Activity feed entries must represent actual completed rewards or withdrawals marked paid.
- Do not display fabricated users, payouts, earnings or cash-out progress.
