ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'notice.opened', 'notice.resolved'));--> statement-breakpoint
-- [50] Backfill, once: each notice a source reported for an app before this release gets its "notice.opened"
-- event at the time it was first seen, and each one it has stopped reporting its "notice.resolved" event,
-- so Governance › History is complete from the start. Severity and reason are as stored now (earlier values
-- were not kept). Entered notices already have their own events; a match closed by archiving its app is
-- covered by "app.archived". New rows only: nothing existing is changed.
INSERT INTO "audit_events" ("id", "workspace_id", "occurred_at", "actor", "action", "subject_kind", "subject_id", "app_id", "notice_id", "to_value", "note")
SELECT gen_random_uuid(), m."workspace_id", m."first_seen_at", 'System', 'notice.opened', 'notice_match', m."id", m."app_id", m."notice_id", n."severity", m."match_reason"
FROM "app_notice_matches" m
JOIN "notices" n ON n."id" = m."notice_id" AND n."workspace_id" = m."workspace_id"
WHERE n."category" NOT IN ('licensing', 'pricing');--> statement-breakpoint
INSERT INTO "audit_events" ("id", "workspace_id", "occurred_at", "actor", "action", "subject_kind", "subject_id", "app_id", "notice_id", "to_value", "note")
SELECT gen_random_uuid(), m."workspace_id", m."resolved_at", 'System', 'notice.resolved', 'notice_match', m."id", m."app_id", m."notice_id", n."severity", m."match_reason"
FROM "app_notice_matches" m
JOIN "notices" n ON n."id" = m."notice_id" AND n."workspace_id" = m."workspace_id"
JOIN "apps" a ON a."id" = m."app_id" AND a."workspace_id" = m."workspace_id"
WHERE m."resolved_at" IS NOT NULL
  AND n."category" NOT IN ('licensing', 'pricing')
  AND NOT (a."archived_at" IS NOT NULL AND m."resolved_at" >= a."archived_at");
