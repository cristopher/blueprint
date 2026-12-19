# Destraba end-to-end QA · 19 December 2026

**103 of 103 integration checks passed.** All 95 original checks ran again, including the nine that previously failed. Eight new checks cover registration validation, seed budgets, trimmed duplicates, dates, overnight shifts and assignment edits. The Playwright walkthrough, 24 backend tests, four frontend tests, builds and type checks passed.

[Original results](evidence/api-before.csv) · [Final results](evidence/api-checks.csv) · [Browser checks](browser.mjs)

| Test area | Passed | Failed |
| --- | ---: | ---: |
| Health, login, dashboard visibility and token rotation | 22 | 0 |
| Registration, inventory and purchase orders | 10 | 0 |
| Projects, buildings and working hours | 24 | 0 |
| Team, assignments and account activation | 20 | 0 |
| WhatsApp transport, inbox and access controls | 17 | 0 |
| AI context, classification and permissions | 10 | 0 |

## Retest findings

- **Account switching.** A Litoral administrator opened a project draft in tab A. Tab B logged out and signed in as Andes. Tab A returned to login on logout, then loaded the Andes heading and workspace together. PostgreSQL contained zero projects with the draft code `TABS-QA`. A separate test checks a late inbox response and blocks a stale write before it reaches the network. Two tabs sharing an expired session now coordinate renewal where Web Locks are supported. [Before](evidence/01-tab-identity.png) · [After](evidence/05-tab-fixed.png)
- **Demo accounts.** The original shared password, shortcuts and automatic seeding remain enabled for testing by request. Verified all five local accounts and their project counts, budget accounts and WhatsApp permissions. The Andes test administrator can still access the linked phone. Keep this configuration private. Docker publishes web, API, PostgreSQL and Redis on loopback. The configured WhatsApp owner identifier is reserved during public sign-up.
- **Registration.** Typing a name updates its identifier, including accented names. Manual overrides persist. A single character produces a Spanish validation error. Both automatic and custom identifiers worked through sign-up. [Before](evidence/04-registration.png) · [After](evidence/07-registration-fixed.png)
- **Mobile.** Projects, team, WhatsApp and AI fit widths of 320, 390, 768, 1024 and 1280 CSS pixels. Checked both document and main panel widths. [Before](evidence/03-mobile.png) · [After](evidence/06-mobile-fixed.png)
- **Projects and team.** Duplicate project and building codes return 409 and keep drafts. Blank projects and duplicate assignments return 400. Failed role edits preserve existing permissions. Verified member creation, promotion, re-login, restricted access, deactivation and logout.
- **Schedules and budgets.** Invalid time, weekday, zone, holiday and zero-duration requests return 400. Overnight shifts pass. A new 11-floor building and 07:20–16:40 schedule persisted after reload. The initial project and every seeded project have seven budget accounts. Existing balances are preserved.
- **WhatsApp.** The live worker stayed connected. Live verification used status only. No live messages were sent. The isolated provider exercised direct and group inbound, deduplication, ignored self and status events, queue success, failure, duplicate-click prevention, draft handling and authorization. Separately stopping the simulated worker produced 503, disabled sending and preserved access to projects and the inbox. Restart and independent status and inbox recovery passed.
- **AI.** The local provider verified project and tenant scope, structured classification and the safety banner. Real model quality, live inbound and delivery to a real phone remain untested.

## Run the integration suite

From the repository root, run the following with Docker Compose. The internal network has no published ports. The database and Redis are disposable. The worker loads a fake client and never mounts a live profile.

```sh
docker compose -f qa/compose.yaml up --build --abort-on-container-exit --exit-code-from checks
docker compose -f qa/compose.yaml down
```

The checks service exits with code 1 on assertion failures. The [test cases](checks.mjs), [WhatsApp fixture](provider.cjs) and [model fixture](model.cjs) use synthetic data.

## Run the browser walkthrough

Use a fresh browser QA stack for each run. Only its web service is published on loopback. The browser checks require Playwright with Chromium available to Node. They verify the isolated origin and provider marker before exercising simulated sends.

```sh
docker compose -p destraba-browserqa -f qa/compose.yaml -f qa/browser.yaml up -d --build --wait web model worker
node --input-type=module <<'JS'
import { chromium } from 'playwright';
import browserQA from './qa/browser.mjs';
import planningQA from './qa/d04.mjs';
const browser = await chromium.launch();
try {
  console.log(await planningQA(await browser.newPage()));
  const context = await browser.newContext();
  console.log(await browserQA(await context.newPage()));
} finally {
  await browser.close();
}
JS
docker compose -p destraba-browserqa -f qa/compose.yaml -f qa/browser.yaml down
```

The live login and status checks and the separate worker stop and restart are excluded from these commands.

The historical [D04 walkthrough](d04.mjs) used the original local routes and checks the portfolio, task details, slack, transport costs, keyboard access to reports, simulated decisions and project permissions. It checks widths from 320 to 1366 pixels. See the [desktop simulator](evidence/d04-simulator.png) and [mobile project view](evidence/d04-project-mobile.png). The isolated QA site uses simulated providers and synthetic project data.

## D03

Run from the repository root. Use the isolated QA stack with its temporary PostgreSQL filesystem. The API seeds on startup. Wait for health before running the seed a second time. The upgrade script uses a separate database to check migration from the previous schema, repeated deployment and the production demo guard.

```sh
sh qa/d03-upgrade.sh
FROM_MAIN=1 sh qa/d03-upgrade.sh
docker compose -p destraba-d03-qa -f qa/compose.yaml up --build -d --wait web
docker compose -p destraba-d03-qa -f qa/compose.yaml exec -T api npm run db:seed
docker compose -p destraba-d03-qa -f qa/compose.yaml exec -T api node < qa/d03-scope.cjs
docker compose -p destraba-d03-qa -f qa/compose.yaml exec -T api node --input-type=module < qa/d03.mjs
docker compose -p destraba-d03-qa -f qa/compose.yaml down
```

[Scope checks](d03-scope.cjs) exercise the Prisma extension and database constraints. [HTTP checks](d03.mjs) verify the three seeded projects, tenant separation, concurrent publication, exact amounts, version history, weekly approvals, delay calculations across revisions and role changes with the original token. Use a fresh stack for these checks, since the other walkthroughs create additional projects.

For the [browser check](d03-browser.mjs), use the isolated browser stack described above. Import `projectQA` from `./qa/d03-browser.mjs` and run `await projectQA(await browser.newPage(), 'http://127.0.0.1:55174')` in a fresh browser. The older walkthroughs use the pre-merge navigation and local D04 aliases. It creates a separate synthetic company, checks the editor and published view at five viewport widths, reloads the schedule, checks that a live refresh cannot overwrite a concurrent publication and verifies role edits and revocation. [Published schedule](evidence/d03-publication.png)
