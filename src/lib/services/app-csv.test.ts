import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_CSV_COLUMNS, APP_KIND, CSV_IMPORT_MAX_ROWS, IMPORT_ROW_ACTION, ON_DUPLICATE} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {apps, people} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {commitAppImport, exportAppsCsv, planAppImport} from './app-csv';
import {createApp, listActiveApps} from './apps';
import {createPerson, updatePerson} from './people';

/** [39] Applications to and from CSV: a dry run first, duplicates by name and supplier, one transaction, a safe export. Fictional data only. */

const HEADER = 'name,kind,supplier,owner_name,owner_email,renewal_date,notice_deadline,cost,environments';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\n');

describe('application CSV', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, vendor: 'Contoso', ownerId: avery.id});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const countApps = async () => (await t.db.select().from(apps)).length;
  const commit = (text: string, onDuplicate: string, planHash: string) => t.db.transaction((tx) => commitAppImport(tx, t.workspaceId, text, onDuplicate, planHash, SYSTEM_ACTOR));

  it('AC1: the dry run says for each row whether it will be created, updated or skipped, with any errors, and writes nothing', async () => {
    const file = csv(
      'Fabrikam Drive,saas,Fabrikam,Blake Backup,blake@example.test,2027-06-30,2027-05-31,1200.50,production',
      'Northwind Portal,saas,Contoso,,avery@example.test,,,,',
      'Broken Row,spaceship,Acme,,avery@example.test,,,,',
    );
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.rows.map((row) => [row.line, row.name, row.action])).toEqual([
      [2, 'Fabrikam Drive', IMPORT_ROW_ACTION.create],
      [3, 'Northwind Portal', IMPORT_ROW_ACTION.skip],
      [4, 'Broken Row', IMPORT_ROW_ACTION.error],
    ]);
    expect(plan.rows[2].errors).toEqual(['Unknown app kind: spaceship']);
    expect(plan.counts).toEqual({create: 1, update: 0, skip: 1, error: 1});
    expect(plan.newPeople).toEqual(['Blake Backup']);
    expect(await countApps()).toBe(1);
    expect(await t.db.select().from(people)).toHaveLength(1);
  });

  it('AC2: a duplicate is the same name and supplier, ignoring case and the spaces around them; the user chooses to update it or skip it', async () => {
    const file = csv('  northwind PORTAL ,saas, contoso ,,avery@example.test,2027-03-31,,,');
    const skip = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    const update = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    expect([skip.rows[0].action, update.rows[0].action]).toEqual([IMPORT_ROW_ACTION.skip, IMPORT_ROW_ACTION.update]);
    await commit(file, ON_DUPLICATE.update, update.planHash);
    const [portal] = await listActiveApps(t.db, t.workspaceId);
    expect(portal.renewalDate).toBe('2027-03-31');
    expect(await countApps()).toBe(1);
  });

  it('AC3: the commit applies the dry run\'s plan in one transaction, refuses when anything changed since, and a second run changes nothing', async () => {
    const file = csv('Fabrikam Drive,saas,Fabrikam,Blake Backup,blake@example.test,,,,', 'Ledgerline,in_house,,Blake Backup,blake@example.test,,,,');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    // Someone adds Ledgerline by hand after the dry run: the plan no longer holds, and nothing is written.
    const avery = (await t.db.select().from(people))[0];
    await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.inHouse, ownerId: avery.id});
    await expect(commit(file, ON_DUPLICATE.update, plan.planHash)).rejects.toThrow(/changed since the dry run/);
    expect(await countApps()).toBe(2);
    expect(await t.db.select().from(people)).toHaveLength(1);

    const fresh = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    expect((await commit(file, ON_DUPLICATE.update, fresh.planHash)).counts).toEqual({added: 1, updated: 1, unchanged: 0, removed: 0});
    const again = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    expect(again.rows.map((row) => row.action)).toEqual([IMPORT_ROW_ACTION.update, IMPORT_ROW_ACTION.update]);
    await commit(file, ON_DUPLICATE.update, again.planHash);
    expect(await countApps()).toBe(3);
    expect(await t.db.select().from(people)).toHaveLength(2);
  });

  it('AC4: the export has stable headers, and a cell starting with =, +, - or @ is escaped against spreadsheet formulas', async () => {
    const avery = (await t.db.select().from(people))[0];
    // App text is trimmed when saved, so a leading tab or carriage return is covered in csv.test.ts.
    const risky = ['=HYPERLINK("http://evil.example")', '+1 sum', '-2 cells', '@cmd'];
    for (const [index, description] of risky.entries()) {
      await createApp(t.db, t.workspaceId, {name: `Risky ${index}`, kind: APP_KIND.saas, ownerId: avery.id, description});
    }
    const rows = parseCsv(await exportAppsCsv(t.db, t.workspaceId));
    expect(rows[0]).toEqual([...APP_CSV_COLUMNS]);
    const descriptions = rows.slice(1).map((row) => row[APP_CSV_COLUMNS.indexOf('description')]).filter(Boolean);
    expect(descriptions.sort()).toEqual(risky.map((value) => `'${value}`).sort());
  });

  it('AC5: exporting, then importing into an empty workspace, gives the same records', async () => {
    const avery = (await t.db.select().from(people))[0];
    const blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'});
    await createApp(t.db, t.workspaceId, {
      name: 'Fabrikam Drive, "Pro"',
      kind: APP_KIND.inHouse,
      ownerId: avery.id,
      backupOwnerId: blake.id,
      criticality: 'high',
      category: 'Storage',
      vendor: 'Fabrikam',
      description: '=SUM(A1:A2) is just text\nwith a second line',
      renewalDate: '2027-06-30',
      noticeDeadline: '2027-05-31',
      billingCycle: 'annual',
      costCents: 120050,
      repositoryUrl: 'https://example.test/fabrikam',
      environments: ['production', 'staging'],
      runtimeLocation: 'Azure UK South',
      dataAndKeys: 'Customer files',
      whatBreaksIfStopped: 'Sharing links',
    });
    const exported = await exportAppsCsv(t.db, t.workspaceId);

    const empty = await createTestDb();
    const plan = await planAppImport(empty.db, empty.workspaceId, exported, ON_DUPLICATE.skip);
    expect(plan.counts.error).toBe(0);
    await empty.db.transaction((tx) => commitAppImport(tx, empty.workspaceId, exported, ON_DUPLICATE.skip, plan.planHash, SYSTEM_ACTOR));
    expect(await exportAppsCsv(empty.db, empty.workspaceId)).toBe(exported);
  }, 30_000);

  it('a person the file adds is named once: later rows with the same email need no name, and all share that one person', async () => {
    const file = csv('Fabrikam Drive,saas,Fabrikam,Blake Backup,blake@example.test,,,,', 'Ledgerline,in_house,,,BLAKE@example.test,,,,');
    const plan = await planAppImport(t.db, t.workspaceId, file, null);
    expect(plan.rows.map((row) => row.action)).toEqual([IMPORT_ROW_ACTION.create, IMPORT_ROW_ACTION.create]);
    expect(plan.newPeople).toEqual(['Blake Backup']);
    await commit(file, ON_DUPLICATE.skip, plan.planHash);
    const owners = new Set((await listActiveApps(t.db, t.workspaceId)).filter((app) => app.name !== 'Northwind Portal').map((app) => app.owner.id));
    expect(owners.size).toBe(1);
  });

  it('AC6: imported text is stored as text, owners are matched by email (any case), and no email or name reaches the logs', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    const file = csv("=cmd|' /C calc'!A0,saas,Acme,,AVERY@EXAMPLE.TEST,,,,");
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.newPeople).toEqual([]);
    await commit(file, ON_DUPLICATE.skip, plan.planHash);
    const names = (await listActiveApps(t.db, t.workspaceId)).map((app) => app.name);
    expect(names).toContain("=cmd|' /C calc'!A0");
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toMatch(/example\.test|Avery/i);
  });

  it('refuses a file with unknown, repeated or missing columns, or too many rows; a quoted field may hold commas, quotes and line breaks', async () => {
    await expect(planAppImport(t.db, t.workspaceId, 'name,kind,owner_email,colour\nA,saas,avery@example.test,red', null)).rejects.toThrow(/Unknown columns: colour/);
    await expect(planAppImport(t.db, t.workspaceId, 'name,kind\nA,saas', null)).rejects.toThrow(/Missing columns: owner_email/);
    await expect(planAppImport(t.db, t.workspaceId, 'name,kind,owner_email,kind\nA,saas,avery@example.test,saas', null)).rejects.toThrow(/Columns named more than once: kind/);
    const many = csv(...Array.from({length: CSV_IMPORT_MAX_ROWS + 1}, (_, index) => `App ${index},saas,,,avery@example.test,,,,`));
    await expect(planAppImport(t.db, t.workspaceId, many, null)).rejects.toThrow(/at most 1000/);
    const quoted = await planAppImport(t.db, t.workspaceId, `﻿${HEADER}\r\n"Acme, ""Plus""\nEdition",saas,,,avery@example.test,,,,\r\n`, null);
    expect(quoted.rows.map((row) => [row.name, row.action])).toEqual([['Acme, "Plus"\nEdition', IMPORT_ROW_ACTION.create]]);
  });

  it('flags an owner who has left, an owner email no one has without a name, the same app twice in the file, and a name taken by another supplier', async () => {
    const avery = (await t.db.select().from(people))[0];
    const left = await createPerson(t.db, t.workspaceId, {name: 'Casey Gone', email: 'casey@example.test'});
    await updatePerson(t.db, t.workspaceId, left.id, {status: 'left', leftOn: '2026-10-01'});
    const file = csv(
      'One,saas,,,casey@example.test,,,,',
      'Two,saas,,,nobody@example.test,,,,',
      'Three,saas,Acme,,avery@example.test,,,,',
      'three,saas,acme,,avery@example.test,,,,',
      'Northwind Portal,saas,Initech,,avery@example.test,,,,',
    );
    const plan = await planAppImport(t.db, t.workspaceId, file, null);
    expect(plan.rows.map((row) => row.errors)).toEqual([
      ['The owner Casey Gone has left: choose someone active'],
      ["No one in People has the owner's email: add owner_name so they can be added"],
      [],
      ['Line 4 has the same name: each application needs a name of its own'],
      ['An application named Northwind Portal is registered with supplier Contoso: give the same supplier to update it, or another name'],
    ]);
    await expect(commit(file, ON_DUPLICATE.skip, plan.planHash)).rejects.toThrow(/Fix the rows with errors first \(lines 2, 3, 5, 6\)/);
    expect(avery).toBeDefined();
  });
});
