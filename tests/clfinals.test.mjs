// Offline tests: Central League finals texted to Adam (api/cl-finals.js). Zero network.
// Run: npm test   (or: node tests/clfinals.test.mjs)
import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret';
const { isoOf, leagueFinals, lineOf, textsFor, gameKey, run, twilioConfig, sendSms, inWindow } = await import('../api/cl-finals.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
const row = (Date, League, away, as, home, hs, Status = 'FINAL') => ({ Date, League, 'Away Team': away, 'Home Team': home, 'Away Score': as, 'Home Score': hs, Status, Time: '7:00 PM' });
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

await test('feed dates: 12/8/26 and 1/5/2027 become ISO, junk is null', () => {
  assert.equal(isoOf('12/8/26'), '2026-12-08');
  assert.equal(isoOf('1/5/2027'), '2027-01-05');
  assert.equal(isoOf('TBA'), null);
});

await test('only Central League FINALs from today or yesterday, with real scores', () => {
  const rows = [
    row('12/8/26', 'CAL', 'Haverford', '52', 'Ridley', '41'),
    row('12/7/26', 'CAL', 'Radnor', '65', 'Marple Newtown', '42'),
    row('12/6/26', 'CAL', 'Harriton', '59', 'Penncrest', '58'),          // two days ago: not texted
    row('12/8/26', 'PCL', 'Roman Catholic', '64', 'Conwell Egan', '56'),  // other league
    row('12/8/26', 'CAL', 'Springfield', '', 'Strath Haven', '', 'Upcoming'),
    row('12/8/26', 'CAL', 'Conestoga', 'x', 'Lower Merion', '55'),        // not a score
  ];
  const f = leagueFinals(rows, '2026-12-08');
  assert.deepEqual(f.map((g) => g.away), ['Haverford', 'Radnor']);
});

await test('the winner comes first, home or away', () => {
  assert.equal(lineOf({ away: 'Haverford', as: 52, home: 'Ridley', hs: 41 }), 'Haverford 52, Ridley 41');
  assert.equal(lineOf({ away: 'Conestoga', as: 50, home: 'Lower Merion', hs: 55 }), 'Lower Merion 55, Conestoga 50');
});

await test('one game one text; a busy night is split so every text fits in one 160 character SMS', () => {
  const one = textsFor([{ away: 'Haverford', as: 52, home: 'Ridley', hs: 41 }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].subject, 'Central League final');
  const six = [['Garnet Valley', 71, 'Upper Darby', 68], ['Haverford', 52, 'Ridley', 41], ['Springfield', 47, 'Strath Haven', 35],
    ['Radnor', 65, 'Marple Newtown', 42], ['Harriton', 59, 'Penncrest', 58], ['Conestoga', 50, 'Lower Merion', 55]]
    .map(([away, as, home, hs]) => ({ away, as, home, hs }));
  const t = textsFor(six);
  assert.ok(t.length >= 2, 'split');
  assert.ok(t.every((x) => x.sms.length <= 160), t.map((x) => x.sms.length).join(','));
  assert.equal(one[0].sms, 'Central League final: Haverford 52, Ridley 41');
  assert.ok(t[0].sms.startsWith('Central League finals\n'));
  assert.equal(t.flatMap((x) => x.games).length, 6, 'every game in exactly one text');
  assert.equal(t[0].subject, 'Central League finals');
});

await test('game keys are file safe and stable', () => {
  assert.equal(gameKey('2026-12-08', 'Marple Newtown', "St. Joe's"), '2026-12-08_marple-newtown_at_st-joe-s');
});

await test('strangers get 401; the cron does nothing outside Tuesday and Thursday 8 to 10 PM', async () => {
  const r1 = fakeRes();
  await run({ headers: {}, query: {} }, r1, new Date('2026-12-09T02:00:00Z'));
  assert.equal(r1.code, 401);
  const r2 = fakeRes();
  await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, r2, new Date('2026-12-09T09:00:00Z'));   // 4 AM Eastern
  assert.equal(r2.body.skipped, 'outside Tue/Thu 8-10 PM');
});

await test('no phone set: the cron sends nothing', async () => {
  delete process.env.CL_TEXT_TO;
  const r = fakeRes();
  await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, r, new Date('2026-12-09T01:00:00Z'));   // Tue 8 PM Eastern
  assert.equal(r.body.skipped, 'not configured');
});


await test('email: each new score sends the Final Scores email with every score so far, the new one marked, one thread', async () => {
  process.env.CL_EMAIL_TO = 'adam@example.com';
  const store = new Set(), mails = [];
  const feedAt = (rows) => async () => rows;
  const deps = (rows) => ({
    twilio: null, loadFeed: feedAt(rows), loadAcesGames: async () => [], emailConfigured: () => true,
    list: async () => ({ blobs: [...store].map((pathname) => ({ pathname })), hasMore: false }),
    put: async (k) => { store.add(k); }, del: async (ks) => { [].concat(ks).forEach((k) => store.delete(k)); },
    sendMail: async (m) => { mails.push(m); return true; },
  });
  const up = (away, home) => row('12/10/26', 'CAL', away, '', home, '', 'Upcoming');
  const night1 = [row('12/10/26', 'CAL', 'Haverford', '51', 'Garnet Valley', '55'), row('12/10/26', 'CAL', 'Ridley', '25', 'Lower Merion', '52'), up('Harriton', 'Marple Newtown')];
  const cron = { headers: { authorization: 'Bearer test-cron-secret' }, query: {} };
  const r1 = fakeRes();
  await run(cron, r1, new Date('2026-12-11T01:30:00Z'), deps(night1));   // Thu 8:30 PM Eastern
  assert.equal(r1.body.sent, 1, JSON.stringify(r1.body));
  assert.equal(mails.length, 1, 'two new scores, one email');
  const m1 = mails[0];
  assert.equal(m1.subject, 'Central League Final Scores, Thu Dec 10');
  assert.equal(m1.headers.References, '<cl-finals-2026-12-10@aceshoops.com>');
  assert.ok(m1.html.includes('ACES WIN') && m1.html.includes('Garnet Valley') && m1.html.includes('Score not in yet'));
  assert.ok(m1.text.includes('JUST IN: Lower Merion 52, Ridley 25; Garnet Valley 55, Haverford 51') || m1.text.includes('JUST IN: Garnet Valley 55, Haverford 51; Lower Merion 52, Ridley 25'), m1.text);
  assert.ok(m1.attachments.length > 2 && !m1.html.includes('/email-logos/'), 'logos ride inside');
  assert.ok(!/beyond the arc/i.test(m1.html + m1.text));
  // nothing new: nothing sent
  await run(cron, fakeRes(), new Date('2026-12-11T01:35:00Z'), deps(night1));
  assert.equal(mails.length, 1);
  // the last game posts: a new copy with all three, only it marked JUST IN, same subject and thread
  const night2 = night1.slice(0, 2).concat(row('12/10/26', 'CAL', 'Harriton', '71', 'Marple Newtown', '74'));
  await run(cron, fakeRes(), new Date('2026-12-11T01:40:00Z'), deps(night2));
  assert.equal(mails.length, 2);
  const m2 = mails[1];
  assert.equal(m2.subject, m1.subject);
  assert.equal(m2.headers.References, m1.headers.References);
  assert.ok(m2.text.includes('JUST IN: Marple Newtown 74, Harriton 71'), m2.text);
  assert.ok(!m2.text.includes('JUST IN: Lower Merion'), 'old scores are not marked new');
  assert.ok(!m2.html.includes('Score not in yet'));
  assert.equal((m2.html.match(/>JUST IN</g) || []).length, 2, 'the banner and the one card');
  // a failed send takes its markers back off so the next run tries again
  const store2 = new Set();
  const failing = { ...deps(night1), list: async () => ({ blobs: [...store2].map((pathname) => ({ pathname })), hasMore: false }), put: async (k) => { store2.add(k); }, del: async (ks) => { [].concat(ks).forEach((k) => store2.delete(k)); }, sendMail: async () => false };
  const r3 = fakeRes();
  await run(cron, r3, new Date('2026-12-11T01:30:00Z'), failing);
  assert.equal(r3.body.failed, 1);
  assert.equal(store2.size, 0);
  delete process.env.CL_EMAIL_TO;
});

await test('the window: Tue and Thu, 8:00 through 10:00 PM Eastern, standard and daylight time', () => {
  assert.equal(inWindow(new Date('2026-12-09T01:00:00Z')), true, 'Tue 12/8 8:00 PM EST');
  assert.equal(inWindow(new Date('2026-12-09T02:55:00Z')), true, 'Tue 9:55 PM');
  assert.equal(inWindow(new Date('2026-12-09T03:00:00Z')), true, 'Tue 10:00 PM');
  assert.equal(inWindow(new Date('2026-12-09T03:05:00Z')), false, 'Tue 10:05 PM');
  assert.equal(inWindow(new Date('2026-12-09T00:55:00Z')), false, 'Tue 7:55 PM');
  assert.equal(inWindow(new Date('2026-12-11T01:30:00Z')), true, 'Thu 12/10 8:30 PM');
  assert.equal(inWindow(new Date('2026-12-10T01:30:00Z')), false, 'Wed 8:30 PM');
  assert.equal(inWindow(new Date('2027-03-17T00:30:00Z')), true, 'Tue 3/16 8:30 PM EDT');
  assert.equal(inWindow(new Date('2027-03-17T02:30:00Z')), false, 'Tue 3/16 10:30 PM EDT');
});

await test('Twilio only counts as set up with the account, token, a sender and a +1 phone', () => {
  const base = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', TWILIO_MESSAGING_SERVICE_SID: 'MG1', CL_TEXT_PHONE: '+16105550100' };
  assert.ok(twilioConfig(base));
  assert.equal(twilioConfig({ ...base, TWILIO_AUTH_TOKEN: '' }), null);
  assert.equal(twilioConfig({ ...base, TWILIO_MESSAGING_SERVICE_SID: '' }), null);
  assert.ok(twilioConfig({ ...base, TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM: '+12405550100' }));
  assert.equal(twilioConfig({ ...base, CL_TEXT_PHONE: '610-555-0100' }), null);
});

await test('the SMS goes to Twilio through the messaging service, to the phone, with basic auth', async () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { calls.push({ url: String(url), opts }); return { ok: true, status: 201, json: async () => ({}) }; };
  try {
    const ok = await sendSms({ sid: 'AC1', token: 'tok', service: 'MG1', to: '+16105550100' }, 'Central League final: Haverford 52, Ridley 41');
    assert.equal(ok, true);
    assert.equal(calls[0].url, 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    assert.equal(calls[0].opts.headers.Authorization, 'Basic ' + Buffer.from('AC1:tok').toString('base64'));
    const body = new URLSearchParams(calls[0].opts.body);
    assert.equal(body.get('To'), '+16105550100');
    assert.equal(body.get('MessagingServiceSid'), 'MG1');
    assert.equal(body.get('From'), null);
    globalThis.fetch = async () => ({ ok: false, status: 400 });
    assert.equal(await sendSms({ sid: 'AC1', token: 'tok', from: '+12405550100', to: '+16105550100' }, 'x'), false);
  } finally { globalThis.fetch = real; }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
