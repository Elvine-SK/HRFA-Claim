# Install on the testing app server

Testing hosts:

- **Database server `10.0.7.110`** (test DB server): the HRM database `bcel_hrm_v3` and the app's own database
  `hr_fam`. Production HRM is `10.0.2.116`.
- **App server**: a VM the infrastructure team provides with its OS user (spec below). The developers install and
  run the rest on it: Node.js, PM2, the reverse proxy and the bundle.

## VM to request from infrastructure

| Item            | Request                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| OS              | Linux x64 (Ubuntu 24.04 LTS or RHEL 9); the bundle's native packages are built for Linux x64         |
| CPU, memory     | 2 vCPU, 4 GB RAM (three Node processes: `api`, `worker`, `web`)                                      |
| Disk            | 40 GB system and app, plus a data disk or NAS mount for uploads (`FILES_DIR`; signed copies and receipts, PDFs up to 50 MB each), 50 GB to start |
| OS user         | One user for the app (e.g. `hrfam`) owning `/opt/hr-fam`; `sudo` to install Node.js, PM2 and nginx, and to set up the PM2 start-up service |
| Network out     | `10.0.7.110:3306` (both databases); the internet or an internal mirror for Node.js, npm and nginx packages, if allowed |
| Network in      | 80/443 from staff browsers; SSH from the developers                                                  |
| Name            | A host name for the app, with a TLS certificate if HTTPS is used (the app name is still open: ຂ9)    |
| Time zone       | `Asia/Vientiane` (UTC+07:00), clock synchronised (NTP)                                               |

On `10.0.7.110` the DBA creates the `hr_fam` database and its user (below), allows them from the app server's
address, and gives the HRM read-only user (ຂ7). Check the MariaDB version there first: the collation
`utf8mb4_uca1400_ai_ci` needs MariaDB 10.10 or newer; on an older server use `utf8mb4_unicode_ci`.

The bundle `hr-fam-<sha>.tar.gz` holds everything the app runs: the API sources with their production
`node_modules` (platform packages included, no links), the built web (`apps/web/.output`),
`ecosystem.config.cjs` and this file. The server needs no internet access and no `pnpm install`.

The bundle is built on a developer machine with `tooling/deploy/bundle.sh --hrm-login-url <URL>`. The HRM login
URL given to it is stored in `apps/web/hrm-login-url.txt`, which `ecosystem.config.cjs` hands to the web process
(`NUXT_PUBLIC_PLATFORM_SIGN_IN_URL`, with `NUXT_PUBLIC_PLATFORM_SIGN_IN_MODE=handoff`; `/auth/sign-in?local=1` keeps the
platform sign-in page for the administrator); to change it, edit that file and run `pm2 reload ecosystem.config.cjs --update-env`. Native packages inside it (argon2,
esbuild) are built for the OS that made the bundle: it must be built on Linux x64 to run on the server.
`bundle.sh` refuses to run on any other OS or CPU. `--allow-non-linux` overrides this with a loud warning; a bundle
built that way is for inspection only and must not be installed.

## Prerequisites

- Node.js 22.12 or newer (`node -v`).
- PM2: `npm install -g pm2` (or copy the package in if the server cannot reach npm).
- On the database server `10.0.7.110`: an empty app database and a user that owns it (all privileges on that
  database only), allowed from the app server's address:

  ```sql
  CREATE DATABASE hr_fam CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci;
  CREATE USER 'hr_fam'@'<app server address>' IDENTIFIED BY '<password>';
  GRANT ALL PRIVILEGES ON hr_fam.* TO 'hr_fam'@'<app server address>';
  ```

- The HRM read-only user (spec item ຂ7): a user with `SELECT` only on the HRM database `bcel_hrm_v3`, reachable
  from this server. `platform doctor` fails on write grants.
- A reverse proxy on the same origin as the app, sending `/api/` to port 3001 and everything else to port 3000
  (see `docs/platform/deployment.md`, "A reverse proxy"). Keep the `/api/v1/events` location unbuffered.

## Install

```sh
mkdir -p /opt/hr-fam && cd /opt/hr-fam
tar -xzf /path/to/hr-fam-<sha>.tar.gz --strip-components=1
cp apps/api/.env.example apps/api/.env
chmod 600 apps/api/.env
```

For an upgrade, unpack a new bundle into a new folder (or over the old one, keeping `apps/api/.env` and the
files folder), then follow "Upgrade".

## Configure `apps/api/.env`

Every variable of `.env.example`; set the ones marked here.

| Variable | Value on the testing server |
| --- | --- |
| `NODE_ENV` | `production` (PM2 also sets it) |
| `PORT` | `3001` |
| `LOG_LEVEL` | `info` |
| `DATABASE_URL` | `mysql://hr_fam:<password>@<db host>:3306/hr_fam` |
| `APP_ORIGIN` | The public address of the app, for example `https://hr-fam.test.example` (no trailing slash) |
| `RATE_LIMIT_STORE` | `database` |
| `DATA_SOURCES` | `hrm` |
| `DATA_SOURCE_HRM_URL` | `mysql://<hrm read-only user>:<password>@<hrm db host>:3306/bcel_hrm_v3` |
| `DATA_SOURCE_HRM_TIMEZONE` | `+07:00` |
| `HRM_LOGIN_URL` | The HRM login page; visits without a session and failed handoffs go there. Use the same URL given to `bundle.sh` |
| `HRM_ORIGIN` | The HRM origin, for example `https://hrm.example`. Set it: handoffs whose `Referer` is not from it are refused |
| `TRUSTED_PROXIES` | The address of the reverse proxy (comma-separated for several) |
| `AUTH_SESSION_IDLE_MINUTES` | `240` |
| `MAIL_TRANSPORT` | `console` until mail is decided; then see `docs/platform/` |
| `MAIL_FROM` | `HRFA-Claim <no-reply@...>` |
| `BODY_LIMIT_KB` | `52224` (the proxy's `client_max_body_size` must be at least 51m) |
| `FILES_MAX_BYTES` | `52428800` (50 MB, the largest signed agreement, spec §13) |
| `FILES_STORAGE` | `local` on one server |
| `FILES_DIR` | An absolute folder that survives upgrades, for example `/var/lib/hr-fam/files` (the PM2 user must write to it) |

Also set the secrets; in production the API refuses to start without the first two:

- `AUTH_CSRF_SECRET`: a random string of at least 32 characters (`openssl rand -base64 48`).
- `AUTH_ENCRYPTION_KEYS`: `kid:base64key`, for example `k1:$(openssl rand -base64 32)` (AES-256-GCM, the first key encrypts).
- `AUTH_JWT_KEYS`: only for API or mobile clients; leave it out unless they are used. `... src/cli.ts auth:jwk <kid>`
  prints a key.

Keep them in `.env` only. Changing the CSRF secret signs everybody out.

## Migrate and start

```sh
cd /opt/hr-fam/apps/api
node --import tsx --env-file-if-exists=.env src/cli.ts migrate
node --import tsx --env-file-if-exists=.env src/cli.ts doctor    # optional: checks the settings and grants

cd /opt/hr-fam
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup        # once: prints the command that starts PM2 at boot; run what it prints
```

Check: `curl http://localhost:3001/health` answers `{"status":"ok"}`, `curl http://localhost:3001/ready` lists the
database and the `hrm` source, and the web answers on `http://localhost:3000/`.

Processes: `api` (port 3001, one instance, no job worker), `worker` (background jobs, including the one-minute
HRM logout sync) and `web` (port 3000, static single-page app). Logs: `pm2 logs`.

## First administrator

HRM users sign in from HRM with the role `employee`. The bootstrap administrator signs in with a password at
`/auth/sign-in?local=1`:

```sh
cd /opt/hr-fam/apps/api
node --import tsx --env-file-if-exists=.env src/cli.ts admin:create --email admin@example.com --name "Full Name"
```

It prints an invite link: open it to set the password. Then assign roles to HRM users in the web app.

## Agreement approval and roles

Once, after the first migration that includes plan 3:

1. Nothing to create: `migrate` creates the workflow `agreement` from
   `apps/api/src/modules/agreements/workflow.json` (section head, department head, management), publishes it and
   makes it the default (it prints `approval: created workflow "agreement"`). Edits made later in Administration →
   Approvals are kept; `... src/cli.ts approval:apply agreement --force` puts the file's version back.
2. Administration → Users: give HRM users the roles the migration created: `hr_officer` (enters and submits),
   `hr_section_head`, `hr_department_head`, `management` (approval steps of their own HRM branch), and
   `finance_officer` (told when an agreement of their branch is approved). An approver is found by their HRM
   branch: a branch without a section head, department head or management user cannot submit (`no eligible
   approver`).
3. Travel master data → Rank map: map every PostType of the members (only PostType 7 → P3 is seeded, ຂ1). A member
   whose PostType has no rank blocks submission.

## Payment approval

Once, after the first migration that includes plan 4:

1. Nothing to create: `migrate` creates the workflow `payment` from
   `apps/api/src/modules/payments/workflow.json` (finance section head), publishes it and makes it the default.
2. Administration → Users: give Finance users their roles per HRM branch: `finance_officer` (calculates, enters
   bills, submits, exports the upload file, confirms posted) and `finance_section_head` (approves the payments of
   their branch). A branch without a `finance_section_head` user cannot submit a payment (`no eligible approver`).
3. Travel master data → Flat rates: enter the fuel price before calculating a trip with a private car. Without a
   price on the departure date the payment answers `payments.fuel_price_missing`.

## Settlement approval

Once, after the first migration that includes plan 5:

1. Nothing to create: `migrate` creates the workflow `settlement` from
   `apps/api/src/modules/settlements/workflow.json` (leader or deputy, skipped when the filer is the only leader;
   finance officer; finance section head; final), publishes it and makes it the default.
2. Administration → Users, per HRM branch (ກ19):
   - head office: `finance_officer` (step 3, exports the files, confirms posted), `finance_section_head` (step 4),
     `finance_department_head` (step 5, the head of the Administration–Finance department);
   - a branch: its office–IT officer gets `finance_officer`, its office–IT section head `finance_section_head`,
     and branch management `management` (step 5).
   A branch without one of these cannot submit a settlement (`no eligible approver`).
3. Members file settlements themselves: no role is needed. The leader or deputy who takes step 2 must have
   signed in to the app once (from HRM), or the submission answers `settlements.leader_no_account`.
4. Overseas settlements that used money pass through 2361800001: after uploading the settlement file, Finance
   marks it posted with CORE's suspense number (`RVS_NO`), then creates the clearing file and marks that posted.

## Dashboard, reminders and PDF forms

From plan 6:

- The migration `202611030200_settlements_widget_grants` gives each role its dashboard widgets (employees: stats,
  approvals, settlements to file; Finance roles also agreements without payment and overdue settlements; HR roles
  and management: stats and approvals). Change them in Administration → Roles (resource "Dashboard widgets").
- The job `settlements.reminders` runs every hour (Administration → Jobs). It needs nothing set up; it sends a day's
  reminders once, so a restart does not repeat them.
- The PDF fonts are files under `apps/api/src/modules/print/fonts/` and travel in the bundle with `src`; the server
  needs no font installed.

## Upgrade

1. Unpack the new bundle (keep `apps/api/.env` and the files folder).
2. Migrate before the new code serves requests (`... src/cli.ts migrate`, as above).
3. `pm2 reload ecosystem.config.cjs`, then check `/health` and `/ready`.

A migration that has run is never edited; to roll back, restore the database backup taken before the upgrade
and start the previous bundle.
