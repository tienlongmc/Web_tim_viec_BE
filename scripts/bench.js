/**
 * Đo thời gian phản hồi (p50/p95) từng endpoint bằng autocannon. Chỉ dùng với server LOCAL.
 *   BENCH_URL=http://127.0.0.1:8000 node scripts/bench.js [nhãn]
 * Tuỳ chọn: BENCH_CONNECTIONS (mặc định 10), BENCH_DURATION giây (mặc định 8),
 *           BENCH_EMAIL / BENCH_PASSWORD (mặc định admin@gmail.com / 123456), BENCH_OUT (file JSON kết quả).
 */
const autocannon = require('autocannon');
const fs = require('fs');

const BASE = (process.env.BENCH_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const host = new URL(BASE).hostname;
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.error('Chỉ đo server local (127.0.0.1/localhost).');
  process.exit(1);
}
const CONNECTIONS = Number(process.env.BENCH_CONNECTIONS) || 10;
const DURATION = Number(process.env.BENCH_DURATION) || 8;
const LABEL = process.argv[2] || 'run';

async function json(method, path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function percentile(sorted, p) {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}

function run(name, opts) {
  return new Promise((resolve, reject) => {
    const times = [];
    const statuses = {};
    const inst = autocannon(
      { url: BASE + opts.path, method: opts.method || 'GET', connections: CONNECTIONS, duration: DURATION, headers: opts.headers, body: opts.body },
      (err, res) => {
        if (err) return reject(err);
        times.sort((a, b) => a - b);
        resolve({
          name,
          requests: times.length,
          rps: Math.round(res.requests.average),
          p50: Math.round(percentile(times, 50)),
          p95: Math.round(percentile(times, 95)),
          p99: Math.round(percentile(times, 99)),
          statuses,
          avgBytes: Math.round(res.throughput.average / Math.max(1, res.requests.average)),
        });
      },
    );
    inst.on('response', (_c, status, _b, ms) => {
      times.push(ms);
      statuses[status] = (statuses[status] || 0) + 1;
    });
  });
}

(async () => {
  const email = process.env.BENCH_EMAIL || 'admin@gmail.com';
  const password = process.env.BENCH_PASSWORD || '123456';
  const login = await json('POST', '/api/v1/auth/login', { username: email, password });
  const token = login.body?.data?.access_token;
  if (!token) throw new Error(`Đăng nhập thất bại (${login.status})`);
  const auth = { Authorization: `Bearer ${token}` };

  const jobs = await json('GET', '/api/v1/jobs?current=1&pageSize=10');
  const jobId = jobs.body.data.result[0]._id;
  const companies = await json('GET', '/api/v1/companies?current=1&pageSize=10');
  const companyId = companies.body.data.result[0]._id;
  const enc = encodeURIComponent;

  const cases = [
    ['GET /jobs (trang chủ, 10 việc mới)', { path: '/api/v1/jobs?current=1&pageSize=10&sort=-updatedAt' }],
    ['GET /jobs trang 50', { path: '/api/v1/jobs?current=50&pageSize=10' }],
    ['GET /jobs lọc tên', { path: `/api/v1/jobs?current=1&pageSize=10&name=${enc('/developer/i')}` }],
    ['GET /jobs lọc địa điểm + lương', { path: '/api/v1/jobs?current=1&pageSize=10&location=HANOI&salary>=15000000' }],
    ['GET /jobs/:id', { path: `/api/v1/jobs/${jobId}` }],
    ['POST /jobs/search (kỹ năng + địa điểm)', { method: 'POST', path: '/api/v1/jobs/search', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skills: ['REACT.JS'], location: ['HANOI'] }) }],
    ['GET /companies', { path: '/api/v1/companies?current=1&pageSize=10' }],
    ['GET /companies/:id', { path: `/api/v1/companies/${companyId}` }],
    ['GET /jobs (admin, có token)', { path: '/api/v1/jobs?current=1&pageSize=10', headers: auth }],
    ['GET /users (admin)', { path: '/api/v1/users?current=1&pageSize=10', headers: auth }],
    ['GET /resumes (admin)', { path: '/api/v1/resumes?current=1&pageSize=10', headers: auth }],
    ['GET /auth/account', { path: '/api/v1/auth/account', headers: auth }],
  ];

  const results = [];
  for (const [name, opts] of cases) {
    const r = await run(name, opts);
    results.push(r);
    console.log(`${name.padEnd(42)} p50=${String(r.p50).padStart(5)}ms p95=${String(r.p95).padStart(5)}ms rps=${r.rps} ${JSON.stringify(r.statuses)}`);
  }
  const out = process.env.BENCH_OUT || `.local/bench-${LABEL}.json`;
  fs.mkdirSync(require('path').dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ label: LABEL, connections: CONNECTIONS, duration: DURATION, results }, null, 2));
  console.log(`Đã ghi ${out}`);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
