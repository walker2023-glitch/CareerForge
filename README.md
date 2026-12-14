# Career Forge

Students sign in, save experience facts, paste a job, and get resume bullets that cite those facts. Any number in a bullet must appear verbatim in a cited fact. Requirements the facts cannot support are listed as gaps.

The employer journey, calendar, and interview-prep pages are unchanged. Saved applications are still the fixture preview.

## Setup

Requirements: Node.js 20 and npm 10+.

```bash
cp .env.example .env.local
npm ci
npm run dev
```

Open http://localhost:3000 and sign in at `/sign-in`. `.env.example` lists variable names only. Put values in `.env.local` or the host's environment settings, never in Git.

| Name | Where it is used |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server Supabase URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable (anon) key. Never put a service-role key here |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same publishable key. The optional live job-isolation spec reads this name |
| `SUPABASE_URL` | Same host as the Supabase URL, with no trailing slash. Used by that live spec |
| `ANTHROPIC_API_KEY` | Server only. Resume suggestions call Claude with this key |
| `CLAUDE_MODEL` | Server only. Model id from Anthropic's current model docs. Suggestions do not run until this is set |
| `JOB_SEARCH_PROVIDER` | `none` for the pasted-job flow |
| `APP_URL` | Local app origin, usually `http://127.0.0.1:3000` |
| `SUPABASE_SECRET_KEY` | Optional and unused by this flow. Server only. Never prefix it with `NEXT_PUBLIC_` |
| `E2E_STUDENT_A_EMAIL` / `E2E_STUDENT_A_PASSWORD` | Optional fictional accounts for the skipped live spec |
| `E2E_STUDENT_B_EMAIL` / `E2E_STUDENT_B_PASSWORD` | Same, for a second student |
| `CAREERFORGE_E2E_JOBS_FIXTURE` | Set to `1` to render sample jobs instead of the database |
| `CAREERFORGE_E2E_PROFILE_FIXTURE` | Set to `1` to render the sample profile |

CI sets both fixture variables. With them unset, profile, jobs, and match use the signed-in user's database rows.

## Local Supabase

Migrations live in `supabase/migrations`. The repo does not include `supabase/config.toml`. Local Supabase needs Docker.

```bash
npx supabase init
npx supabase start
npx supabase db reset
```

Copy the local API URL and publishable key into `.env.local`. Create a user in the local Studio Auth screen. The new-user trigger creates an empty profile and the student role. Then sign in through the app.

`20261114091500_security_integrity_fixes.sql` ignores duplicate job constraints that the initial migration already creates, so a fresh database can apply both files. If a hosted project already applied the previous text of that file, its migration checksum will differ and needs a reviewed history repair before `db push`. This branch was not applied to a hosted project.

Do not point tests or `db reset` at a project that holds real student data.

## Student flow

1. Sign in.
2. On `/profile`, add facts and save. Save is one database transaction (`save_own_profile`) and rejects a stale `updatedAt`.
3. On `/jobs`, paste a description, preview it, then save it as a private job.
4. Open **Tailor resume bullets**. Check the consent box. The app sends the job text and your saved facts to Anthropic only after that.
5. Review bullets, citations, and gaps. Edit wording and save. Reload keeps the edits. Generated bullets and the fact snapshot stay as first stored.

If `ANTHROPIC_API_KEY` or `CLAUDE_MODEL` is missing, suggest returns HTTP 503 with code `AI_NOT_CONFIGURED` and a message that names the missing variable. It does not call Anthropic and does not invent bullets.

Grounding rules, enforced after the model responds:

- Every bullet cites at least one saved fact id.
- Every numeric token in a bullet, including percentages and `YYYY-MM` dates, must appear verbatim in a cited fact's text or dates.
- If that check fails, the route returns 502 `UNGROUNDED_EVIDENCE` and does not store a new version.
- Gaps from the model are stored and shown.

Rate limit and cost guard: 10 resume suggestions per user per hour **in each server process**. That counter is not shared across instances. Each Claude call uses at most 2048 output tokens and retries once on HTTP 429 or 529.

`resume_versions` has no direct insert grant for signed-in users. `create_own_resume_version` inserts one row for `auth.uid()` after checking the student role, that the job is readable, and that the fact snapshot matches saved facts. A signed-in student can still call that function directly with their own bullet text. The suggest route runs the grounding check before it calls the function.

The service-role key is not read by browser code or by these request handlers. Database calls use the publishable key plus the user's session.

## Checks

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium   # one-time, if Chromium is not installed
npm run smoke
```

`npm test` runs Vitest, including the grounding validator and an integration test of import, suggest, rejection of an ungrounded number, and edit reload. That integration test mocks Claude and stores rows in memory. It does not prove a live database or a live Claude call.

`npm run smoke` runs Playwright against the built app. CI sets the fixture variables, so smoke does not need Supabase or Anthropic.

There is no lint script and no ESLint config in this repo.

`tests/e2e/dallas-private-jobs-db.spec.ts` is skipped unless live Supabase URL, anon key, and two fictional student accounts are set. `supabase/SECURITY_CHECKS.md` is a manual checklist. It was not executed in this change, and a deployed smoke test was not run.

## Contracts and dependencies

Shared Zod schemas are in `src/contracts/`. API JSON is camelCase. Database columns are snake_case. Adapters in `src/lib/data` convert them.

`package.json` depends on Zod 4.6.6. An older note about Zod 3.23.8 and advisory GHSA-mrhx-c7xc-m3w5 does not describe this lockfile.

Next.js 15.5.29 pins an older PostCSS, so the lockfile overrides PostCSS to 8.5.33.
