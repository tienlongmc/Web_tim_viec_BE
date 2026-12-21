import { Types } from 'mongoose';
import {
  BaseData,
  bearer,
  closeTestApp,
  createTestApp,
  DAY,
  insertJob,
  login,
  request,
  seedBase,
  Session,
  TestCtx,
} from './helpers';

describe('Companies & Jobs', () => {
  let ctx: TestCtx;
  let base: BaseData;
  let admin: Session;
  let hr: Session;
  let hr2: Session;
  let user: Session;

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    [admin, hr, hr2, user] = await Promise.all(
      ['admin@test.vn', 'hr@test.vn', 'hr2@test.vn', 'user@test.vn'].map((e) => login(ctx, e)),
    );
  });
  afterAll(() => closeTestApp(ctx));

  const company = (over: Record<string, any> = {}) => ({
    name: `Công ty ${Math.random().toString(36).slice(2, 8)}`,
    address: 'Đà Nẵng',
    description: '<p>Mô tả</p>',
    logo: 'logo.png',
    ...over,
  });

  const job = (over: Record<string, any> = {}) => ({
    name: 'Backend Developer (NestJS)',
    skills: ['NEST.JS', 'MONGODB'],
    company: { _id: base.companies.a.toString(), name: 'Công ty A', logo: 'logo.png' },
    salary: 25000000,
    quantity: 3,
    level: 'JUNIOR',
    location: 'HANOI',
    description: '<p>JD</p>',
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + 20 * DAY).toISOString(),
    isActive: true,
    ...over,
  });

  // ================================================================= companies
  describe('Companies', () => {
    it('GET /companies công khai: phân trang, meta đúng dạng FE đọc', async () => {
      const res = await request(ctx.server).get('/api/v1/companies?current=1&pageSize=1').expect(200);
      expect(res.body.statusCode).toBe(200);
      expect(res.body.data.meta).toEqual(expect.objectContaining({ current: 1, pageSize: 1, total: 2, pages: 2 }));
      expect(res.body.data.result).toHaveLength(1);
      expect(res.body.data.result[0].__v).toBeUndefined();
    });

    it('GET /companies lọc name=/kw/i an toàn, ký tự đặc biệt không lỗi 500', async () => {
      const res = await request(ctx.server).get('/api/v1/companies').query({ name: '/ty A/i' }).expect(200);
      expect(res.body.data.result.map((c: any) => c.name)).toEqual(['Công ty A']);
      await request(ctx.server).get('/api/v1/companies').query({ name: '/(((+/i' }).expect(200);
      await request(ctx.server)
        .get('/api/v1/companies?name[$where]=1')
        .expect((r) => expect(r.status).toBeLessThan(500));
    });

    it('GET /companies/:id: 200; 404 khi không tồn tại hoặc id sai', async () => {
      const res = await request(ctx.server).get(`/api/v1/companies/${base.companies.a}`).expect(200);
      expect(res.body.data.name).toBe('Công ty A');
      await request(ctx.server).get(`/api/v1/companies/${new Types.ObjectId()}`).expect(404);
      await request(ctx.server).get('/api/v1/companies/abc').expect(404);
    });

    it('POST /companies: 401 khách, 403 ứng viên, 400 dữ liệu sai / trường lạ, 201 admin', async () => {
      await request(ctx.server).post('/api/v1/companies').send(company()).expect(401);
      await request(ctx.server)
        .post('/api/v1/companies')
        .set('Authorization', bearer(user.token))
        .send(company())
        .expect(403);
      const bad = await request(ctx.server)
        .post('/api/v1/companies')
        .set('Authorization', bearer(admin.token))
        .send({ name: '', address: 1 })
        .expect(400);
      expect(Array.isArray(bad.body.message) || typeof bad.body.message === 'string').toBe(true);
      await request(ctx.server)
        .post('/api/v1/companies')
        .set('Authorization', bearer(admin.token))
        .send(company({ isDeleted: true }))
        .expect(400);
      const res = await request(ctx.server)
        .post('/api/v1/companies')
        .set('Authorization', bearer(admin.token))
        .send(company())
        .expect(201);
      expect(res.body.data._id).toMatch(/^[0-9a-f]{24}$/);
      const list = await request(ctx.server).get('/api/v1/companies').expect(200);
      expect(list.body.data.meta.total).toBe(3); // cache danh sách được xoá sau khi tạo
    });

    it('PATCH /companies/:id: HR chỉ sửa công ty mình; đổi tên đồng bộ sang job', async () => {
      const j = await insertJob(ctx, base.companies.a);
      await request(ctx.server)
        .patch(`/api/v1/companies/${base.companies.b}`)
        .set('Authorization', bearer(hr.token))
        .send({ name: 'Hack' })
        .expect(403);
      await request(ctx.server)
        .patch(`/api/v1/companies/${base.companies.a}`)
        .set('Authorization', bearer(hr.token))
        .send({ name: 'Công ty A mới' })
        .expect(200);
      const jobDoc = await ctx.conn.db.collection('jobs').findOne({ _id: j._id });
      expect(jobDoc.company.name).toBe('Công ty A mới');
      await request(ctx.server)
        .patch(`/api/v1/companies/${base.companies.a}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'Công ty A' })
        .expect(200);
      await request(ctx.server)
        .patch(`/api/v1/companies/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'X' })
        .expect(404);
      await request(ctx.server).patch(`/api/v1/companies/${base.companies.a}`).send({ name: 'X' }).expect(401);
    });

    it('DELETE /companies/:id: xoá mềm, sau đó 404; 403 ứng viên', async () => {
      const created = await request(ctx.server)
        .post('/api/v1/companies')
        .set('Authorization', bearer(admin.token))
        .send(company())
        .expect(201);
      const id = created.body.data._id;
      await request(ctx.server).delete(`/api/v1/companies/${id}`).set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server).delete(`/api/v1/companies/${id}`).set('Authorization', bearer(admin.token)).expect(200);
      await request(ctx.server).get(`/api/v1/companies/${id}`).expect(404);
      await request(ctx.server).delete(`/api/v1/companies/${id}`).set('Authorization', bearer(admin.token)).expect(404);
      const doc = await ctx.conn.db.collection('companies').findOne({ _id: new Types.ObjectId(id) });
      expect(doc.isDeleted).toBe(true);
    });
  });

  // ====================================================================== jobs
  describe('Jobs', () => {
    let openJob: any;
    let closedJob: any;
    let expiredJob: any;

    beforeAll(async () => {
      await ctx.conn.db.collection('jobs').deleteMany({});
      openJob = await insertJob(ctx, base.companies.a, {
        name: 'ReactJS Developer',
        skills: ['REACT.JS'],
        location: 'HOCHIMINH',
        salary: 30000000,
      });
      closedJob = await insertJob(ctx, base.companies.a, { name: 'Closed Job', isActive: false });
      expiredJob = await insertJob(ctx, base.companies.b, { name: 'Expired Job', endDate: new Date(Date.now() - DAY) });
      await insertJob(ctx, base.companies.b, {
        name: 'Java Dev toàn quốc',
        skills: ['JAVA'],
        location: 'ALL',
        salary: 15000000,
      });
      ctx.cache.invalidate('');
    });

    it('GET /jobs khách: chỉ job đang mở; không có description; meta đúng', async () => {
      const res = await request(ctx.server).get('/api/v1/jobs?current=1&pageSize=10').expect(200);
      const names = res.body.data.result.map((j: any) => j.name);
      expect(names).toEqual(expect.arrayContaining(['ReactJS Developer', 'Java Dev toàn quốc']));
      expect(names).not.toContain('Closed Job');
      expect(names).not.toContain('Expired Job');
      expect(res.body.data.result[0].description).toBeUndefined();
      expect(res.body.data.meta.total).toBe(2);
    });

    it('GET /jobs admin/HR thấy cả job đóng; scope=public ép góc nhìn khách', async () => {
      const a = await request(ctx.server).get('/api/v1/jobs').set('Authorization', bearer(admin.token)).expect(200);
      expect(a.body.data.meta.total).toBe(4);
      const h = await request(ctx.server).get('/api/v1/jobs').set('Authorization', bearer(hr.token)).expect(200);
      expect(h.body.data.meta.total).toBe(4);
      const p = await request(ctx.server)
        .get('/api/v1/jobs?scope=public')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(p.body.data.meta.total).toBe(2);
      const u = await request(ctx.server).get('/api/v1/jobs').set('Authorization', bearer(user.token)).expect(200);
      expect(u.body.data.meta.total).toBe(2);
    });

    it('GET /jobs bộ lọc: q, skills, location, salary>=, sort, pageSize giới hạn', async () => {
      const q = await request(ctx.server).get('/api/v1/jobs').query({ q: 'react' }).expect(200);
      expect(q.body.data.result.map((j: any) => j.name)).toEqual(['ReactJS Developer']);
      const s = await request(ctx.server).get('/api/v1/jobs?salary>=20000000').expect(200);
      expect(s.body.data.result.map((j: any) => j.name)).toEqual(['ReactJS Developer']);
      const sorted = await request(ctx.server).get('/api/v1/jobs?sort=-salary').expect(200);
      expect(sorted.body.data.result[0].name).toBe('ReactJS Developer');
      const big = await request(ctx.server).get('/api/v1/jobs?pageSize=100000').expect(200);
      expect(big.body.data.meta.pageSize).toBeLessThanOrEqual(100);
      await request(ctx.server).get('/api/v1/jobs').query({ q: 'C++ (senior)' }).expect(200);
    });

    it('GET /jobs/:id chi tiết đầy đủ; 404 id sai / không tồn tại', async () => {
      const res = await request(ctx.server).get(`/api/v1/jobs/${openJob._id}`).expect(200);
      expect(res.body.data.description).toBe('<p>Mô tả công việc</p>');
      expect(res.body.data.company.name).toBe('Công ty A');
      await request(ctx.server).get(`/api/v1/jobs/${new Types.ObjectId()}`).expect(404);
      await request(ctx.server).get('/api/v1/jobs/not-an-id').expect(404);
    });

    it('GET /jobs/suggest và /jobs/:id/similar', async () => {
      const s = await request(ctx.server).get('/api/v1/jobs/suggest?q=dev').expect(200);
      expect(s.body.data.length).toBeGreaterThan(0);
      expect(s.body.data.length).toBeLessThanOrEqual(10);
      const empty = await request(ctx.server).get('/api/v1/jobs/suggest').expect(200);
      expect(empty.body.data).toEqual([]);
      await insertJob(ctx, base.companies.b, { name: 'React Native Dev', skills: ['REACT.JS'] });
      ctx.cache.invalidate('');
      const sim = await request(ctx.server).get(`/api/v1/jobs/${openJob._id}/similar`).expect(200);
      expect(sim.body.data.map((j: any) => j.name)).toContain('React Native Dev');
      expect(sim.body.data.map((j: any) => String(j._id))).not.toContain(String(openJob._id));
      await request(ctx.server).get(`/api/v1/jobs/${new Types.ObjectId()}/similar`).expect(404);
    });

    it('POST /jobs/search (trang chủ FE): kỹ năng, địa điểm (job ALL khớp mọi nơi), từ khoá; 400 dữ liệu sai', async () => {
      const r1 = await request(ctx.server)
        .post('/api/v1/jobs/search')
        .send({ skills: ['JAVA'] })
        .expect(201);
      expect(r1.body.data.map((j: any) => j.name)).toEqual(['Java Dev toàn quốc']);
      const r2 = await request(ctx.server)
        .post('/api/v1/jobs/search')
        .send({ location: ['DANANG'] })
        .expect(201);
      expect(r2.body.data.map((j: any) => j.name)).toEqual(['Java Dev toàn quốc']);
      const r3 = await request(ctx.server)
        .post('/api/v1/jobs/search')
        .send({ search: 'react', location: 'HOCHIMINH' })
        .expect(201);
      expect(r3.body.data.map((j: any) => j.name)).toContain('ReactJS Developer');
      await request(ctx.server)
        .post('/api/v1/jobs/search')
        .send({ skills: [{ $gt: '' }] })
        .expect(400);
    });

    it('POST /jobs: 401/403/400; HR chỉ đăng cho công ty mình; 201 tạo slug', async () => {
      await request(ctx.server).post('/api/v1/jobs').send(job()).expect(401);
      await request(ctx.server).post('/api/v1/jobs').set('Authorization', bearer(user.token)).send(job()).expect(403);
      await request(ctx.server)
        .post('/api/v1/jobs')
        .set('Authorization', bearer(admin.token))
        .send(job({ salary: -1, skills: 'abc' }))
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/jobs')
        .set('Authorization', bearer(admin.token))
        .send(job({ company: { _id: 'bad', name: 'x' } }))
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/jobs')
        .set('Authorization', bearer(hr.token))
        .send(job({ company: { _id: base.companies.b.toString(), name: 'Công ty B' } }))
        .expect(403);
      const res = await request(ctx.server)
        .post('/api/v1/jobs')
        .set('Authorization', bearer(hr.token))
        .send(job())
        .expect(201);
      const doc = await ctx.conn.db.collection('jobs').findOne({ _id: new Types.ObjectId(res.body.data._id) });
      expect(doc.slug).toBe('backend-developer-nestjs');
      expect(doc.createdBy.email).toBe('hr@test.vn');
      const list = await request(ctx.server).get('/api/v1/jobs').query({ q: 'Backend Developer' }).expect(200);
      expect(list.body.data.meta.total).toBe(1); // cache được xoá sau khi đăng tin
    });

    it('PATCH /jobs/:id: HR không sửa job công ty khác; 404; 200 và cập nhật slug', async () => {
      await request(ctx.server)
        .patch(`/api/v1/jobs/${expiredJob._id}`)
        .set('Authorization', bearer(hr.token))
        .send({ name: 'x' })
        .expect(403);
      await request(ctx.server)
        .patch(`/api/v1/jobs/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'x' })
        .expect(404);
      await request(ctx.server)
        .patch(`/api/v1/jobs/${closedJob._id}`)
        .set('Authorization', bearer(hr.token))
        .send({ name: 'Đã mở lại', isActive: true })
        .expect(200);
      const doc = await ctx.conn.db.collection('jobs').findOne({ _id: closedJob._id });
      expect(doc.slug).toBe('da-mo-lai');
      expect(doc.isActive).toBe(true);
      await request(ctx.server)
        .patch(`/api/v1/jobs/${closedJob._id}`)
        .set('Authorization', bearer(hr.token))
        .send({ salary: 'nhiều' })
        .expect(400);
    });

    it('DELETE /jobs/:id: HR công ty khác 403; xoá mềm rồi 404', async () => {
      await request(ctx.server)
        .delete(`/api/v1/jobs/${openJob._id}`)
        .set('Authorization', bearer(hr2.token))
        .expect(403);
      await request(ctx.server)
        .delete(`/api/v1/jobs/${openJob._id}`)
        .set('Authorization', bearer(user.token))
        .expect(403);
      await request(ctx.server)
        .delete(`/api/v1/jobs/${openJob._id}`)
        .set('Authorization', bearer(hr.token))
        .expect(200);
      await request(ctx.server).get(`/api/v1/jobs/${openJob._id}`).expect(404);
      await request(ctx.server)
        .delete(`/api/v1/jobs/${openJob._id}`)
        .set('Authorization', bearer(hr.token))
        .expect(404);
    });
  });
});
