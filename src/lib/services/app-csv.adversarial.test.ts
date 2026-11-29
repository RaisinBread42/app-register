import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, IMPORT_ROW_ACTION, ON_DUPLICATE, PERSON_STATUS} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {apps, people} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {commitAppImport, exportAppsCsv, planAppImport} from './app-csv';
import {createApp, getApp, listActiveApps, updateApp} from './apps';
import {createPerson, updatePerson} from './people';

/** [39] Adversarial: cases where the dry run, the commit or the round trip do not do what the criteria say. Fictional data only. */

describe('[39] adversarial: application CSV', () => {
  let t: TestDb;
  let averyId: string;

  beforeEach(async () => {
    t = await createTestDb();
    averyId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  const commit = (db: TestDb, text: string, onDuplicate: string, planHash: string) =>
    db.db.transaction((tx) => commitAppImport(tx, db.workspaceId, text, onDuplicate, planHash, SYSTEM_ACTOR));
  const column = (text: string, name: string) => {
    const [header, ...rows] = parseCsv(text);
    return rows.map((row) => row[header.indexOf(name)]);
  };

  // AC1: the dry run must show every validation error before anything is written.
  it('AC1: two rows with the same name and different suppliers are flagged by the dry run, not only by the commit', async () => {
    const file = ['name,kind,supplier,owner_email', 'Drive,saas,Fabrikam,avery@example.test', 'Drive,saas,Contoso,avery@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    // Active names are unique, so the second row can never be added: the dry run says so, and the commit refuses.
    expect(plan.rows[1].errors).toEqual(['Line 2 has the same name: each application needs a name of its own']);
    await expect(commit(t, file, ON_DUPLICATE.skip, plan.planHash)).rejects.toThrow(/Fix the rows with errors first/);
  });

  it('AC1: an owner email that is not a valid email is flagged by the dry run, not only by the commit', async () => {
    const file = ['name,kind,owner_name,owner_email', 'Ledgerline,in_house,Blake Backup,not-an-email'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.rows[0]).toMatchObject({action: IMPORT_ROW_ACTION.error, errors: ['owner_email is not a valid email']});
    await expect(commit(t, file, ON_DUPLICATE.skip, plan.planHash)).rejects.toThrow(/Fix the rows with errors first/);
  });

  it('AC1: a new person named as both owner and backup owner is flagged by the dry run, not only by the commit', async () => {
    const file = ['name,kind,owner_name,owner_email,backup_owner_name,backup_owner_email', 'Ledgerline,in_house,Blake Backup,blake@example.test,Blake Backup,blake@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.rows[0]).toMatchObject({action: IMPORT_ROW_ACTION.error, errors: ['Owner and backup owner must be different people']});
    await expect(commit(t, file, ON_DUPLICATE.skip, plan.planHash)).rejects.toThrow(/Fix the rows with errors first/);
  });

  // AC5 and csv.ts's own contract ("so an exported file imports as the same values").
  it("AC5: a description that really starts with an apostrophe and a formula character survives export then import", async () => {
    const description = "'+44 20 7946 0000 is the support line";
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: averyId, description});
    const exported = await exportAppsCsv(t.db, t.workspaceId);
    const empty = await createTestDb();
    const plan = await planAppImport(empty.db, empty.workspaceId, exported, ON_DUPLICATE.skip);
    await commit(empty, exported, ON_DUPLICATE.skip, plan.planHash);
    const [imported] = await listActiveApps(empty.db, empty.workspaceId);
    expect(imported.description).toBe(description);
  }, 30_000);

  it('AC5: a stored text holding U+FFFD exports to a file the import accepts', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: averyId, description: 'Pasted from a PDF: Caf� menu'});
    const exported = await exportAppsCsv(t.db, t.workspaceId);
    const empty = await createTestDb();
    const plan = await planAppImport(empty.db, empty.workspaceId, exported, ON_DUPLICATE.skip);
    expect(plan.counts.create).toBe(1);
  }, 30_000);

  it('AC5: two registered applications whose names differ only in spacing round-trip into an empty workspace', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: averyId, vendor: 'Fabrikam'});
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam  Drive', kind: APP_KIND.saas, ownerId: averyId, vendor: 'Fabrikam'});
    const exported = await exportAppsCsv(t.db, t.workspaceId);
    const empty = await createTestDb();
    const plan = await planAppImport(empty.db, empty.workspaceId, exported, ON_DUPLICATE.skip);
    expect(plan.rows.flatMap((row) => row.errors)).toEqual([]);
  }, 30_000);

  // The service's own contract: "the commit ... refuses if the file or the register changed since".
  it('AC3: an edit to the very application the plan updates, made after the dry run, makes the commit refuse instead of being overwritten', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, vendor: 'Contoso', ownerId: averyId, description: 'Old text'});
    const file = ['name,kind,supplier,owner_email,description', 'Northwind Portal,saas,Contoso,avery@example.test,Text from the file'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    expect(plan.rows[0].action).toBe(IMPORT_ROW_ACTION.update);
    await updateApp(t.db, t.workspaceId, app.id, {description: 'Edited by hand after the dry run', renewalDate: '2027-01-31'});
    await expect(commit(t, file, ON_DUPLICATE.update, plan.planHash)).rejects.toThrow(/changed since the dry run/);
  }, 30_000);

  it('an update from a file without some columns keeps what those columns would hold', async () => {
    const blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'});
    const app = await createApp(t.db, t.workspaceId, {
      name: 'Northwind Portal',
      kind: APP_KIND.saas,
      vendor: 'Contoso',
      ownerId: averyId,
      backupOwnerId: blake.id,
      description: 'Customer portal',
      renewalDate: '2027-06-30',
      noticeDeadline: '2027-05-31',
      costCents: 120050,
      environments: ['production'],
    });
    // Only the columns the user meant to change (here: none but the required ones).
    const file = ['name,kind,supplier,owner_email', 'Northwind Portal,saas,Contoso,avery@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.update);
    expect(plan.rows[0].action).toBe(IMPORT_ROW_ACTION.update);
    await commit(t, file, ON_DUPLICATE.update, plan.planHash);
    const after = await getApp(t.db, t.workspaceId, app.id);
    expect({description: after.description, backup: after.backupOwner?.id, renewal: after.renewalDate, cost: after.costCents, environments: after.environments}).toEqual({
      description: 'Customer portal',
      backup: blake.id,
      renewal: '2027-06-30',
      cost: 120050,
      environments: ['production'],
    });
  }, 30_000);

  it('re-importing the export into the same workspace works when an owner has since left', async () => {
    const casey = await createPerson(t.db, t.workspaceId, {name: 'Casey Gone', email: 'casey@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, vendor: 'Contoso', ownerId: casey.id});
    await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.inHouse, ownerId: averyId});
    await updatePerson(t.db, t.workspaceId, casey.id, {status: PERSON_STATUS.left, leftOn: '2026-10-01'});
    const exported = await exportAppsCsv(t.db, t.workspaceId);
    const skip = await planAppImport(t.db, t.workspaceId, exported, ON_DUPLICATE.skip);
    // Every row is already registered: "Skip it" should leave them all as they are.
    expect(skip.rows.map((row) => row.action)).toEqual([IMPORT_ROW_ACTION.skip, IMPORT_ROW_ACTION.skip]);
  }, 30_000);

  it('a row that is skipped does not add its owner to People', async () => {
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, vendor: 'Contoso', ownerId: averyId});
    const file = ['name,kind,supplier,owner_name,owner_email', 'Northwind Portal,saas,Contoso,Drew Stranger,drew@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.rows[0].action).toBe(IMPORT_ROW_ACTION.skip);
    await commit(t, file, ON_DUPLICATE.skip, plan.planHash);
    expect((await t.db.select().from(people)).map((person) => person.email)).toEqual(['avery@example.test']);
  }, 30_000);

  it('a row with more cells than the header is a validation error, not silently cut', async () => {
    // An unquoted comma in the description, as a hand-edited file often has.
    const file = ['name,kind,owner_email,description', 'Ledgerline,in_house,avery@example.test,Billing, invoices and refunds'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    if (plan.rows[0].action === IMPORT_ROW_ACTION.create) {
      await commit(t, file, ON_DUPLICATE.skip, plan.planHash);
      const [app] = await t.db.select().from(apps);
      expect(app.description).toBe('Billing, invoices and refunds');
    }
    expect(plan.rows[0].action).toBe(IMPORT_ROW_ACTION.error);
  }, 30_000);

  it('a file naming the same column twice is refused, not read from the first copy only', async () => {
    const file = ['name,kind,owner_email,description,description', 'Ledgerline,in_house,avery@example.test,,The real description'].join('\n');
    await expect(planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip)).rejects.toThrow(/column/i);
  });

  it('a row\'s line is its line in the file, also after an empty spreadsheet row', async () => {
    const file = ['name,kind,owner_email', 'Ledgerline,in_house,avery@example.test', ',,', 'Broken,spaceship,avery@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    const broken = plan.rows.find((row) => row.name === 'Broken');
    expect(broken?.line).toBe(4);
  });

  it('exported cells are what the register holds: the export of an app with an owner email is parsed back to the same email', async () => {
    // Sanity: owner emails are exported in full (used by the API scope test).
    await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.inHouse, ownerId: averyId});
    expect(column(await exportAppsCsv(t.db, t.workspaceId), 'owner_email')).toEqual(['avery@example.test']);
  });
});
