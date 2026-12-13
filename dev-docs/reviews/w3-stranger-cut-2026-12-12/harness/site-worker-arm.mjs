#!/usr/bin/env node
// BOS-005 brief 1 on workerd: the stranger's `recipe-comments` project deployed `--local`, driven with the packed
// @nodegx/client. Invented accounts. The admin credential only makes the approver's account.
//   node site-worker-arm.mjs <deployment folder>
import { randomBytes } from 'node:crypto';
import { check, createClient, deployment, done, expect, memorySession, refused } from './arm.mjs';
const { base, admin } = deployment(process.argv[2]);
const run = randomBytes(3).toString('hex');
const mk = () => createClient({ url: base, session: memorySession() });
const ada = mk(), mal = mk(), owner = mk(), visitor = mk();
const good = `Lovely with basil ${run}`, bad = `Buy cheap pills ${run}`;

await check('GET /health answers, on durable-object sqlite', async () => { const j = await (await fetch(`${base}/health`)).json(); return expect(j.ok && j.persistence.engine === 'durable-object-sqlite', j.persistence.engine); });
await check('GET /_admin is the back office (HTML)', async () => { const r = await fetch(`${base}/_admin`); return expect(r.status === 200 && (r.headers.get('content-type') || '').includes('text/html'), `${r.status}`); });
await check('an email link is asked for (what a Worker with no email set up says)', async () => {
  try { await visitor.auth.requestMagicLink(`reader-${run}@example.com`); return 'accepted'; } catch (e) { return `refused in words: ${e.status} ${e.message}`.slice(0, 150); }
});
await check('two readers sign up', async () => {
  await ada.auth.signUp({ username: `ada-${run}`, password: 'ada-pass-1234', email: `ada-${run}@example.com` });
  await mal.auth.signUp({ username: `mal-${run}`, password: 'mal-pass-1234', email: `mal-${run}@example.com` });
  return `${ada.auth.user?.username}, ${mal.auth.user?.username}`;
});
await check('a signed-out visitor cannot post', async () => { const e = await refused(visitor.functions.call('post-comment', { post: 'tomato-soup', name: 'x', body: 'by hand' })); return expect(e.status === 401 || e.status === 403, `${e.status}`); });
let w1, w2;
await check('a reader posts: the answer says it waits on a person', async () => {
  w1 = await ada.functions.call('post-comment', { post: 'tomato-soup', name: 'Ada', body: good });
  w2 = await mal.functions.call('post-comment', { post: 'tomato-soup', name: 'Mal', body: bad });
  return expect(JSON.stringify(w1).includes('wait') || w1 == null || w1?.waiting, JSON.stringify(w1).slice(0, 120));
});
await check('an empty comment is refused in the person\'s words', async () => { const e = await refused(ada.functions.call('post-comment', { post: 'tomato-soup', name: 'Ada', body: '   ' })); return expect(/comment/i.test(e.message) && !/Step "/.test(e.message), e.message); });
await check('the public list does not show a waiting comment', async () => { const a = await visitor.functions.call('list-comments', { post: 'tomato-soup' }); return expect(!JSON.stringify(a).includes(run), `${a.comments.length} shown`); });
await check('a reader cannot write a comment straight into the table, approved', async () => { const e = await refused(ada.records('Comment').create({ post: 'tomato-soup', body: 'by hand', status: 'approved' })); return expect(e.status === 403, `${e.status}`); });
await check('a reader cannot list the waiting comments', async () => { const e = await refused(ada.records('Comment').find({})); return expect(e.status === 403, `${e.status}`); });
await check('a reader sees no proposal and cannot decide one', async () => {
  const mine = await ada.proposals.list();
  const all = await admin('GET', '/proposals?status=waiting');
  const e = await refused(ada.proposals.approve(all.proposals[0].id));
  return expect(mine.length === 0 && e.status === 403, `${mine.length} listed; approve ${e.status} ${e.message}`);
});
await check('the owner, in the approver role, signs in with their own account', async () => {
  const made = await admin('POST', '/admin/users', { username: `owner-${run}`, password: 'owner-pass-1234', email: `owner-${run}@example.com`, roles: ['approver'] });
  await owner.auth.logIn(`owner-${run}`, 'owner-pass-1234');
  return expect(owner.auth.user?.id === made.objectId, 'signed in');
});
let waiting = [];
await check('the owner sees both comments waiting, with the text and who wrote it', async () => {
  waiting = (await owner.proposals.list()).filter((p) => JSON.stringify(p.values).includes(run));
  return expect(waiting.length === 2 && waiting.every((p) => p.values.comment && p.values.email), waiting.map((p) => p.title).join(' | '));
});
await check('the owner fixes a word and approves one, rejects the other', async () => {
  const g = waiting.find((p) => p.values.comment === good), b = waiting.find((p) => p.values.comment === bad);
  const a = await owner.proposals.edit(g.id, { comment: `${good}!` }, { note: 'typo' });
  const r = await owner.proposals.reject(b.id, { note: 'spam' });
  return expect(a.proposal.status === 'approved' && r.proposal.status === 'rejected' && a.run?.status !== 'failed' && r.run?.status !== 'failed', `${a.proposal.status} (${a.run?.status}), ${r.proposal.status} (${r.run?.status})`);
});
await check('the approved comment shows to a visitor, with the owner\'s wording; the rejected one never', async () => {
  const a = await visitor.functions.call('list-comments', { post: 'tomato-soup' });
  const mine = a.comments.filter((c) => c.body.includes(run));
  return expect(mine.length === 1 && mine[0].body === `${good}!` && mine[0].authorName === 'Ada', JSON.stringify(mine.map((c) => c.body)));
});
await check('what a visitor is sent names no email address', async () => { const a = await visitor.functions.call('list-comments', { post: 'tomato-soup' }); return expect(!/@example\.com/.test(JSON.stringify(a)), Object.keys(a.comments[0] ?? {}).join(',')); });
await check('deciding it a second time is refused (409)', async () => { const e = await refused(owner.proposals.approve(waiting.find((p) => p.values.comment === good).id)); return expect(e.status === 409, `${e.status} ${e.message}`); });
done(base);
