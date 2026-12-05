import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Issue #39: users must not be able to rewrite public.users.email.
const read = (f: string) => readFileSync(path.resolve(__dirname, '../..', f), 'utf8');

const REVOKE = 'REVOKE UPDATE ON public.users FROM anon, authenticated;';
const GRANT =
  'GRANT UPDATE (is_deleted, deleted_at, reactivated_at, updated_at) ON public.users TO authenticated;';
const MIGRATION = 'supabase/scripts/setup/07-restrict-users-update-columns.sql';

describe('public.users update restrictions', () => {
  for (const file of [
    'initial_supabase_table_schema.sql',
    MIGRATION,
  ]) {
    it(`${file} revokes table-wide UPDATE and grants only safe columns`, () => {
      const sql = read(file);
      expect(sql).toContain(REVOKE);
      expect(sql).toContain(GRANT);
      expect(sql.indexOf(REVOKE)).toBeLessThan(sql.indexOf(GRANT));

      const grants = sql.match(/GRANT UPDATE[^;]*ON public\.users[^;]*;/gi) ?? [];
      expect(grants).toEqual([GRANT]);
      expect(grants.join()).not.toMatch(/\b(email|id)\b/);
    });
  }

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

describe('users email repair migration', () => {
  // Check the repair statement itself so an unrelated statement cannot satisfy these assertions.
  const repair = read(MIGRATION).match(/^[ \t]*UPDATE\s+public\.users\b[^;]*;/im)?.[0] ?? '';

  it('restores each email from the auth account with the same user ID', () => {
    expect(repair).toMatch(/\bSET\s+email\s*=\s*a\.email\b/i);
    expect(repair).toMatch(/\bFROM\s+auth\.users\s+AS\s+a\s+WHERE\s+a\.id\s*=\s*u\.id\b/i);
  });

  it('detects differences involving NULL and skips emails that already match on rerun', () => {
    expect(repair).toMatch(/\bAND\s+u\.email\s+IS\s+DISTINCT\s+FROM\s+a\.email\s*;$/i);
  });

  it('refreshes updated_at in the same update that repairs the email', () => {
    expect(repair).toMatch(/\bSET\s+email\s*=\s*a\.email\s*,\s*updated_at\s*=\s*timezone\(\s*'utc'::text\s*,\s*now\(\)\s*\)\s+FROM\b/i);
  });
});
