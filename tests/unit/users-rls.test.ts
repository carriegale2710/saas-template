import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Issue #39: users must not be able to rewrite public.users.email.
const read = (f: string) => readFileSync(path.resolve(__dirname, '../..', f), 'utf8');

const REVOKE = 'REVOKE UPDATE ON public.users FROM anon, authenticated;';
const GRANT =
  'GRANT UPDATE (is_deleted, deleted_at, reactivated_at, updated_at) ON public.users TO authenticated;';
const MIGRATION = 'supabase/scripts/setup/07-restrict-users-update-columns.sql';

const readSql = (file: string) =>
  read(file).replace(/\/\*[\s\S]*?\*\/|--[^\r\n]*/g, ' ');

const readEmailRepair = () => {
  const updates = readSql(MIGRATION).match(/\bUPDATE\s+public\.users\b[^;]*;/gi) ?? [];
  expect(updates).toHaveLength(1);
  return (updates[0] ?? '').replace(/\s+/g, ' ');
};

describe('public.users update restrictions', () => {
  for (const file of ['initial_supabase_table_schema.sql', MIGRATION]) {
    it(`${file} revokes table-wide UPDATE and grants only safe columns`, () => {
      const sql = readSql(file);
      expect(sql).toContain(REVOKE);
      expect(sql).toContain(GRANT);
      expect(sql.indexOf(REVOKE)).toBeLessThan(sql.indexOf(GRANT));

      const grants = sql.match(/GRANT UPDATE[^;]*ON public\.users[^;]*;/gi) ?? [];
      expect(grants).toEqual([GRANT]);
      expect(grants.join()).not.toMatch(/\b(email|id)\b/);
    });

    it(`${file} does not grant clients all privileges on public.users`, () => {
      const grants = readSql(file).matchAll(
        /\bGRANT\s+ALL(?:\s+PRIVILEGES)?\s+ON\s+([^;]+?)\s+TO\s+([^;]+);/gi
      );
      for (const [, targets = '', roles = ''] of grants) {
        if (/\bpublic\.users\b|\bALL\s+TABLES\s+IN\s+SCHEMA\s+public\b/i.test(targets)) {
          expect(roles).not.toMatch(/\b(?:anon|authenticated|PUBLIC)\b/i);
        }
      }
    });
  }

  it('migration restores each email from the auth account with the same user ID', () => {
    expect(readEmailRepair()).toMatch(
      /UPDATE public\.users AS u SET email\s*=\s*a\.email\b.* FROM auth\.users AS a WHERE a\.id\s*=\s*u\.id AND /i
    );
  });

  it('migration skips matching emails on reruns and repairs differences involving NULL', () => {
    // Ordinary inequality would miss differences when either email is NULL.
    expect(readEmailRepair()).toMatch(/\bAND u\.email IS DISTINCT FROM a\.email\s*;$/i);
  });

  it('migration refreshes updated_at in the same write that restores the email', () => {
    expect(readEmailRepair()).toMatch(
      /\bSET email\s*=\s*a\.email\s*,\s*updated_at\s*=\s*timezone\('utc'::text,\s*now\(\)\)\s+FROM\b/i
    );
  });

  it('client only updates columns the grant allows', () => {
    const src = read('contexts/AuthContext.tsx');
    const updates = src.match(/from\('users'\)\s*\.update\(\{([\s\S]*?)\}\)/g) ?? [];
    expect(updates.length).toBeGreaterThan(0);
    for (const u of updates) {
      const cols = [...u.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
      for (const col of cols) {
        expect(['is_deleted', 'deleted_at', 'reactivated_at', 'updated_at']).toContain(col);
      }
    }
  });
});
