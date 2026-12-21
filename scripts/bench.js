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

  // BENCH_EXTRA=true (mặc định): thêm các trang ứng viên / HR / quản trị, tìm kiếm từ khoá, đăng nhập
  if (process.env.BENCH_EXTRA !== 'false') {
    const loginAs = async (u) => {
      const r = await json('POST', '/api/v1/auth/login', { username: u, password });
      const t = r.body?.data?.access_token;
      if (!t) throw new Error(`Đăng nhập ${u} thất bại (${r.status})`);
      return { Authorization: `Bearer ${t}` };
    };
    const hr = await loginAs(process.env.BENCH_HR_EMAIL || 'hr@gmail.com');
    const cand = await loginAs(process.env.BENCH_USER_EMAIL || 'user@gmail.com');
    const loginBody = JSON.stringify({ username: process.env.BENCH_USER_EMAIL || 'user@gmail.com', password });
    cases.push(
      ['GET /jobs?q=react (từ khoá)', { path: '/api/v1/jobs?current=1&pageSize=10&q=react' }],
      ['GET /jobs?q=xyz (không khớp)', { path: '/api/v1/jobs?current=1&pageSize=10&q=khongcoviecnay' }],
      ['GET /jobs?q=Rikkeisoft 77 (từ hiếm)', { path: `/api/v1/jobs?current=1&pageSize=10&q=${enc('Rikkeisoft 77')}` }],
      ['GET /jobs?q=Rikkei (một phần từ)', { path: '/api/v1/jobs?current=1&pageSize=10&q=Rikkei' }],
      ['POST /jobs/search (từ hiếm)', { method: 'POST', path: '/api/v1/jobs/search', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ search: 'Rikkeisoft 77' }) }],
      ['GET /jobs?skills=REACT.JS', { path: `/api/v1/jobs?current=1&pageSize=10&skills=${enc('REACT.JS')}` }],
      ['GET /jobs sort lương', { path: '/api/v1/jobs?current=1&pageSize=10&sort=-salary' }],
      ['GET /jobs/suggest?q=dev', { path: '/api/v1/jobs/suggest?q=dev' }],
      ['GET /jobs/:id/similar', { path: `/api/v1/jobs/${jobId}/similar` }],
      ['POST /auth/login', { method: 'POST', path: '/api/v1/auth/login', headers: { 'content-type': 'application/json' }, body: loginBody }],
      ['GET /management (admin)', { path: '/api/v1/management', headers: auth }],
      ['GET /management (HR)', { path: '/api/v1/management', headers: hr }],
      ['GET /jobs (HR)', { path: '/api/v1/jobs?current=1&pageSize=10', headers: hr }],
      ['GET /resumes (HR)', { path: '/api/v1/resumes?current=1&pageSize=10&populate=jobId', headers: hr }],
      ['GET /resumes (admin, populate)', { path: '/api/v1/resumes?current=1&pageSize=10&populate=companyId,jobId', headers: auth }],
      ['GET /users (admin, trang 100)', { path: '/api/v1/users?current=100&pageSize=10&populate=role', headers: auth }],
      ['GET /permissions (500)', { path: '/api/v1/permissions?current=1&pageSize=500', headers: auth }],
      ['GET /roles', { path: '/api/v1/roles?current=1&pageSize=10', headers: auth }],
      ['GET /subscribers (admin)', { path: '/api/v1/subscribers?current=1&pageSize=10', headers: auth }],
      ['GET /users/profile', { path: '/api/v1/users/profile', headers: cand }],
      ['GET /users/saved-jobs', { path: '/api/v1/users/saved-jobs', headers: cand }],
      ['GET /resumes/by-user', { path: '/api/v1/resumes/by-user?current=1&pageSize=10', headers: cand }],
    );
  }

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
