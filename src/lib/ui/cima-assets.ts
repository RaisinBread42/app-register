import {
  ASSET_CSV_COLUMNS,
  ASSET_GAP,
  ASSET_LIFECYCLE,
  ASSET_LIFECYCLES,
  DATA_CLASSIFICATION,
  DATA_CLASSIFICATIONS,
  ORPHAN_REASON,
  type AssetGap,
  type AssetLifecycle,
  type DataClassification,
  type OrphanReason,
} from '@/lib/constants';
import {parseCsvRecords, toCsv, unescapeFormula} from '@/lib/csv';

/** [96] Words and the column mapping for Governance › CIMA › Assets. They describe the records kept; they never judge an entity. */

export const ASSET_LIFECYCLE_LABEL: Record<AssetLifecycle, string> = {
  [ASSET_LIFECYCLE.planned]: 'Planned',
  [ASSET_LIFECYCLE.inUse]: 'In use',
  [ASSET_LIFECYCLE.retiring]: 'Retiring',
  [ASSET_LIFECYCLE.retired]: 'Retired',
};

export const DATA_CLASSIFICATION_LABEL: Record<DataClassification, string> = {
  [DATA_CLASSIFICATION.public]: 'Public',
  [DATA_CLASSIFICATION.internal]: 'Internal',
  [DATA_CLASSIFICATION.confidential]: 'Confidential',
  [DATA_CLASSIFICATION.restricted]: 'Restricted',
};

export const ASSET_GAP_LABEL: Record<AssetGap, string> = {
  [ASSET_GAP.criticality]: 'Criticality not recorded',
  [ASSET_GAP.owner]: 'Owner has left',
  [ASSET_GAP.recoveryObjective]: 'Critical, without RTO and RPO',
  [ASSET_GAP.lifecycle]: 'Lifecycle not recorded',
  [ASSET_GAP.dataClassification]: 'Data classification not recorded',
  [ASSET_GAP.businessFunction]: 'Business function not recorded',
  [ASSET_GAP.lastReview]: 'Never reviewed',
};

export const ORPHAN_REASON_LABEL: Record<OrphanReason, string> = {
  [ORPHAN_REASON.noOwner]: 'Its owner has left',
  [ORPHAN_REASON.noEntity]: 'Linked to no legal entity',
  [ORPHAN_REASON.archivedRelationship]: 'Relates to an archived item',
};

export const ASSET_LIFECYCLE_OPTIONS = ASSET_LIFECYCLES.map((value) => ({value, label: ASSET_LIFECYCLE_LABEL[value]}));
export const DATA_CLASSIFICATION_OPTIONS = DATA_CLASSIFICATIONS.map((value) => ({value, label: DATA_CLASSIFICATION_LABEL[value]}));

/** "4 h", or a gap. */
export const hoursText = (hours: number | null) => (hours === null ? null : `${hours} h`);

/** A file column the person leaves out of the import. */
export const IGNORED_COLUMN = '';

/** Each column of the file, mapped to the register's column of the same name, or left out when there is none. */
export function guessMapping(header: string[]): string[] {
  return header.map((name) => {
    const key = name.trim().toLowerCase();
    return (ASSET_CSV_COLUMNS as readonly string[]).includes(key) ? key : IGNORED_COLUMN;
  });
}

/** The file's first line, as its column names; empty when the file is empty. A broken file is left for the dry run to report. */
export function fileHeader(text: string): string[] {
  try {
    return parseCsvRecords(text)[0]?.cells ?? [];
  } catch {
    return [];
  }
}

/**
 * The file with its columns renamed as the person mapped them (`mapping[i]` for the file's column i), and the columns
 * left out dropped. Every cell keeps its value: a cell the file escaped against formulas stays escaped once.
 */
export function remapColumns(text: string, mapping: string[]): string {
  const [header, ...rows] = parseCsvRecords(text);
  if (!header) {
    return text;
  }
  const kept = mapping.map((column, index) => ({column, index})).filter(({column}) => column !== IGNORED_COLUMN);
  return toCsv([kept.map(({column}) => column), ...rows.map(({cells}) => kept.map(({index}) => unescapeFormula(cells[index] ?? '')))]);
}
