"use client";

import { useId } from "react";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/VStack";
import { SCORE_HISTORY_SHOWN, UI_STORAGE_KEY } from "@/lib/constants";
import { Table, proportional } from "@astryxdesign/core/Table";
import type { ScoreSnapshot } from "@/lib/ui/api-client";
import { HEALTH_STATUS_LABEL } from "@/lib/ui/copy";
import { formatDateTime } from "@/lib/ui/register-view";
import { useSectionCollapsed } from "@/lib/ui/open-notices-memory";
import { FootNote, PanelCard } from "../../_components/Cards";
import { CollapseButton } from "../../_components/CollapseButton";

const column = (share: number) => proportional(share, { minWidth: 88 });

/**
 * [45] The app's score over time, from its snapshots ([33]), newest first: each row is one change and says why it
 * changed. A table, not a chart: it is the text the spec asks every comparison to have, and it reads by keyboard.
 * [160] A chevron in the header collapses all but the title, remembered in this browser as "Open notices" is.
 */
export function ScoreHistoryPanel({
  snapshots,
}: {
  snapshots: ScoreSnapshot[] | null;
}) {
  const [isCollapsed, setIsCollapsed] = useSectionCollapsed(UI_STORAGE_KEY.scoreHistoryCollapsed);
  const bodyId = useId();
  return (
    <PanelCard
      title="Score history"
      subtitle={isCollapsed ? undefined : "Every change to the score, its status, coverage or scoring version, newest first, with the reason"}
      action={<CollapseButton section="score history" isCollapsed={isCollapsed} controls={bodyId} onToggle={() => setIsCollapsed(!isCollapsed)} />}
      isFlush
    >
      {isCollapsed ? null : snapshots === null ? (
        <EmptyState
          title="Score history could not be loaded"
          description="Reload the page to try again."
          isCompact
        />
      ) : (
        <VStack id={bodyId} gap={0}>
          <Table
            aria-label="Score history"
            data={[...snapshots].reverse()}
            idKey="id"
            emptyState={
              <EmptyState
                title="No score recorded yet"
                description="The first score is recorded after the first check or edit."
                isCompact
              />
            }
            columns={[
              {
                key: "computedAt",
                header: "When",
                width: column(1.2),
                renderCell: (row: ScoreSnapshot) =>
                  formatDateTime(row.computedAt),
              },
              {
                key: "score",
                header: "Score",
                width: column(0.6),
                renderCell: (row: ScoreSnapshot) =>
                  row.score === null ? "None" : String(row.score),
              },
              {
                key: "status",
                header: "Status",
                width: column(0.9),
                renderCell: (row: ScoreSnapshot) =>
                  HEALTH_STATUS_LABEL[row.status],
              },
              {
                key: "coverage",
                header: "Coverage",
                width: column(0.8),
                renderCell: (row: ScoreSnapshot) =>
                  `${row.coverage.checked} of ${row.coverage.total}`,
              },
              {
                key: "scoringVersion",
                header: "Scoring",
                width: column(0.6),
                renderCell: (row: ScoreSnapshot) => row.scoringVersion,
              },
              {
                key: "reason",
                header: "Why it changed",
                width: column(3),
                renderCell: (row: ScoreSnapshot) => row.reason,
              },
            ]}
          />
          {snapshots.length >= SCORE_HISTORY_SHOWN && (
            <FootNote>{`Showing the latest ${SCORE_HISTORY_SHOWN} changes. The API has them all.`}</FootNote>
          )}
        </VStack>
      )}
    </PanelCard>
  );
}
