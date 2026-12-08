// Stand-in for src/lib/supabase under node:test: no database, no service-role key.
export const hasServiceRole = false;
export const supabaseConfigured = false;
export const environmentName = 'test';
export async function sb() {
  throw new Error('no database in unit tests');
}
export async function rpc() {
  throw new Error('no database in unit tests');
}
export async function countRows() {
  return 0;
}
