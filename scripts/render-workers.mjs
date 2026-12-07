import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKERS = [
  { name: 'notifications', path: '/api/notification-worker', secret: 'HOTEL_NOTIFICATION_WORKER_SECRET' },
  { name: 'hold-expiration', path: '/api/hold-expiration-worker', secret: 'HOTEL_HOLD_EXPIRY_WORKER_SECRET' },
];

export function workerCronConfig(env = process.env) {
  let origin;
  try {
    origin = new URL(env.HOTEL_WORKER_API_ORIGIN);
  } catch {
    return null;
  }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.port ||
      origin.pathname !== '/' || origin.search || origin.hash) return null;

  const secrets = {};
  for (const worker of WORKERS) {
    const secret = env[worker.secret];
    if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) return null;
    secrets[worker.name] = secret;
  }
  return { origin: origin.origin, secrets };
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function summary(name, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (name === 'notifications') {
    const processed = count(body.processed), accepted = count(body.accepted);
    const retried = count(body.retried), failed = count(body.failed);
    return processed === null || accepted === null || retried === null || failed === null
      ? null : { name, processed, accepted, retried, failed };
  }
  const processed = count(body.processed), batchLimit = count(body.batchLimit);
  return processed === null || batchLimit === null || processed > batchLimit
    ? null : { name, processed, batchLimit };
}

export async function runWorkerCron(env = process.env, request = fetch) {
  const config = workerCronConfig(env);
  if (!config) throw new Error('Worker cron is not configured');

  const results = await Promise.all(WORKERS.map(async worker => {
    try {
      const response = await request(config.origin + worker.path, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + config.secrets[worker.name],
          'Content-Type': 'application/json',
        },
        body: '{}',
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) return { name: worker.name, ok: false, status: response.status };
      const result = summary(worker.name, await response.json().catch(() => null));
      return result ? { ...result, ok: true } : { name: worker.name, ok: false, status: 'invalid_response' };
    } catch {
      return { name: worker.name, ok: false, status: 'unavailable' };
    }
  }));

  return { ok: results.every(result => result.ok), workers: results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await runWorkerCron();
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } catch {
    console.error('worker_cron_not_configured');
    process.exitCode = 1;
  }
}
