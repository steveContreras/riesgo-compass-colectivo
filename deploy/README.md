# Self-hosting (outside Lovable)

Runs the app on other infrastructure (e.g. Red Hat with Podman), on a plain self-hosted Supabase.
Lovable never builds from this folder.

## Status

- [x] App container: TanStack Start built for Node (`NITRO_PRESET=node-server`).
- [x] Self-hosted Supabase subset (Postgres, Auth, PostgREST) behind one URL, migration job, account tool.
- [ ] Sign-in with Microsoft Entra ID (Supabase `azure` provider + a button in the app). Email/password works now.
      The Google button uses Lovable's auth library and does not work here.
- [ ] Red Hat packaging: Podman Quadlets (start on boot), SELinux, firewalld, TLS, backups.

## Stack

| Service | Image | Role |
|---|---|---|
| `gateway` | nginx | The one public port: `/` app, `/auth/v1` Auth, `/rest/v1` PostgREST. Blocks `/auth/v1/admin`. |
| `app` | built from `deploy/Containerfile` | Pages and server-side rendering |
| `auth` | supabase/gotrue | Sign-in, sessions, passwords. Sign-ups off by default. |
| `rest` | postgrest | The data API the browser calls; access enforced by RLS |
| `db` | supabase/postgres | Postgres with Supabase's roles and `auth` schema |
| `migrate` | supabase/postgres | One-off: `drizzle/migrations/*.sql`, then `deploy/seed/*.sql`, each once |
| `tools` | node | Account admin, run by `deploy/bin/users` only |

## Install

```sh
deploy/bin/gen-secrets https://riesgos.example.com > deploy/stack.env && chmod 600 deploy/stack.env
podman compose -f deploy/compose.yaml --env-file deploy/stack.env up -d --build
deploy/bin/users create admin@bank.example --admin-of "Bank name"     # asks for a password
```

- `PUBLIC_URL` (in `stack.env`) is the address users type. It is compiled into the browser code, so changing it means `up -d --build`.
- The gateway listens on `HTTP_PORT` (8080). Put TLS in front (reverse proxy or load balancer).
- On Podman, `podman compose` needs `podman-compose` installed or the `podman.socket` user service running.
  With Docker: `COMPOSE="docker compose -f deploy/compose.yaml --env-file deploy/stack.env" deploy/bin/users …`.

## Accounts

```sh
deploy/bin/users create EMAIL [--admin-of "Organization"]   # new account (email confirmed)
deploy/bin/users password EMAIL                            # set a new password
deploy/bin/users list
```

Admins add other members to their organization in the app (Admin → Users) by email; the account itself
is created with `users create` (or, later, by the first Entra ID sign-in).

To make the bank's organization the only one (new accounts join it as members without a department, and
sample organizations are no longer created), run once in the database, with the organization's id:
`select public.set_home_organization('<organization id>');` (`null` switches it off).

## Upgrade

`git pull` (a tag), then `up -d --build`: `migrate` applies only new migrations and seed files.

## Seed data

Put install-specific SQL (catalogs etc.) in `deploy/seed/NNN_name.sql`; see `deploy/seed/README.md`.

## Backup

The data lives in the `db-data` volume. Until the backup timer exists:
`podman compose … exec -T db pg_dump -U postgres -Fc postgres > backup.dump`.
