import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Issue #39: users must not be able to rewrite public.users.email.
const read = (f: string) => readFileSync(path.resolve(__dirname, '../..', f), 'utf8');

const REVOKE = 'REVOKE UPDATE ON public.users FROM anon, authenticated;';
const GRANT =
  'GRANT UPDATE (is_deleted, deleted_at, reactivated_at, updated_at) ON public.users TO authenticated;';

describe('public.users update restrictions', () => {
  for (const file of [
    'initial_supabase_table_schema.sql',
    'supabase/scripts/setup/07-restrict-users-update-columns.sql',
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

  it('migration resets tampered emails from auth.users', () => {
    const sql = read('supabase/scripts/setup/07-restrict-users-update-columns.sql');
    expect(sql).toMatch(/UPDATE public\.users[\s\S]*SET email = a\.email[\s\S]*FROM auth\.users/);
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
