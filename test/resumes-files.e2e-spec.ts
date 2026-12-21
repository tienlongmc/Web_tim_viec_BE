import { Types } from 'mongoose';
import * as fs from 'fs';
import * as path from 'path';
import {
  BaseData,
  bearer,
  closeTestApp,
  createTestApp,
  DAY,
  insertJob,
  login,
  pdfBuffer,
  pngBuffer,
  request,
  seedBase,
  Session,
  TestCtx,
} from './helpers';

describe('Files & Resumes', () => {
  let ctx: TestCtx;
  let base: BaseData;
  let admin: Session;
  let hr: Session;
  let hr2: Session;
  let user: Session;
  let user2: Session;

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    [admin, hr, hr2, user, user2] = await Promise.all(
      ['admin@test.vn', 'hr@test.vn', 'hr2@test.vn', 'user@test.vn', 'user2@test.vn'].map((e) => login(ctx, e)),
    );
  });
  afterAll(() => closeTestApp(ctx));

  const upload = (token: string | null, folder: string, buf: Buffer, filename: string) => {
    const r = request(ctx.server).post('/api/v1/files/upload').set('folder_type', folder);
    if (token) r.set('Authorization', bearer(token));
    return r.attach('fileUpload', buf, filename);
  };

  // ===================================================================== files
  describe('POST /api/v1/files/upload', () => {
    it('201: upload CV PDF, file phục vụ được ở /images/resume/<file> với header an toàn', async () => {
      const res = await upload(user.token, 'resume', pdfBuffer(), 'cv của tôi.pdf').expect(201);
      expect(res.body.data.fileName).toMatch(/^\d+-[0-9a-f]{24}\.pdf$/);
      expect(res.body.data.path).toBe(`/images/resume/${res.body.data.fileName}`);
      const file = await request(ctx.server).get(res.body.data.path).expect(200);
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(file.headers['content-type']).toMatch(/pdf/);
    });

    it('201: ảnh logo PNG cho folder company', async () => {
      const res = await upload(hr.token, 'company', pngBuffer(), 'logo.png').expect(201);
      expect(res.body.data.fileName).toMatch(/\.png$/);
    });

    it('401: chưa đăng nhập', async () => {
      await upload(null, 'resume', pdfBuffer(), 'cv.pdf').expect(401);
    });

    it('400: sai đuôi, nội dung giả mạo (exe đổi tên .pdf), thiếu file, folder_type lạ / path traversal', async () => {
      await upload(user.token, 'resume', Buffer.from('MZ\x90\x00 fake exe content here'), 'cv.exe').expect(400);
      await upload(user.token, 'resume', Buffer.from('MZ\x90\x00 fake exe content here'), 'cv.pdf').expect(400);
      await upload(user.token, 'resume', Buffer.from('<html><script>alert(1)</script></html>'), 'cv.html').expect(400);
      await upload(user.token, 'company', pdfBuffer(), 'logo.png').expect(400);
      await upload(user.token, '../../etc', pdfBuffer(), 'cv.pdf').expect(400);
      await upload(user.token, '', pdfBuffer(), 'cv.pdf').expect(400);
      await request(ctx.server)
        .post('/api/v1/files/upload')
        .set('Authorization', bearer(user.token))
        .set('folder_type', 'resume')
        .expect(400);
    });

    it('413: CV quá 5MB, ảnh quá 2MB', async () => {
      await upload(user.token, 'resume', pdfBuffer(5 * 1024 * 1024 + 100), 'big.pdf').expect(413);
      const bigPng = Buffer.concat([pngBuffer(), Buffer.alloc(2 * 1024 * 1024 + 10)]);
      await upload(user.token, 'avatar', bigPng, 'a.png').expect(413);
    });

    it('tên file gốc chứa "../" không thoát ra ngoài thư mục upload', async () => {
      const res = await upload(user.token, 'resume', pdfBuffer(), '../../../evil.pdf').expect(201);
      const root = process.env.UPLOAD_ROOT as string;
      expect(fs.existsSync(path.join(root, 'resume', res.body.data.fileName))).toBe(true);
      expect(fs.existsSync(path.join(root, '..', 'evil.pdf'))).toBe(false);
    });

    it('static: chặn dotfile và đường dẫn vượt thư mục', async () => {
      const r1 = await request(ctx.server).get('/images/resume/..%2f..%2fpackage.json');
      expect([400, 403, 404]).toContain(r1.status);
      const r2 = await request(ctx.server).get('/images/.env');
      expect([403, 404]).toContain(r2.status);
    });
  });

  // =================================================================== resumes
  describe('Resumes', () => {
    let jobA: any;
    let jobB: any;
    let resumeId: string;

    beforeAll(async () => {
      jobA = await insertJob(ctx, base.companies.a, { name: 'Job A' });
      jobB = await insertJob(ctx, base.companies.b, { name: 'Job B' });
    });

    it('POST /resumes: 201 nộp CV; công ty lấy theo job (không tin FE); 409 nộp trùng', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/resumes')
        .set('Authorization', bearer(user.token))
        .send({ url: 'cv.pdf', jobId: jobA._id.toString(), companyId: base.companies.b.toString() })
        .expect(201);
      resumeId = res.body.data._id;
      const doc = await ctx.conn.db.collection('resumes').findOne({ _id: new Types.ObjectId(resumeId) });
      expect(String(doc.companyId)).toBe(base.companies.a.toString());
      expect(doc.status).toBe('PENDING');
      expect(doc.email).toBe('user@test.vn');
      await request(ctx.server)
        .post('/api/v1/resumes')
        .set('Authorization', bearer(user.token))
        .send({ url: 'cv.pdf', jobId: jobA._id.toString() })
        .expect(409);
    });

    it('POST /resumes: 401 khách; 400 url chứa đường dẫn / jobId sai / job đóng hoặc hết hạn; 404 job không tồn tại', async () => {
      await request(ctx.server).post('/api/v1/resumes').send({ url: 'cv.pdf', jobId: jobB._id.toString() }).expect(401);
      const send = (body: any) =>
        request(ctx.server).post('/api/v1/resumes').set('Authorization', bearer(user2.token)).send(body);
      await send({ url: '../../etc/passwd', jobId: jobB._id.toString() }).expect(400);
      await send({ url: 'cv.pdf', jobId: 'abc' }).expect(400);
      await send({ url: 'cv.pdf' }).expect(400);
      await send({ url: 'cv.pdf', jobId: new Types.ObjectId().toString() }).expect(404);
      const closed = await insertJob(ctx, base.companies.b, { isActive: false });
      const expired = await insertJob(ctx, base.companies.b, { endDate: new Date(Date.now() - DAY) });
      await send({ url: 'cv.pdf', jobId: closed._id.toString() }).expect(400);
      await send({ url: 'cv.pdf', jobId: expired._id.toString() }).expect(400);
      await send({ url: 'cv.pdf', jobId: jobB._id.toString(), status: 'APPROVED' }).expect(400);
    });

    it('POST /resumes/by-user (FE cũ) và GET /resumes/by-user (phân trang): chỉ hồ sơ của mình, có tên job/công ty', async () => {
      const a = await request(ctx.server)
        .post('/api/v1/resumes/by-user')
        .set('Authorization', bearer(user.token))
        .expect(201);
      expect(a.body.data).toHaveLength(1);
      expect(a.body.data[0].jobId.name).toBe('Job A');
      expect(a.body.data[0].companyId.name).toBe('Công ty A');
      const b = await request(ctx.server)
        .get('/api/v1/resumes/by-user?current=1&pageSize=5')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(b.body.data.meta.total).toBe(1);
      const c = await request(ctx.server)
        .get('/api/v1/resumes/by-user')
        .set('Authorization', bearer(user2.token))
        .expect(200);
      expect(c.body.data.meta.total).toBe(0);
      await request(ctx.server).get('/api/v1/resumes/by-user').expect(401);
      await request(ctx.server)
        .get('/api/v1/resumes/by-user?jobId=xyz')
        .set('Authorization', bearer(user.token))
        .expect(400);
    });

    it('GET /resumes: admin thấy tất cả; HR chỉ thấy công ty mình; ứng viên 403; khách 401', async () => {
      await request(ctx.server)
        .post('/api/v1/resumes')
        .set('Authorization', bearer(user2.token))
        .send({ url: 'cv2.pdf', jobId: jobB._id.toString() })
        .expect(201);
      const a = await request(ctx.server)
        .get('/api/v1/resumes?populate=companyId,jobId&fields=companyId.name,jobId.name')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(a.body.data.meta.total).toBe(2);
      const h = await request(ctx.server).get('/api/v1/resumes').set('Authorization', bearer(hr.token)).expect(200);
      expect(h.body.data.meta.total).toBe(1);
      expect(String(h.body.data.result[0].companyId)).toBe(base.companies.a.toString());
      await request(ctx.server).get('/api/v1/resumes').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server).get('/api/v1/resumes').expect(401);
    });

    it('GET /resumes/:id: chủ hồ sơ và HR đúng công ty xem được; HR công ty khác và người lạ 403; 404', async () => {
      await request(ctx.server).get(`/api/v1/resumes/${resumeId}`).set('Authorization', bearer(user.token)).expect(200);
      await request(ctx.server).get(`/api/v1/resumes/${resumeId}`).set('Authorization', bearer(hr.token)).expect(200);
      await request(ctx.server).get(`/api/v1/resumes/${resumeId}`).set('Authorization', bearer(hr2.token)).expect(403);
      await request(ctx.server)
        .get(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(user2.token))
        .expect(403);
      await request(ctx.server)
        .get(`/api/v1/resumes/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
      await request(ctx.server).get('/api/v1/resumes/xyz').set('Authorization', bearer(admin.token)).expect(404);
    });

    it('PATCH /resumes/:id: đổi trạng thái có lịch sử; 400 status lạ; HR công ty khác 403; ứng viên 403', async () => {
      await request(ctx.server)
        .patch(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr.token))
        .send({ status: 'HACKED' })
        .expect(400);
      await request(ctx.server)
        .patch(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr2.token))
        .send({ status: 'APPROVED' })
        .expect(403);
      await request(ctx.server)
        .patch(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(user.token))
        .send({ status: 'APPROVED' })
        .expect(403);
      await request(ctx.server)
        .patch(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr.token))
        .send({ status: 'APPROVED' })
        .expect(200);
      const doc = await ctx.conn.db.collection('resumes').findOne({ _id: new Types.ObjectId(resumeId) });
      expect(doc.status).toBe('APPROVED');
      expect(doc.history.map((h: any) => h.status)).toEqual(['PENDING', 'APPROVED']);
      await request(ctx.server)
        .patch(`/api/v1/resumes/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .send({ status: 'APPROVED' })
        .expect(404);
    });

    it('DELETE /resumes/:id: HR công ty khác 403; xoá mềm; 404 lần sau', async () => {
      await request(ctx.server)
        .delete(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr2.token))
        .expect(403);
      await request(ctx.server)
        .delete(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr.token))
        .expect(200);
      await request(ctx.server)
        .delete(`/api/v1/resumes/${resumeId}`)
        .set('Authorization', bearer(hr.token))
        .expect(404);
      const mine = await request(ctx.server)
        .get('/api/v1/resumes/by-user')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(mine.body.data.meta.total).toBe(0);
    });
  });
});
