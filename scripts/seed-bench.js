/**
 * Seed dữ liệu cỡ vừa để đo hiệu năng (chỉ chạy với MongoDB local):
 *   MONGODB_URI=mongodb://127.0.0.1:27018/bench node scripts/seed-bench.js
 * Mặc định: 1.000 công ty, 10.000 việc làm, 3.000 người dùng, 5.000 hồ sơ ứng tuyển.
 */
const { seedDatabase } = require('./lib/seed');

seedDatabase(process.env.MONGODB_URI, {
  companies: Number(process.env.N_COMPANIES) || 1000,
  jobs: Number(process.env.N_JOBS) || 10000,
  users: Number(process.env.N_USERS) || 3000,
  resumes: Number(process.env.N_RESUMES) || 5000,
  reset: true,
  log: (m) => console.log(m),
})
  .then((summary) => console.log(JSON.stringify(summary)))
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
