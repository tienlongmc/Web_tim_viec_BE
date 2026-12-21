import { Controller, Get, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Connection } from 'mongoose';
import { Response } from 'express';
import { Public } from 'src/decorator/customize';

/** GET /api/health (và /api/v1/health): dùng cho pm2/uptime monitor/load balancer. */
@ApiTags('health')
@Controller({ path: 'health', version: [VERSION_NEUTRAL, '1'] })
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  @Public()
  @SkipThrottle()
  async check(@Res({ passthrough: true }) res: Response) {
    const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    let db = states[this.connection.readyState] ?? 'unknown';
    if (this.connection.readyState === 1) {
      try {
        await this.connection.db.admin().ping();
      } catch {
        db = 'unreachable';
      }
    }
    const ok = db === 'connected';
    res.status(ok ? 200 : 503);
    return {
      status: ok ? 'ok' : 'error',
      db,
      uptime: Math.round(process.uptime()),
      memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
      timestamp: new Date().toISOString(),
    };
  }
}
