/**
 * Tạo dữ liệu mẫu cho môi trường LOCAL (chạy thử, test tích hợp với FE, đo hiệu năng).
 * KHÔNG dùng cho production: hàm sẽ từ chối nếu URI trỏ tới MongoDB Atlas / máy khác localhost.
 *
 * Tài khoản mẫu (mật khẩu mặc định 123456, đổi bằng SEED_PASSWORD):
 *   admin@gmail.com  - SUPER_ADMIN (toàn quyền)
 *   hr@gmail.com     - HR, gắn với công ty đầu tiên, có quyền quản lý job / hồ sơ / công ty của mình
 *   user@gmail.com   - NORMAL_USER (ứng viên)
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const SKILLS = ['REACT.JS', 'REACT NATIVE', 'VUE.JS', 'ANGULAR', 'NEST.JS', 'TYPESCRIPT', 'JAVA', 'FRONTEND', 'BACKEND', 'FULLSTACK'];
const LOCATIONS = ['HANOI', 'HOCHIMINH', 'DANANG', 'OTHER'];
const LEVELS = ['INTERN', 'FRESHER', 'JUNIOR', 'MIDDLE', 'SENIOR'];
const WORK_TYPES = ['FULL_TIME', 'PART_TIME', 'REMOTE', 'INTERN', 'FREELANCE'];
const CATEGORIES = ['IT phần mềm', 'Kinh doanh', 'Marketing', 'Kế toán', 'Thiết kế', 'Nhân sự'];
const TITLES = ['Lập trình viên', 'Kỹ sư phần mềm', 'Chuyên viên', 'Trưởng nhóm', 'Thực tập sinh', 'Kiến trúc sư giải pháp'];
const COMPANY_NAMES = ['FPT Software', 'Viettel Solutions', 'VNG', 'Tiki', 'Shopee Việt Nam', 'MoMo', 'VNPay', 'Sendo', 'Haravan', 'KMS Technology', 'NashTech', 'TMA Solutions', 'Rikkeisoft', 'CMC Global', 'Sun Asterisk'];

// Logo mẫu có sẵn trong repo (public/images/company)
const LOGOS = [
  'google-1686574998397.png', 'apple-1686574900663.jpg', 'amzon-1686574798358.jpg', 'shopee-1686575294231.png',
  'tiki-1686575455267.jpg', 'lazada-1686575062887.png', 'netflix-1686706116042.png', 'tiktok-1686575523674.jpg',
];

const DAY = 24 * 3600 * 1000;

/** Bộ sinh số ngẫu nhiên có hạt giống để dữ liệu seed lặp lại được. */
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slugify(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Danh sách permission khớp với cấu hình ALL_PERMISSIONS của FE. */
function buildPermissions() {
  const modules = {
    COMPANIES: 'companies',
    JOBS: 'jobs',
    RESUMES: 'resumes',
    USERS: 'users',
    ROLES: 'roles',
    PERMISSIONS: 'permissions',
    SUBSCRIBERS: 'subscribers',
  };
  const out = [];
  for (const [module, path] of Object.entries(modules)) {
    out.push(
      { name: `Get ${path} with paginate`, method: 'GET', apiPath: `/api/v1/${path}`, module },
      { name: `Create ${path}`, method: 'POST', apiPath: `/api/v1/${path}`, module },
      { name: `Get ${path} by id`, method: 'GET', apiPath: `/api/v1/${path}/:id`, module },
      { name: `Update ${path}`, method: 'PATCH', apiPath: `/api/v1/${path}/:id`, module },
      { name: `Delete ${path}`, method: 'DELETE', apiPath: `/api/v1/${path}/:id`, module },
    );
  }
  out.push(
    { name: 'Upload file', method: 'POST', apiPath: '/api/v1/files/upload', module: 'FILES' },
    { name: 'Send job digest email', method: 'GET', apiPath: '/api/v1/mail', module: 'MAIL' },
  );
  const now = new Date();
  return out.map((p) => ({ _id: new mongoose.Types.ObjectId(), ...p, isDeleted: false, createdAt: now, updatedAt: now }));
}

function assertLocalUri(uri) {
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  let host = '';
  try {
    host = new URL(uri).hostname;
  } catch {
    throw new Error('MONGODB_URI không hợp lệ');
  }
  if (uri.startsWith('mongodb+srv') || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`Từ chối seed: ${host} không phải MongoDB local. Seed chỉ dành cho máy phát triển.`);
  }
}

/**
 * @param {string} uri MongoDB local
 * @param {{companies?:number, jobs?:number, users?:number, resumes?:number, password?:string, reset?:boolean, log?:(m:string)=>void}} opts
 */
async function seedDatabase(uri, opts = {}) {
  assertLocalUri(uri);
  const nCompanies = opts.companies ?? 60;
  const nJobs = opts.jobs ?? 600;
  const nUsers = opts.users ?? 50;
  const nResumes = opts.resumes ?? 200;
  const log = opts.log ?? (() => undefined);
  const rand = makeRandom(20261219);
  const rnd = (n) => Math.floor(rand() * n);
  const pick = (arr) => arr[rnd(arr.length)];
  const pickN = (arr, n) => [...new Set(Array.from({ length: n }, () => pick(arr)))];

  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    const db = conn.db;
    const existing = await db.collection('users').countDocuments();
    if (existing > 0 && !opts.reset) {
      log(`DB đã có ${existing} user, bỏ qua seed (đặt reset=true để tạo lại).`);
      return { skipped: true };
    }
    for (const c of ['companies', 'jobs', 'users', 'resumes', 'roles', 'permissions', 'subscribers']) {
      await db.collection(c).deleteMany({});
    }

    // ----- permissions + roles -----
    const perms = buildPermissions();
    await db.collection('permissions').insertMany(perms);
    const idOf = (method, apiPath) => perms.find((p) => p.method === method && p.apiPath === apiPath)._id;
    const now = new Date();
    const roleAdmin = { _id: new mongoose.Types.ObjectId(), name: 'SUPER_ADMIN', description: 'Quản trị, toàn quyền', isActive: true, permissions: perms.map((p) => p._id), isDeleted: false, createdAt: now, updatedAt: now };
    const roleUser = { _id: new mongoose.Types.ObjectId(), name: 'NORMAL_USER', description: 'Ứng viên', isActive: true, permissions: [], isDeleted: false, createdAt: now, updatedAt: now };
    const roleHr = {
      _id: new mongoose.Types.ObjectId(),
      name: 'HR',
      description: 'Nhà tuyển dụng: quản lý job, hồ sơ ứng tuyển và công ty của mình',
      isActive: true,
      permissions: [
        idOf('GET', '/api/v1/jobs'), idOf('POST', '/api/v1/jobs'), idOf('PATCH', '/api/v1/jobs/:id'), idOf('DELETE', '/api/v1/jobs/:id'),
        idOf('GET', '/api/v1/resumes'), idOf('GET', '/api/v1/resumes/:id'), idOf('PATCH', '/api/v1/resumes/:id'), idOf('DELETE', '/api/v1/resumes/:id'),
        idOf('GET', '/api/v1/companies'), idOf('PATCH', '/api/v1/companies/:id'),
        idOf('POST', '/api/v1/files/upload'),
      ],
      isDeleted: false, createdAt: now, updatedAt: now,
    };
    await db.collection('roles').insertMany([roleAdmin, roleUser, roleHr]);

    // ----- companies -----
    const longText = (title) => `<h3>${title}</h3><p>${'Môi trường làm việc chuyên nghiệp, đội ngũ trẻ, nhiều cơ hội phát triển. '.repeat(12)}</p>`;
    const companies = Array.from({ length: nCompanies }, (_, i) => {
      const base = COMPANY_NAMES[i % COMPANY_NAMES.length];
      const name = i < COMPANY_NAMES.length ? base : `${base} ${Math.floor(i / COMPANY_NAMES.length) + 1}`;
      const at = new Date(Date.now() - rnd(365) * DAY);
      return {
        _id: new mongoose.Types.ObjectId(),
        name,
        address: `${1 + rnd(300)} Nguyễn Trãi, ${pick(['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng'])}`,
        description: longText(`Giới thiệu ${name}`),
        logo: LOGOS[i % LOGOS.length],
        isDeleted: false,
        createdAt: at,
        updatedAt: new Date(at.getTime() + rnd(30) * DAY),
      };
    });
    if (companies.length) await db.collection('companies').insertMany(companies);

    // ----- jobs -----
    const jobs = [];
    for (let i = 0; i < nJobs; i++) {
      // 3 job đầu thuộc công ty của HR mẫu để test màn hình nhà tuyển dụng
      const c = i < 3 ? companies[0] : pick(companies);
      const created = Date.now() - rnd(120) * DAY;
      const salaryMin = (8 + rnd(40)) * 1000000;
      const negotiable = rand() < 0.15;
      const skills = pickN(SKILLS, 1 + rnd(3));
      const name = `${pick(TITLES)} ${skills[0]}${i % 7 === 0 ? ' (Senior)' : ''}`;
      // ~12% job đã hết hạn, ~8% đang tắt: khách không được thấy
      const expired = rand() < 0.12;
      const endDate = expired ? new Date(Date.now() - (1 + rnd(30)) * DAY) : new Date(Date.now() + (5 + rnd(90)) * DAY);
      jobs.push({
        _id: new mongoose.Types.ObjectId(),
        name,
        slug: slugify(name),
        skills,
        company: { _id: c._id.toString(), name: c.name, logo: c.logo },
        location: pick(LOCATIONS),
        salary: salaryMin,
        salaryMin,
        salaryMax: salaryMin + (2 + rnd(15)) * 1000000,
        salaryNegotiable: negotiable,
        experience: rnd(7),
        workType: pick(WORK_TYPES),
        category: pick(CATEGORIES),
        quantity: 1 + rnd(10),
        level: pick(LEVELS),
        description: longText('Mô tả công việc'),
        requirements: `<ul><li>Tối thiểu ${rnd(5)} năm kinh nghiệm ${skills[0]}</li><li>Làm việc nhóm tốt</li></ul>`,
        benefits: '<ul><li>Lương tháng 13</li><li>Bảo hiểm sức khoẻ</li><li>Làm việc hybrid</li></ul>',
        startDate: new Date(created),
        endDate,
        isActive: rand() >= 0.08,
        isDeleted: false,
        createdAt: new Date(created),
        updatedAt: new Date(created + rnd(10) * DAY),
      });
    }
    for (let i = 0; i < jobs.length; i += 2000) await db.collection('jobs').insertMany(jobs.slice(i, i + 2000));

    // ----- users -----
    const password = await bcrypt.hash(opts.password || process.env.SEED_PASSWORD || '123456', 10);
    const mkUser = (o) => ({ _id: new mongoose.Types.ObjectId(), password, isActive: true, connected: [], isDeleted: false, createdAt: now, updatedAt: now, ...o });
    const admin = mkUser({ name: 'Quản trị viên', email: 'admin@gmail.com', role: roleAdmin._id, age: 30, gender: 'MALE', address: 'Hà Nội' });
    const hr = mkUser({
      name: 'Nhà tuyển dụng', email: 'hr@gmail.com', role: roleHr._id, age: 28, gender: 'FEMALE', address: 'Hà Nội',
      company: companies[0] ? { _id: companies[0]._id.toString(), name: companies[0].name } : undefined,
    });
    const candidate = mkUser({
      name: 'Ứng viên mẫu', email: 'user@gmail.com', role: roleUser._id, age: 24, gender: 'MALE', address: 'TP. Hồ Chí Minh',
      phone: '0900000000', skills: ['REACT.JS', 'TYPESCRIPT'], experience: '2 năm làm frontend', education: 'Đại học Công nghệ', expectedSalary: 20000000,
    });
    const users = [admin, hr, candidate];
    for (let i = 0; i < nUsers; i++) {
      users.push(mkUser({ name: `Ứng viên ${i + 1}`, email: `user${i + 1}@gmail.com`, role: roleUser._id, age: 20 + rnd(20), gender: pick(['MALE', 'FEMALE']), address: pick(['Hà Nội', 'Đà Nẵng', 'TP. Hồ Chí Minh']) }));
    }
    for (let i = 0; i < users.length; i += 2000) await db.collection('users').insertMany(users.slice(i, i + 2000));

    // ----- resumes: mỗi cặp (user, job) chỉ 1 hồ sơ -----
    const candidates = users.slice(2);
    const seen = new Set();
    const resumes = [];
    const statuses = ['PENDING', 'REVIEWING', 'APPROVED', 'REJECTED'];
    let guard = 0;
    while (resumes.length < nResumes && jobs.length && candidates.length && guard++ < nResumes * 20) {
      const u = resumes.length < 3 ? candidate : pick(candidates);
      const j = resumes.length < 3 ? jobs[resumes.length] : pick(jobs);
      const key = `${u._id}-${j._id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const at = new Date(Date.now() - rnd(60) * DAY);
      const status = pick(statuses);
      resumes.push({
        _id: new mongoose.Types.ObjectId(),
        email: u.email, userId: u._id, url: 'seed-cv.pdf', status,
        companyId: new mongoose.Types.ObjectId(j.company._id), jobId: j._id,
        history: [{ status: 'PENDING', updatedAt: at, updatedBy: { _id: u._id, email: u.email } }],
        isDeleted: false, createdBy: { _id: u._id, email: u.email }, createdAt: at, updatedAt: at,
      });
    }
    for (let i = 0; i < resumes.length; i += 2000) await db.collection('resumes').insertMany(resumes.slice(i, i + 2000));

    await db.collection('subscribers').insertOne({ email: candidate.email, name: candidate.name, skills: ['REACT.JS', 'TYPESCRIPT'], isDeleted: false, createdAt: now, updatedAt: now });

    const openJob = jobs.find((j) => j.isActive && j.endDate > new Date());
    const summary = {
      companies: companies.length, jobs: jobs.length, users: users.length, resumes: resumes.length,
      sampleJobId: openJob ? openJob._id.toString() : null,
      sampleCompanyId: companies[0] ? companies[0]._id.toString() : null,
      accounts: ['admin@gmail.com', 'hr@gmail.com', 'user@gmail.com'],
    };
    log(`Seed xong: ${summary.companies} công ty, ${summary.jobs} job, ${summary.users} user, ${summary.resumes} hồ sơ.`);
    return summary;
  } finally {
    await conn.close();
  }
}

module.exports = { seedDatabase, assertLocalUri, buildPermissions };
