# HRM password login — design (2026-11-30)

## Temporary

This login is temporary: it goes once the HRM portal sign-in (handoff, ຂ5) is live at HRM. It lives in its own module `apps/api/src/modules/hrm-password-login/` and page `apps/web/app/pages/auth/hrm-login.vue`, is off unless `HRM_AUTH_API_URL` is set, and touches `auth-hrm` only in one marked condition of the logout sync. HANDOFF.md lists the removal steps.

## Intent

Staff (HR, FA, the auditor, and later every employee) sign in to HRFA-Claim directly with their Weblocal user or
EID and their HRM password, without going through the HRM portal tile. Today the only staff sign-in is the portal
handoff (`GET /auth/hrm?code=`), which is not deployed at HRM yet; the staff need to sign in now to check and fill
the master data (`/master/review`).

## Goals

- A login page of the app that checks the password against HRM's login API (`HRM_AUTH_API_URL`,
  `POST { userId, pwd: MD5(password) }`).
- The same user, roles and session as the portal sign-in (user = EID, linked through `hrm_user_links`, `employee`
  role on creation).
- The portal sign-in and the platform's local login (`/auth/login`, administrators) keep working.

## Non-goals

- Mapping `md_role_id` / `fc_role_id` from the API to app roles.
- Writing to HRM (`tb_current_login` or anything else).
- Password reset or change (HRM owns the password).

## Anti-goals

- The password or its MD5 in logs, audit details, or the browser's requests to anyone but this API.
- Calling the real API from tests or by hand with test logins: it is the production login.

## Constraints

- The API is production; the app's HRM database is the test copy on 10.0.7.110. An EID missing there is refused
  (`auth_hrm.not_selectable`), as in the portal sign-in.
- The API probably does not write `tb_current_login`, which the every-minute logout sync reads: sessions opened
  by password must not be revoked by it.
- AGENTS.md: app code in `apps/api/src/modules/<name>/`; every UI string in en and lo; a test through the HTTP API
  for each route with a refusal; never edit a migration that has run; prefer a new file over editing a copied
  platform file.

## Approaches

1. **Separate login page `/auth/hrm-login` (chosen).** A new page of the app; `HRM_LOGIN_URL` can point at it to
   make it the main login. No edit to the copied platform login page.
2. Add the form to the platform login page `/auth/login`. One page for all, but an edit to a copied platform file
   that `nelv update` has to merge.
3. Replace the platform local login by HRM. Loses the administrators' local accounts; rejected.

## Design

- **Config** (`hrm-password-login/client.ts`): `HRM_AUTH_API_URL` (URL, optional: the route answers `auth_hrm.unavailable`
  without it) and `HRM_AUTH_TIMEOUT_MS` (default 10000).
- **Client** (`hrm-password-login/client.ts`): `verifyHrmPassword(userId, password)` posts `{ userId, pwd: md5(password) }`
  with a timeout. `code 200` with `data[0].eid` → the EID. `code 403` (or `type: "error"`) → `auth_hrm.bad_password`
  with HRM's message (`data`, a string) shown to the user. Network error, timeout, 5xx, or a malformed answer →
  `auth_hrm.unavailable`. The fetch is injectable for tests.
- **Route** `POST /auth/hrm/password` `{ userId, password }` (public route): rate limit per IP and per user id;
  verify; `findEmployee(eid)` (else `not_selectable`); in one transaction `ensureHrmUser`, check active, revoke
  the browser's previous session, create the session, record it in `hrm_password_sessions`, stamp last login,
  audit `auth.hrm.login` with `{ eid, method: 'password' }` (`auth.hrm.user_created` when new). Sets the session
  cookie like the handoff and answers `204`. Failures are audited `auth.hrm.failed` with `{ code, method }`.
- **Migration** (new, in `hrm-password-login`): `hrm_password_sessions (session_id BINARY(16) PK, eid, created_at)`.
- **Logout sync**: considers only sessions not in `hrm_password_sessions`, and revokes those sessions one by one
  (`sessions.revoke`) instead of every session of the user.
- **Web**: page `apps/web/app/pages/auth/hrm-login.vue` (no layout, like the platform login), user id + password,
  posts to the route, then goes to `/` (or `?redirect=`); errors shown in the form; strings en and lo.
- **Tests**: the route with a fake API (success creates and signs in the user; HRM 403; HRM down; unknown EID;
  rate limit); the logout sync keeps a password session and still revokes a handoff session of the same user.

## Left to the builder

- The exact rate-limit numbers (per IP generous like the handoff, per user id strict).
- How the fake API is injected (config URL to a local test server, or a module-level fetch override).
