import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runMigrations, query, closeDatabase } from '../src/db';

describe('database migrations', () => {
  let dir: string;
  const add = (name: string, sql: string) => fs.writeFileSync(path.join(dir, name), sql);
  const tidy = async () => {
    await query('DROP TABLE IF EXISTS mig_a, mig_b');
    await query("DELETE FROM schema_migrations WHERE name LIKE '9%'");
  };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-'));
    await runMigrations();
    await tidy();
  });
  afterAll(async () => {
    await tidy();
    fs.rmSync(dir, { recursive: true });
    await closeDatabase();
  });

  it('adopts a database that already has the tables, as the live one does', async () => {
    await query('DROP TABLE schema_migrations');
    expect(await runMigrations()).toContain('0001_initial.sql');
    expect(await runMigrations()).toEqual([]);
  });

  it('applies each file once, in order, even when started twice at once', async () => {
    add('9002_b.sql', 'CREATE TABLE mig_b AS SELECT * FROM mig_a');
    add('9001_a.sql', 'CREATE TABLE mig_a (id INT)');
    const runs = await Promise.all([runMigrations(dir), runMigrations(dir)]);
    expect(runs.flat()).toEqual(['9001_a.sql', '9002_b.sql']);
  });

  it('keeps nothing from a run that fails', async () => {
    add('9003_ok.sql', 'ALTER TABLE mig_a ADD COLUMN extra INT');
    add('9004_bad.sql', 'SELECT * FROM no_such_table');
    await expect(runMigrations(dir)).rejects.toThrow('9004_bad.sql');
    await expect(query('SELECT extra FROM mig_a')).rejects.toThrow();
    fs.unlinkSync(path.join(dir, '9004_bad.sql'));
    expect(await runMigrations(dir)).toEqual(['9003_ok.sql']);
  });
});
