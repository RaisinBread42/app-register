import {describe, expect, it} from 'vitest';
import {resourceOf} from '@/lib/azure';
import {FAKE_SUBSCRIPTION} from '@/lib/services/test/fake-azure';

/**
 * [86] Adversarial: what `resourceOf` keeps. Its contract (OpenAPI `AzureSync.skipped`, the PR's own test): a row is
 * skipped only when its values are "not ones Azure could have". Azure SQL database names may hold any character except
 * < > * % & : \ / ? and control characters (Azure naming rules for Microsoft.Sql/servers/databases). Fictional names only.
 */

const sqlDatabase = (name: string) => ({
  id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/rg-data/providers/Microsoft.Sql/servers/sql-harbour/databases/${name}`,
  name,
  type: 'microsoft.sql/servers/databases',
  resourceGroup: 'rg-data',
  subscriptionId: FAKE_SUBSCRIPTION,
});

describe('[86] adversarial: resourceOf', () => {
  it.each(['ledger+archive', 'bookings#2026', 'payroll$history', 'crew,rota', 'quay[reporting]'])('ADV86-08 AC2: the Azure SQL database %s, a name Azure allows, is listed, not skipped', (name) => {
    expect(resourceOf(sqlDatabase(name))).toMatchObject({name, kind: 'database'});
  });
});
