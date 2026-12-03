# Local Docker run

Runs the app in Docker on a developer machine, against the same databases as `pnpm run dev:api`
(`apps/api/.env`: `hr_fam` and the HRM source on `10.0.7.110`).

| Container | Port | What |
| --- | --- | --- |
| `gateway` | `7117` | nginx, **https** (self-signed): `/api/` to the API, everything else to the web (one origin, as in production); plain http on this port is redirected to https |
| `api` | `7118` | the API (also reachable directly: `http://localhost:7118/health`, `/ready`) |
| `web` | (inside) | the built Nuxt app |

Open **`https://10.0.10.125:7117`** (from this PC or another one on the network) or `https://localhost:7117` on this
PC. The certificate is self-signed: each browser warns once ("Your connection is not private"); choose Advanced,
then Proceed. The API runs with `NODE_ENV=production`, `APP_ORIGIN=https://10.0.10.125:7117`.

For another IP or a host name, make a new certificate with it in the subject alternative names, then change
`APP_ORIGIN` in `compose.yaml` and recreate the containers:

```sh
openssl req -x509 -newkey rsa:2048 -sha256 -days 825 -nodes -keyout tooling/docker-local/certs/local.key \
  -out tooling/docker-local/certs/local.crt -subj "/CN=HRFA-Claim local" \
  -addext "subjectAltName=IP:10.0.10.125,DNS:localhost,IP:127.0.0.1"
```

`certs/` is git-ignored. Other PCs reach port 7117 only if the Windows firewall of this PC lets it in.

## Build and start

From the repository root:

```sh
docker compose -f tooling/docker-local/compose.yaml up -d --build
```

- The `@elvine-sk` packages come from GitHub Packages: the build reads your user `.npmrc` (`nelv login` wrote the
  token) as a build secret; it is not kept in the images.
- `tooling/docker-local/.env` (git-ignored) holds the secrets production requires: `AUTH_CSRF_SECRET`,
  `AUTH_ENCRYPTION_KEYS` and `AUTH_JWT_KEYS`. Create it once if missing:

  ```sh
  node -e "const c=require('crypto');console.log('AUTH_CSRF_SECRET='+c.randomBytes(48).toString('base64')+'\nAUTH_ENCRYPTION_KEYS=k1:'+c.randomBytes(32).toString('base64'))" > tooling/docker-local/.env
  # then add AUTH_JWT_KEYS=[<the JSON line this prints>]
  docker compose -f tooling/docker-local/compose.yaml run --rm --no-deps -e NODE_ENV=development api node --import tsx src/cli.ts auth:jwk k1
  ```

- Mail goes to the API log (`MAIL_TRANSPORT=console` from `apps/api/.env`, allowed with
  `MAIL_ALLOW_INSECURE_TRANSPORT=true`).
- Migrations do not run at start. After pulling new migrations: `pnpm run migrate` (same database), or
  `docker compose -f tooling/docker-local/compose.yaml run --rm api node --import tsx src/cli.ts migrate`.
- Uploads go to `apps/api/storage/files`, the folder the dev API uses.

Stop: `docker compose -f tooling/docker-local/compose.yaml down`. Logs: `... logs -f api`.
