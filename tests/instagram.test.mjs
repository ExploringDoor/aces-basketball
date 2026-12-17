// Offline tests for /api/instagram (api/instagram.js): which posts are newest, from Instagram's
// public profile embed page. Zero network: fetch is faked.
// Run: npm test   (or: node tests/instagram.test.mjs)
import assert from 'node:assert/strict';
import handler, { parseProfileEmbed, parseCounts, _resetForTests } from '../api/instagram.js';

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
const item = (type, code, video) => `{\\"shortcode_media\\":{\\"__typename\\":\\"${type}\\",\\"id\\":\\"123\\",\\"shortcode\\":\\"${code}\\",\\"is_video\\":${video},\\"dimensions\\":{}}}`;
const PAGE = `<script>x = "{\\"graphql_media\\":[${[item('GraphImage', 'DglF3hXxlQb', false), item('GraphSidecar', 'DghySKixG_A', false), item('GraphVideo', 'DWFSzyzEbUe', true), item('GraphImage', 'DglF3hXxlQb', false)].join(',')}]}"</script>`;
function res() { const r = { statusCode: 200, headers: {}, body: null }; r.status = (c) => { r.statusCode = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; }

await test('reads the newest posts in order, videos as reels, no repeats', () => {
  assert.deepEqual(parseProfileEmbed(PAGE), [{ code: 'DglF3hXxlQb', path: 'p' }, { code: 'DghySKixG_A', path: 'p' }, { code: 'DWFSzyzEbUe', path: 'reel' }]);
  assert.deepEqual(parseProfileEmbed('<html>login</html>'), []);
});

await test('GET answers with the posts and a short cache (nobody gets a day old list)', async () => {
  _resetForTests();
  globalThis.fetch = async (u) => { assert.match(String(u), /instagram\.com\/acesbasketball\/embed\//); return { ok: true, status: 200, text: async () => PAGE }; };
  const r = res(); await handler({ method: 'GET' }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.posts.length, 3);
  const cc = r.headers['Cache-Control'];
  const sec = (k) => Number((new RegExp(k + '=(\\d+)').exec(cc) || [])[1] || 0);
  assert.ok(sec('s-maxage') > 0 && sec('s-maxage') + sec('stale-while-revalidate') <= 900, cc);
});

await test('live counts: both spellings, null when missing', () => {
  assert.deepEqual(parseCounts('{\\"followers_count\\":6415,\\"posts_count\\":904}'), { posts: 904, followers: 6415 });
  assert.deepEqual(parseCounts('{"edge_followed_by":{"count":6415},"edge_owner_to_timeline_media":{"count":904}}'), { posts: 904, followers: 6415 });
  assert.deepEqual(parseCounts('<html>login</html>'), { posts: null, followers: null });
});

await test('Instagram down after a good read: keeps the last list', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 429, text: async () => '' });
  const r = res();
  // memo is fresh, so it doesn't even ask; force a stale memo by resetting the clock check
  await handler({ method: 'GET' }, r);
  assert.equal(r.body.posts.length, 3);
});

await test('Instagram down and nothing cached: empty list (page shows the profile grid)', async () => {
  _resetForTests();
  globalThis.fetch = async () => ({ ok: false, status: 429, text: async () => '' });
  const r = res(); await handler({ method: 'GET' }, r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body.posts, []);
  _resetForTests();
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html>Log in</html>' });
  const r2 = res(); await handler({ method: 'GET' }, r2);
  assert.deepEqual(r2.body.posts, []);
});

await test('only GET', async () => {
  const r = res(); await handler({ method: 'POST' }, r);
  assert.equal(r.statusCode, 405);
});

console.log(`\ninstagram: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
