# PerkQuest

Mobile-first, revenue-backed rewards and affiliate application.

## Stack
- Next.js App Router, TypeScript, Tailwind CSS, Framer Motion
- Prisma 7 + PostgreSQL (Neon)
- Vercel Functions in Singapore

## Repository bootstrap
The initial application snapshot is stored in `PerkQuest-source.zip`. The Vercel build is configured to extract it into the project root before running the package build. This preserves the complete source tree in this first import commit; follow-up maintenance should move the files into normal Git paths.

## Important launch controls
- Reward pools must be funded before cash rewards are enabled.
- Partner task credit requires a signed, idempotent server-side postback.
- Withdrawal requests reserve funds and require administrative review.
- Chance-based promotional draws remain disabled pending legal review.
- Configure email delivery and partner-specific HMAC secrets before real users are onboarded.

See `DEPLOYMENT_STATUS.md` and `README.md` inside the source snapshot for setup and validation details.
