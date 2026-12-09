import test from 'node:test';
import assert from 'node:assert/strict';
import { runWorkerCron, workerCronConfig } from '../scripts/render-workers.mjs';

const secretA = 'n'.repeat(48), secretB = 'h'.repeat(48);
const env = {
  HOTEL_WORKER_API_ORIGIN: 'https://hotel-os.example.invalid',
  HOTEL_NOTIFICATION_WORKER_TOKEN: secretA,
  HOTEL_HOLD_EXPIRY_WORKER_SECRET: secretB,
};

test('worker cron config requires HTTPS origin and both strong endpoint secrets', () => {
  assert.deepEqual(workerCronConfig(env), {
    origin: env.HOTEL_WORKER_API_ORIGIN,
    secrets: { notifications: secretA, 'hold-expiration': secretB },
  });
  assert.equal(workerCronConfig({ ...env, HOTEL_WORKER_API_ORIGIN: 'http://hotel.example.invalid' }), null);
  assert.equal(workerCronConfig({ ...env, HOTEL_WORKER_API_ORIGIN: 'https://user:pass@hotel.example.invalid' }), null);
  assert.equal(workerCronConfig({ ...env, HOTEL_NOTIFICATION_WORKER_TOKEN: 'short' }), null);
  assert.equal(workerCronConfig({ ...env, HOTEL_HOLD_EXPIRY_WORKER_SECRET: '' }), null);
});

test('worker cron calls both protected routes and returns only safe canonical summaries', async () => {
  const calls = [];
  const result = await runWorkerCron(env, async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/notification-worker')) return Response.json({ state: 'accepted' });
    return Response.json({ processed: 3, batchLimit: 100 });
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.workers, [
    { name: 'notifications', state: 'accepted', ok: true },
    { name: 'hold-expiration', processed: 3, batchLimit: 100, ok: true },
  ]);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.url), [
    'https://hotel-os.example.invalid/api/notification-worker',
    'https://hotel-os.example.invalid/api/hold-expiration-worker',
  ]);
  assert.ok(calls.every(call => call.options.method === 'POST' && call.options.redirect === 'manual'));
  assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + secretA);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer ' + secretB);
});

test('worker cron reports endpoint failures without exposing response bodies or credentials', async () => {
  const result = await runWorkerCron(env, async url => url.endsWith('/notification-worker')
    ? Response.json({ state: 'queued_or_already_sent' })
    : Response.json({ error: secretB, guest: 'private fixture' }, { status: 503 }));
  assert.equal(result.ok, false);
  assert.deepEqual(result.workers[1], { name: 'hold-expiration', ok: false, status: 503 });
  assert.doesNotMatch(JSON.stringify(result), /private fixture|hhhhhhhh/);
});

test('worker cron rejects malformed successes and unavailable endpoints', async () => {
  const malformed = await runWorkerCron(env, async () => Response.json({ processed: 'many' }));
  assert.equal(malformed.ok, false);
  assert.ok(malformed.workers.every(worker => worker.status === 'invalid_response'));

  const unavailable = await runWorkerCron(env, async () => { throw new Error('private network detail'); });
  assert.equal(unavailable.ok, false);
  assert.ok(unavailable.workers.every(worker => worker.status === 'unavailable'));
  assert.doesNotMatch(JSON.stringify(unavailable), /private network detail/);
});

test('Scheduler distinguishes waiting for configuration from a delivered notification',async()=>{
 const result=await runWorkerCron(env,async url=>url.endsWith('/notification-worker')?Response.json({state:'waiting_for_configuration'}):Response.json({processed:0,batchLimit:100}));
 assert.equal(result.ok,true);assert.deepEqual(result.workers[0],{name:'notifications',state:'waiting_for_configuration',ok:true});
});
