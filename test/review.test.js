// Features from the November 26 product review.
const test = require('node:test');
const assert = require('node:assert');
const { startApp, words, PASSWORD } = require('./helpers');
const { parseIsoDuration, parseRuntime, lookupVideo } = require('../src/lib/videoMeta');
const { looksHuman, formToken } = require('../src/lib/antispam');

const FILM = {
  title: 'Harbour Lights',
  video_url: 'https://vimeo.com/76979871',
  credit_role: ['Director', 'Cinematographer', 'Editor'],
};

async function signupWith(c, fields) {
  return c.post('/signup', {
    email: `${String(fields.username).toLowerCase()}@example.com`,
    first_name: 'Test',
    last_name: 'Person',
    status: 'Student',
    password: PASSWORD,
    age: 'yes',
    terms: 'yes',
    form_ts: await c.signupToken(),
    ...fields,
  });
}

test.describe('registration and profiles', () => {
  let ctx;
  test.before(async () => {
    ctx = await startApp();
  });
  test.after(() => ctx.close());

  test('first and last name are both required and make up the display name', async () => {
    const c = ctx.client();
    const missing = await signupWith(c, { username: 'nameless', last_name: '' });
    assert.strictEqual(missing.status, 422);
    assert.match(missing.text, /last name/);
    assert.strictEqual((await signupWith(c, { username: 'named_one', first_name: 'Sivan', last_name: 'Levi' })).status, 302);
    const user = await ctx.db.one("SELECT first_name, last_name, display_name FROM users WHERE username = 'named_one'");
    assert.deepStrictEqual(user, { first_name: 'Sivan', last_name: 'Levi', display_name: 'Sivan Levi' });
  });

  test('usernames keep their capitals, allow dots, and are unique regardless of case', async () => {
    const a = ctx.client();
    assert.strictEqual((await signupWith(a, { username: 'OmerCohen' })).status, 302);
    assert.strictEqual((await ctx.db.one("SELECT username FROM users WHERE lower(username) = 'omercohen'")).username, 'OmerCohen');
    assert.strictEqual((await signupWith(ctx.client(), { username: 'SIVAN.test' })).status, 302);

    const clash = await signupWith(ctx.client(), { username: 'omercohen', email: 'other@example.com' });
    assert.strictEqual(clash.status, 422);
    assert.match(clash.text, /already in use/);

    for (const bad of ['ab', '.dot', 'dot.', 'two..dots', 'has space', 'émile']) {
      assert.strictEqual((await signupWith(ctx.client(), { username: bad, email: `x${Math.random()}@example.com` })).status, 422, bad);
    }
    // Profiles, mentions and sign-in work in any case.
    assert.strictEqual((await a.get('/u/omercohen')).status, 200);
    assert.strictEqual((await ctx.client().login('OMERCOHEN')).status, 302);
  });

  test('bots are turned away: honeypot, missing token, or too fast', async () => {
    const c = ctx.client();
    assert.strictEqual((await signupWith(c, { username: 'bot_one', company: 'Acme' })).status, 422);
    assert.strictEqual((await signupWith(c, { username: 'bot_two', form_ts: 'nope' })).status, 422);
    const secret = 'test-secret';
    assert.strictEqual(looksHuman({ form_ts: formToken(secret) }, secret, 3), false, 'instant submit');
    assert.strictEqual(looksHuman({ form_ts: formToken(secret, Date.now() - 5000) }, secret, 3), true);
    assert.strictEqual(looksHuman({ form_ts: formToken('other', Date.now() - 5000) }, secret, 3), false, 'forged signature');
    assert.strictEqual(await ctx.db.one("SELECT 1 FROM users WHERE username LIKE 'bot_%'"), null);
  });

  test('institution is optional; affiliation and an "Other" craft are saved and shown', async () => {
    const c = ctx.client();
    await c.signup('school_sara', { display_name: 'Sara School' });
    const base = { first_name: 'Sara', last_name: 'School', status: 'Student' };
    assert.strictEqual((await c.post('/settings', { ...base, institution_id: '' })).status, 302, 'no institution is fine');

    const { id: sapir } = await ctx.db.one("SELECT id FROM institutions WHERE name LIKE 'Sapir%'");
    const noAffiliation = await c.post('/settings', { ...base, institution_id: String(sapir) });
    assert.strictEqual(noAffiliation.status, 422);
    assert.strictEqual(
      (await c.post('/settings', { ...base, institution_id: String(sapir), affiliation: 'student', crafts: ['Editor', 'Other'], craft_other: 'Drone operator' })).status,
      302,
    );
    const profile = await c.get('/u/school_sara');
    assert.match(profile.text, /Current Student · Sapir College/);
    assert.match(profile.text, /Unverified/);
    assert.match(profile.text, /Drone operator/);

    await c.post('/settings', { ...base, institution_id: 'other', institution_other: 'Night School of Cinema', affiliation: 'faculty' });
    assert.match((await c.get('/u/school_sara')).text, /Teaching \/ Faculty · Night School of Cinema/);
  });

  test('verification: request, admin approval, badge — and changing the affiliation removes it', async () => {
    const member = ctx.client();
    await member.signup('verify_vera', { display_name: 'Vera Verify' });
    const { id: famu } = await ctx.db.one("SELECT id FROM institutions WHERE name LIKE 'FAMU%'");
    const base = { first_name: 'Vera', last_name: 'Verify', status: 'Alumni' };
    await member.post('/settings', { ...base, institution_id: String(famu), affiliation: 'alumni' });

    const empty = await member.post('/settings/verification', {});
    assert.strictEqual(empty.status, 422);
    assert.strictEqual((await member.post('/settings/verification', { institutional_email: 'vera@famu.cz' })).status, 302);
    assert.strictEqual((await member.post('/settings/verification', { institutional_email: 'vera@famu.cz' })).status, 422, 'one at a time');

    const request = await ctx.db.one("SELECT id FROM verification_requests WHERE institutional_email = 'vera@famu.cz'");
    assert.strictEqual((await member.post(`/admin/verifications/${request.id}`, { action: 'approve' })).status, 404, 'members cannot approve');

    const admin = ctx.client();
    await admin.signup('admin_ada');
    await ctx.db.query("UPDATE users SET role = 'admin' WHERE username = 'admin_ada'");
    assert.match((await admin.get('/admin')).text, /vera@famu\.cz/);
    await admin.post(`/admin/verifications/${request.id}`, { action: 'approve' });

    assert.match((await member.get('/u/verify_vera')).text, /badge-verified/);
    assert.match((await member.get('/notifications')).text, /is now verified/);
    assert.ok(await ctx.db.one("SELECT 1 FROM audit_log WHERE action = 'verify'"));

    await member.post('/settings', { ...base, institution_id: 'other', institution_other: 'Somewhere Else', affiliation: 'alumni' });
    assert.doesNotMatch((await member.get('/u/verify_vera')).text, /badge-verified/);
  });
});

test.describe('film credits and runtime', () => {
  let ctx;
  test.before(async () => {
    ctx = await startApp();
  });
  test.after(() => ctx.close());

  test('member search shows full name, @username, school and verification — to members only', async () => {
    const c = ctx.client();
    assert.strictEqual((await c.get('/api/members?q=dan')).status, 401);
    await c.signup('dan_one', { display_name: 'Dan Cohen' });
    await ctx.db.query("UPDATE users SET school = 'Sapir College', affiliation = 'student', affiliation_verified_at = now() WHERE username = 'dan_one'");
    await ctx.client().signup('dan_two', { display_name: 'Dan Cohen' });
    const res = await c.get('/api/members?q=dan');
    const { members } = JSON.parse(res.text);
    assert.strictEqual(members.length, 2);
    const first = members.find((m) => m.username === 'dan_one');
    assert.deepStrictEqual(first, { username: 'dan_one', name: 'Dan Cohen', initials: 'DC', school: 'Sapir College', affiliation: 'Current Student', verified: true });
    assert.ok(!('email' in first));
  });

  test('declining a credit turns it into plain text, tells the uploader, and is not asked again', async () => {
    const owner = ctx.client();
    await owner.signup('owner_oz');
    const tagged = ctx.client();
    await tagged.signup('tagged_tal', { display_name: 'Tal Tagged' });
    const credits = { credit_person: ['Oz', 'Tal Tagged', 'Ed Itor'], credit_member: ['owner_oz', 'tagged_tal', ''] };
    const res = await owner.post('/films', { ...FILM, ...credits, runtime: '9:05', country: 'Czechia' });
    assert.strictEqual(res.status, 302);
    const filmId = Number(res.location.split('/').pop());

    const film = await ctx.db.one('SELECT runtime_seconds, country FROM films WHERE id = $1', [filmId]);
    assert.deepStrictEqual(film, { runtime_seconds: 545, country: 'Czechia' });
    const page = await tagged.get(`/films/${filmId}`);
    assert.match(page.text, /9:05/);
    assert.match(page.text, /Is that you\?/, 'the tagged member is prompted on the film page too');

    const credit = await ctx.db.one("SELECT id FROM credits WHERE status = 'pending'");
    await tagged.post(`/credits/${credit.id}/respond`, { answer: 'decline' });
    assert.match((await owner.get('/notifications')).text, /says they weren(&#39;|')t the Cinematographer/);
    assert.doesNotMatch((await owner.get(`/films/${filmId}`)).text, /href="\/u\/tagged_tal"/);

    // Saving the film again with Tal still tagged doesn't send another request.
    const before = (await ctx.db.one("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'credit_request'")).n;
    await owner.post(`/films/${filmId}`, { ...FILM, ...credits });
    assert.strictEqual((await ctx.db.one("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'credit_request'")).n, before);
    assert.strictEqual((await ctx.db.one('SELECT status FROM credits WHERE id = $1', [credit.id])).status, 'declined');
  });

  test('only the tagged member can answer a credit request', async () => {
    const credit = await ctx.db.one("SELECT id FROM credits WHERE status = 'declined'");
    const stranger = ctx.client();
    await stranger.signup('stranger_sam');
    assert.strictEqual((await stranger.post(`/credits/${credit.id}/respond`, { answer: 'confirm' })).status, 404);
  });

  test('runtime parsing and detection', async () => {
    assert.strictEqual(parseRuntime('12:34'), 754);
    assert.strictEqual(parseRuntime('1:02:03'), 3723);
    assert.strictEqual(parseRuntime('14'), 840);
    assert.strictEqual(parseRuntime(''), null);
    assert.ok(Number.isNaN(parseRuntime('12:75')));
    assert.strictEqual(parseIsoDuration('PT1H2M3S'), 3723);
    assert.strictEqual(parseIsoDuration('PT14M'), 840);
    assert.strictEqual(parseIsoDuration('nonsense'), null);

    const calls = [];
    const fakeFetch = async (url) => {
      calls.push(url);
      if (url.startsWith('https://vimeo.com/api/oembed.json')) return { ok: true, json: async () => ({ duration: 734, title: 'Vimeo short' }) };
      return { ok: true, json: async () => ({ items: [{ contentDetails: { duration: 'PT9M31S' }, snippet: { title: 'YT short' } }] }) };
    };
    assert.deepStrictEqual(await lookupVideo('https://vimeo.com/111111111', { fetchImpl: fakeFetch }), {
      provider: 'vimeo', id: '111111111', duration: 734, title: 'Vimeo short', source: 'vimeo',
    });
    const noKey = await lookupVideo('https://youtu.be/aqz-KE-bpKQ', { fetchImpl: fakeFetch });
    assert.strictEqual(noKey.duration, null, 'YouTube without a key falls back to the browser');
    assert.strictEqual(calls.length, 1);
    const withKey = await lookupVideo('https://www.youtube.com/watch?v=R6MlUcmOul8', { youtubeApiKey: 'k', fetchImpl: fakeFetch });
    assert.strictEqual(withKey.duration, 571);
    assert.strictEqual(await lookupVideo('https://example.com/video', { fetchImpl: fakeFetch }), null);
  });

  test('the film form allows YouTube’s player script; other pages do not', async () => {
    const c = ctx.client();
    await c.login('owner_oz');
    assert.match((await c.get('/films/new')).headers.get('content-security-policy'), /script-src 'self' https:\/\/www\.youtube\.com/);
    assert.doesNotMatch((await c.get('/films')).headers.get('content-security-policy'), /youtube\.com;|script-src 'self' https/);
  });

  test('the Inquire button stays off until the product decision is made', async () => {
    const viewer = ctx.client();
    await viewer.signup('viewer_vi');
    const { id } = await ctx.db.one('SELECT id FROM films LIMIT 1');
    assert.doesNotMatch((await viewer.get(`/films/${id}`)).text, />Inquire</);
    const flagged = await startApp({ features: { filmInquire: true, youtubeApiKey: '' } });
    try {
      const a = flagged.client();
      await a.signup('up_loader');
      const res = await a.post('/films', { ...FILM, credit_person: ['A', 'B', 'C'] });
      const b = flagged.client();
      await b.signup('fan_fay');
      const page = await b.get(res.location);
      assert.match(page.text, /href="\/messages\/up_loader\?film=\d+">Inquire/);
      const dm = await b.get(page.text.match(/href="(\/messages\/up_loader\?film=\d+)"/)[1]);
      assert.match(dm.text, /About this film/);
    } finally {
      await flagged.close();
    }
  });
});

test.describe('direct messages', () => {
  let ctx;
  let ana;
  let ben;
  let postId;
  test.before(async () => {
    ctx = await startApp();
    ana = ctx.client();
    await ana.signup('ana_dm', { display_name: 'Ana Dee' });
    ben = ctx.client();
    await ben.signup('ben_dm', { display_name: 'Ben Em' });
    await ana.post('/board', { kind: 'crew_call', title: 'Need a boom op', description: 'Two days', roles: 'Sound', country: 'Israel', city: 'Haifa' });
    postId = (await ctx.db.one("SELECT id FROM board_posts WHERE title = 'Need a boom op'")).id;
  });
  test.after(() => ctx.close());

  test('Send DM from a bulletin starts a conversation about that bulletin', async () => {
    const page = await ben.get(`/messages/ana_dm?post=${postId}`);
    assert.match(page.text, /About this bulletin/);
    assert.match(page.text, /I saw your bulletin “Need a boom op”/);
    const sent = await ben.post('/messages/ana_dm', { body: 'Hi! I have a boom kit.', post: String(postId) });
    assert.strictEqual(sent.status, 302);

    // Ana sees an unread badge, the conversation, and the bulletin it is about.
    assert.match((await ana.get('/')).text, /Messages<span class="nav-badge">1<\/span>/);
    const inbox = await ana.get('/messages');
    assert.match(inbox.text, /Ben Em/);
    const thread = await ana.get('/messages/ben_dm');
    assert.match(thread.text, /Hi! I have a boom kit\./);
    assert.match(thread.text, /class="message-context" href="\/board\/\d+"><span>Bulletin<\/span> Need a boom op/);
    assert.doesNotMatch((await ana.get('/')).text, /Messages<span class="nav-badge">/, 'reading clears the badge');
  });

  test('the open thread picks up new messages by polling', async () => {
    const last = await ctx.db.one('SELECT max(id) AS id FROM messages');
    await ana.post('/messages/ben_dm', { body: 'Great — are you free on the 12th?' });
    const fresh = await ben.get(`/messages/ana_dm/poll?after=${last.id}`);
    assert.match(fresh.text, /are you free on the 12th\?/);
    assert.doesNotMatch(fresh.text, /boom kit/);
    assert.doesNotMatch(fresh.text, /<html/);
  });

  test('message text is escaped', async () => {
    await ben.post('/messages/ana_dm', { body: '<img src=x onerror=alert(1)>' });
    const thread = await ana.get('/messages/ben_dm');
    assert.doesNotMatch(thread.text, /<img src=x/);
    assert.match(thread.text, /&lt;img src=x/);
  });

  test('outsiders cannot read or report someone else’s messages', async () => {
    const eve = ctx.client();
    await eve.signup('eve_dm');
    const msg = await ctx.db.one('SELECT id FROM messages ORDER BY id LIMIT 1');
    assert.strictEqual((await eve.get(`/report?type=message&id=${msg.id}`)).status, 404);
    assert.doesNotMatch((await eve.get('/messages')).text, /boom kit/);
    // A participant can report it.
    assert.strictEqual((await ana.get(`/report?type=message&id=${msg.id}`)).status, 200);
  });

  test('blocking stops messages in both directions', async () => {
    await ana.post('/u/ben_dm/block', { action: 'block' });
    const res = await ben.post('/messages/ana_dm', { body: 'hello?' });
    assert.strictEqual(res.status, 422);
    assert.match(res.text, /can(&#39;|')t message this member/);
    assert.strictEqual((await ana.post('/messages/ben_dm', { body: 'hello?' })).status, 422);
    await ana.post('/u/ben_dm/block', { action: 'unblock' });
  });

  test('you need a confirmed email to send, and cannot message yourself', async () => {
    const newbie = ctx.client();
    await newbie.signup('new_dm', { verify: false });
    assert.strictEqual((await newbie.post('/messages/ana_dm', { body: 'hi' })).status, 403);
    assert.strictEqual((await ana.get('/messages/ana_dm')).status, 404);
  });

  test('messages are rate limited', async () => {
    const limited = await startApp({ rateLimits: { messagesPerUser: [2, 3600] } });
    try {
      const a = limited.client();
      await a.signup('fast_fin');
      await limited.client().signup('slow_sue');
      assert.strictEqual((await a.post('/messages/slow_sue', { body: '1' })).status, 302);
      assert.strictEqual((await a.post('/messages/slow_sue', { body: '2' })).status, 302);
      assert.strictEqual((await a.post('/messages/slow_sue', { body: '3' })).status, 429);
    } finally {
      await limited.close();
    }
  });

  test('profiles have a Send DM button', async () => {
    assert.match((await ben.get('/u/ana_dm')).text, /href="\/messages\/ana_dm">Send DM/);
  });
});
