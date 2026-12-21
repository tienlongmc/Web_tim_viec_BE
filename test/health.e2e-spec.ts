import { closeTestApp, createTestApp, request, TestCtx } from './helpers';

describe('Health check + định dạng response chung', () => {
  let ctx: TestCtx;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => closeTestApp(ctx));

  it('GET /api/health trả 200 và trạng thái DB', async () => {
    const res = await request(ctx.server).get('/api/health').expect(200);
    expect(res.body.statusCode).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.db).toBe('connected');
    expect(typeof res.body.data.uptime).toBe('number');
  });

  it('GET /api/v1/health cũng hoạt động (đường dẫn có version)', async () => {
    const res = await request(ctx.server).get('/api/v1/health').expect(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('route không tồn tại trả 404 dạng JSON { statusCode, message, error }', async () => {
    const res = await request(ctx.server).get('/api/v1/khong-ton-tai').expect(404);
    expect(res.body.statusCode).toBe(404);
    expect(res.body.error).toBe('Not Found');
    expect(typeof res.body.message).toBe('string');
  });
});
