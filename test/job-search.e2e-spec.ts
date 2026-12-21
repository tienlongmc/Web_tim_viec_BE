import { BaseData, closeTestApp, createTestApp, DAY, insertJob, request, seedBase, TestCtx } from './helpers';

/**
 * Tìm việc theo từ khoá (GET /jobs?q= và POST /jobs/search) dùng text index `job_text_search`.
 * Hợp đồng API giữ nguyên: cùng đường dẫn, tham số, tên trường, sắp xếp mới nhất trước.
 */
describe('Tìm việc theo từ khoá (text index)', () => {
  let ctx: TestCtx;
  let base: BaseData;
  const names = (res: any) =>
    (Array.isArray(res.body.data) ? res.body.data : res.body.data.result).map((j: any) => j.name);
  const list = (q: string, extra: Record<string, any> = {}) =>
    request(ctx.server)
      .get('/api/v1/jobs')
      .query({ current: 1, pageSize: 10, q, ...extra })
      .expect(200);
  const search = (body: Record<string, any>) => request(ctx.server).post('/api/v1/jobs/search').send(body).expect(201);

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    await ctx.conn.db.collection('jobs').deleteMany({});
    const t = Date.now();
    const at = (minutesAgo: number) => new Date(t - minutesAgo * 60000);
    const golang = { _id: base.companies.a.toString(), name: 'Rikkeisoft 77', logo: 'r.png' };
    await insertJob(ctx, base.companies.a, {
      name: 'Kỹ sư Golang',
      skills: ['GOLANG'],
      company: golang,
      updatedAt: at(5),
    });
    await insertJob(ctx, base.companies.a, {
      name: 'Golang Lead',
      skills: ['GOLANG'],
      company: golang,
      location: 'DANANG',
      updatedAt: at(1),
    });
    await insertJob(ctx, base.companies.b, {
      name: 'Senior JavaScript Engineer',
      skills: ['JAVASCRIPT'],
      updatedAt: at(3),
    });
    await insertJob(ctx, base.companies.b, { name: 'Java Backend', skills: ['JAVA'], updatedAt: at(4) });
    await insertJob(ctx, base.companies.b, { name: 'Lập trình viên Python', skills: ['PYTHON'], updatedAt: at(6) });
    await insertJob(ctx, base.companies.b, { name: 'Golang đã đóng', skills: ['GOLANG'], isActive: false });
    await insertJob(ctx, base.companies.b, { name: 'Golang hết hạn', skills: ['GOLANG'], endDate: new Date(t - DAY) });
    ctx.cache.invalidate('');
  });
  afterAll(() => closeTestApp(ctx));

  it('có text index job_text_search trên name, skills, company.name', async () => {
    const idx = await ctx.conn.db.collection('jobs').indexes();
    const text = idx.find((i) => i.name === 'job_text_search');
    expect(text).toBeDefined();
    expect(Object.keys(text!.weights || {}).sort()).toEqual(['company.name', 'name', 'skills']);
  });

  it('từ khoá khớp tên công ty nhiều chữ, giữ thứ tự mới nhất trước và tổng đúng', async () => {
    const r = await list('Rikkeisoft 77');
    expect(names(r)).toEqual(['Golang Lead', 'Kỹ sư Golang']);
    expect(r.body.data.meta).toMatchObject({ current: 1, pageSize: 10, pages: 1, total: 2 });
    // không phân biệt hoa thường; job đóng / hết hạn vẫn bị ẩn với khách
    expect(names(await list('GOLANG'))).toEqual(['Golang Lead', 'Kỹ sư Golang']);
  });

  it('kết hợp với bộ lọc khác và phân trang', async () => {
    expect(names(await list('golang', { location: 'DANANG' }))).toEqual(['Golang Lead']);
    const p2 = await list('golang', { pageSize: 1, current: 2 });
    expect(names(p2)).toEqual(['Kỹ sư Golang']);
    expect(p2.body.data.meta.total).toBe(2);
  });

  it('khớp chuỗi con như cũ khi không có job nào khớp nguyên từ', async () => {
    expect(names(await list('javascr'))).toEqual(['Senior JavaScript Engineer']);
    expect(names(await list('rikkei'))).toEqual(['Golang Lead', 'Kỹ sư Golang']);
  });

  it('từ khoá có nguyên từ khớp: trả job khớp nguyên từ', async () => {
    expect(names(await list('java'))).toEqual(['Java Backend']);
    expect(names(await list('trình viên'))).toEqual(['Lập trình viên Python']);
  });

  it('không khớp gì: mảng rỗng, total 0; ký tự đặc biệt không lỗi', async () => {
    const r = await list('khongcoviecnay');
    expect(r.body.data.result).toEqual([]);
    expect(r.body.data.meta.total).toBe(0);
    await list('C++ (senior)');
    await list('"golang" -java \\');
    await list('++');
  });

  it('POST /jobs/search: từ khoá hiếm, không khớp, kèm địa điểm', async () => {
    expect(names(await search({ search: 'Rikkeisoft 77' }))).toEqual(['Golang Lead', 'Kỹ sư Golang']);
    expect((await search({ search: 'khongcoviecnay' })).body.data).toEqual([]);
    expect(names(await search({ search: 'golang', location: ['DANANG'] }))).toEqual(['Golang Lead']);
    expect(names(await search({ search: 'javascr' }))).toEqual(['Senior JavaScript Engineer']);
  });

  it('chưa có text index (DB mới / đang tạo index): vẫn tìm được bằng cách cũ', async () => {
    const jobs = ctx.conn.db.collection('jobs');
    await jobs.dropIndex('job_text_search');
    try {
      ctx.cache.invalidate('');
      expect(names(await list('Rikkeisoft 77'))).toEqual(['Golang Lead', 'Kỹ sư Golang']);
      expect(names(await search({ search: 'golang', location: ['DANANG'] }))).toEqual(['Golang Lead']);
    } finally {
      await ctx.conn.model('Job').syncIndexes();
    }
  });
});
