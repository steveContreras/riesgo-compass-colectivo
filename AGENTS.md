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
- UI text lives in src/lib/i18n.tsx (es, then en); never hard-code visible strings. Why: Spanish comes first.
- Translatable database labels (risk categories, scale-set texts) are jsonb `{es, en}` read with `loc()`. Why: content follows the user's language.
- Risk scores are computed in src/lib/scoring.ts from stored inputs and the company's scale set, never stored. Why: a methodology change must re-score every risk.
- Multi-tenant: areas, processes, risk categories and risks carry organization_id (default current_org_id()); RLS scopes everything to the user's active org (profiles.current_org_id) and role/area come only from organization_members (never user_roles, has_role() or profiles.area_id: deprecated, locked). Sample tenants are seeded by DB functions (seed_demo). Why: banks, branches or departments experiment in isolated tenants.
- Access is enforced by RLS: Risk staff (admin, analyst) see all their org; owners see their membership's area and edit only drafts. Why: owner's requirement that Risk validates and explains changes.
- Change history is written only by the database: the log_risk_change trigger requires risks.change_reason for admin edits to non-draft or others' risks, inserts the risk_changes row (summary, details `{field, old, new}` list, changed_by_name; notifies the owner) and clears it. Never insert risk_changes from app code; risk_changes and events are append-only. Keep the summary format: send-back detection reads it. Why: a separate browser insert could be skipped, leaving validated risks changed with no record.
- The risk form saves only through the save_risk RPC (risk + control links in one transaction, same access as the risks RLS); save_risk hands link changes to the trigger via the transaction-local setting app.risk_control_changes. Direct risks updates are only for status-only (send-back), needs_review (triage) and archive changes. Why: separate requests left a risk half saved.
- Every change to 'validado' writes a risk_changes row with a snapshot (scale set, probability, impacts, control ratings); the history scores it from the snapshot alone (old ones with src/lib/legacyScoring.ts). Why: validated risks keep the score they were validated with.
- Non-draft risks are never deleted: admins archive them (risks.archived_at), list queries hide archived rows by default, and history/events block deletion. Only reset_demo_data may clear a sample org. Why: deleting a risk would erase its history and events.
- Events may have no risk (events.risk_id nullable) and carry organization_id and area_id; any org member reports one, Risk staff are alerted by DB trigger (notifications.event_id), and a linked event also sets risks.needs_review. Why: staff report what happened first; Risk decides later whether it belongs to a risk.
- Events change only through review_event (kept / linked / new_risk) or the risks_close_events trigger, which marks a risk's pending events reviewed when an admin clears needs_review (outcome read from the change_reason prefix; it must sort before risks_log_change). Never update events from app code. Why: the events register must show who reviewed each event and why.
- Send-back is a status change to 'borrador' with change_reason (prefixed "Devuelto para corrección: "); the risk page treats a draft whose latest risk_changes summary contains "→ borrador" as returned. Event triage clears needs_review only with a note in change_reason; "new risk" clears it only after the new risk is saved. Why: both reuse the audited change log, so no extra tables and nothing unrecorded.
- More rules in src/components: plans/AGENTS.md (action plans), admin/AGENTS.md (catalogs, CSV imports), risk/AGENTS.md (roles, home organization, taking items), controls/AGENTS.md (scoring method, companies, scale sets, shared controls).
- Risk codes come from risks.code (per-org DB trigger), never computed client-side. Why: owners see a subset.
- New sign-ups (handle_new_user → provision_user_orgs) join the shared sample org "Banco Andino (ejemplo)" as owner with no area (hard-coded org id; skipped if gone) and get a private sample org they administer, set as their active org. Never auto-grant admin in a shared org. Why: its admins read every member's name and email and can reset its data.
- Members are added by email through add_member_by_email only: it matches confirmed auth.users emails, otherwise stores an organization_invitations row applied at sign-up or email confirmation, and returns the same result either way. profiles.email is read-only and mirrored from auth.users. Why: a user-editable email allowed impersonation, and a found/not-found answer leaked who is registered.
- `deploy/` packages the app for self-hosting (Podman/Docker, plain Supabase); Lovable never builds from it. Keep Lovable's build untouched (the container sets `NITRO_PRESET=node-server` itself), keep `.env` out of images (`.dockerignore`), and write migrations that also run on a plain self-hosted Supabase. Why: the app must also install on a client's own servers.
