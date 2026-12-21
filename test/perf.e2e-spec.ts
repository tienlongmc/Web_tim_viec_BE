import { Query } from 'mongoose';
import * as bcryptjs from 'bcryptjs';
import { CacheService, approxSize } from 'src/core/cache.service';
import { comparePassword, hashPassword, passwordHasher } from 'src/core/password.util';
import { JobsService } from 'src/jobs/jobs.service';
import {
  bearer,
  closeTestApp,
  createTestApp,
  DAY,
  insertJob,
  login,
  request,
  seedBase,
  BaseData,
  TestCtx,
} from './helpers';

/** Các thay đổi tối ưu tốc độ (PR perf/toi-uu-2112): kết quả phải giữ nguyên như trước. */
describe('Tối ưu tốc độ: hành vi không đổi', () => {
  let ctx: TestCtx;
  let base: BaseData;

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
  });
  afterAll(() => closeTestApp(ctx));

  describe('Job công khai: "chưa hết hạn" gồm cả job không có endDate / endDate null', () => {
    const names = ['Perf Không hạn', 'Perf Hạn null', 'Perf Còn hạn', 'Perf Hết hạn', 'Perf Đã đóng'];

    beforeAll(async () => {
      await ctx.conn.db.collection('jobs').deleteMany({});
      const a = base.companies.a;
      const noEnd = await insertJob(ctx, a, { name: names[0], skills: ['PERFX'] });
      await ctx.conn.db.collection('jobs').updateOne({ _id: noEnd._id }, { $unset: { endDate: 1 } });
      await insertJob(ctx, a, { name: names[1], skills: ['PERFX'], endDate: null });
      await insertJob(ctx, a, { name: names[2], skills: ['PERFX'], endDate: new Date(Date.now() + DAY) });
      await insertJob(ctx, a, { name: names[3], skills: ['PERFX'], endDate: new Date(Date.now() - DAY) });
      await insertJob(ctx, a, { name: names[4], skills: ['PERFX'], isActive: false });
      ctx.cache.clear();
    });

    const visible = names.slice(0, 3);

    it('GET /jobs (khách): đúng 3 job, total đúng', async () => {
      const res = await request(ctx.server).get('/api/v1/jobs?current=1&pageSize=10').expect(200);
      expect(res.body.data.result.map((j: any) => j.name).sort()).toEqual([...visible].sort());
      expect(res.body.data.meta.total).toBe(3);
    });

    it('GET /jobs sort -createdAt / -updatedAt / phân trang vẫn đúng', async () => {
      for (const sort of ['-createdAt', '-updatedAt', 'updatedAt']) {
        const p1 = await request(ctx.server).get(`/api/v1/jobs?current=1&pageSize=2&sort=${sort}`).expect(200);
        const p2 = await request(ctx.server).get(`/api/v1/jobs?current=2&pageSize=2&sort=${sort}`).expect(200);
        const got = [...p1.body.data.result, ...p2.body.data.result].map((j: any) => j.name);
        expect(got.sort()).toEqual([...visible].sort());
        expect(p1.body.data.meta.total).toBe(3);
      }
    });

    it('GET /jobs (admin) vẫn thấy cả 5 job', async () => {
      const admin = await login(ctx, 'admin@test.vn');
      const res = await request(ctx.server)
        .get('/api/v1/jobs?pageSize=10')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res.body.data.meta.total).toBe(5);
    });

    it('POST /jobs/search, /jobs/suggest, /jobs/:id/similar: chỉ job đang mở, chưa hết hạn', async () => {
      const s = await request(ctx.server)
        .post('/api/v1/jobs/search')
        .send({ skills: ['PERFX'] })
        .expect(201);
      expect(s.body.data.map((j: any) => j.name).sort()).toEqual([...visible].sort());

      const g = await request(ctx.server).get('/api/v1/jobs/suggest?q=perf').expect(200);
      expect(g.body.data.map((j: any) => j.name).sort()).toEqual([...visible].sort());

      const first = s.body.data.find((j: any) => j.name === visible[0]);
      const sim = await request(ctx.server).get(`/api/v1/jobs/${first._id}/similar`).expect(200);
      expect(sim.body.data.map((j: any) => j.name).sort()).toEqual(visible.slice(1).sort());
    });

    it('gợi ý: cách tìm nhanh lỗi/quá thời gian thì chuyển sang index tên, rồi sang truy vấn thường; kết quả như nhau', async () => {
      const jobs = ctx.app.get(JobsService);
      const expected = [...visible].sort();

      // giả lập lỗi bằng hint trỏ tới index không tồn tại
      const breakQuery = function (this: any) {
        return this.setOptions({ hint: { khong_co_index_nay: 1 } });
      };
      const fast = jest.spyOn(Query.prototype, 'maxTimeMS');
      const hint = jest.spyOn(Query.prototype, 'hint');
      try {
        // cách nhanh lỗi (như quá thời gian) => dùng index { name: 1 }
        fast.mockImplementationOnce(breakQuery);
        ctx.cache.clear();
        expect((await jobs.suggest('perf')).map((j: any) => j.name).sort()).toEqual(expected);
        expect(hint).toHaveBeenCalledWith({ name: 1 });

        // cả cách nhanh và index tên đều lỗi => truy vấn thường
        fast.mockImplementationOnce(breakQuery);
        hint.mockImplementationOnce(breakQuery);
        ctx.cache.clear();
        expect((await jobs.suggest('perf')).map((j: any) => j.name).sort()).toEqual(expected);
      } finally {
        fast.mockRestore();
        hint.mockRestore();
      }
    });
  });

  describe('Cache giới hạn theo dung lượng (CACHE_MAX_MB)', () => {
    const OLD = process.env.CACHE_MAX_MB;
    afterAll(() => {
      if (OLD === undefined) delete process.env.CACHE_MAX_MB;
      else process.env.CACHE_MAX_MB = OLD;
    });

    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ _id: `id${i}`, name: 'x'.repeat(100) }));

    it('vượt dung lượng thì bỏ mục cũ nhất; tổng dung lượng không vượt giới hạn', () => {
      process.env.CACHE_MAX_MB = '1';
      const cache = new CacheService();
      const value = page(500); // ~ 60 KB JSON ~ 200 KB RAM ước tính
      const size = approxSize(value);
      expect(size).toBeGreaterThan(150 * 1024);
      for (let i = 0; i < 10; i++) cache.set(`k${i}`, value);
      const st = cache.stats();
      expect(st.bytes).toBeLessThanOrEqual(1024 * 1024);
      expect(st.entries).toBe(Math.floor((1024 * 1024) / size));
      expect(cache.get('k9')).toBeDefined(); // mới nhất còn
      expect(cache.get('k0')).toBeUndefined(); // cũ nhất bị bỏ
    });

    it('một mục lớn hơn 1/4 giới hạn thì không cache (không đẩy hết mục khác ra)', () => {
      process.env.CACHE_MAX_MB = '1';
      const cache = new CacheService();
      cache.set('nho', page(10));
      cache.set('to', page(2000));
      expect(cache.get('to')).toBeUndefined();
      expect(cache.get('nho')).toBeDefined();
    });

    it('invalidate / clear trả lại dung lượng', () => {
      process.env.CACHE_MAX_MB = '1';
      const cache = new CacheService();
      cache.set('jobs:a', page(50));
      cache.set('companies:b', page(50));
      cache.invalidate('jobs:');
      expect(cache.stats().bytes).toBe(approxSize(page(50)));
      cache.clear();
      expect(cache.stats().bytes).toBe(0);
    });
  });

  describe('Mật khẩu: bcrypt native, tương thích hash cũ của bcryptjs', () => {
    it('dùng bản native khi có', () => {
      expect(passwordHasher).toBe('bcrypt');
    });

    it('hash cũ (bcryptjs, $2a$) vẫn đúng; hash mới bcryptjs cũng đọc được', async () => {
      const old = bcryptjs.hashSync('MatKhau@123', 4);
      expect(await comparePassword('MatKhau@123', old)).toBe(true);
      expect(await comparePassword('sai', old)).toBe(false);
      const fresh = await hashPassword('MatKhau@123', 4);
      expect(bcryptjs.compareSync('MatKhau@123', fresh)).toBe(true);
    });

    it('đăng nhập bằng tài khoản có hash bcryptjs vẫn được', async () => {
      const s = await login(ctx, 'user@test.vn');
      expect(s.token).toBeTruthy();
    });
  });
});
