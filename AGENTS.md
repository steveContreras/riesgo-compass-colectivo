<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- UI text lives in src/lib/i18n.tsx (es default, en second); never hard-code visible strings. Why: the app is multi-language, Spanish first.
- Translatable database labels (impact and risk categories) are jsonb `{es, en}` read with `loc()`. Why: content follows the user's language.
- Risk scores are computed in src/lib/scoring.ts from stored inputs, never stored. Why: admin weight changes must re-score every risk.
- Multi-tenant: areas, processes, impact/risk categories and risks carry organization_id (default current_org_id()); RLS scopes everything to the user's active org (profiles.current_org_id) and role/area come only from organization_members (user_roles, has_role() and profiles.area_id are deprecated and locked; never use them). Sample tenants are seeded by DB functions (seed_demo). Why: banks, branches or departments experiment in isolated tenants.
- Access is enforced by RLS: org admins see all of their org; owners see their profile's area and edit only drafts. Why: owner's requirement that Risk validates and explains changes.
- Change history is written only by the database: clients send risks.change_reason in the same update, and the log_risk_change trigger requires it for admin edits to non-draft or others' risks, inserts the risk_changes row (which notifies the owner) and clears it. Never insert risk_changes from app code; risk_changes and events are append-only. Why: a separate browser insert could be skipped, leaving validated risks changed with no record.
- Non-draft risks are never deleted: admins archive them (risks.archived_at), list queries hide archived rows by default, and history/events block deletion. Only reset_demo_data may clear a sample org. Why: deleting a risk would erase its history and events.
- Events set risks.needs_review and alert admins via DB trigger. Why: events must trigger reassessment.
- Risk codes (R1, R2…) come from risks.code, assigned per organization by a DB trigger; never compute them client-side. Why: owners see a filtered subset, so client numbering would differ per user.
- New sign-ups (handle_new_user → provision_user_orgs) join the shared sample org "Banco Andino (ejemplo)" as owner with no area (hard-coded org id; skipped if gone) and get a private sample org they administer, set as their active org. Never auto-grant admin in a shared org. Why: shared-org admins can read every member's name and email and edit or reset its data.
- Members are added by email through add_member_by_email only: it matches confirmed auth.users emails, otherwise stores an organization_invitations row applied at sign-up or email confirmation, and returns the same result either way. profiles.email is read-only and mirrored from auth.users. Why: a user-editable email allowed impersonation, and a found/not-found answer leaked who is registered.
- `deploy/` packages the app for self-hosting (Podman/Docker, plain Supabase); Lovable never builds from it. Keep Lovable's build untouched (the container sets `NITRO_PRESET=node-server` itself), keep `.env` out of images (`.dockerignore`), and write migrations that also run on a plain self-hosted Supabase. Why: the app must also install on a client's own servers (e.g. Red Hat).
