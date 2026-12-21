/**
 * pm2 production: chế độ cluster, tự khởi động lại khi lỗi/tràn RAM, tắt êm.
 *   npm run build && pm2 startOrReload ecosystem.config.js --env production && pm2 save
 * Biến môi trường đọc từ file .env trên server (KHÔNG ghi bí mật vào file này).
 */
module.exports = {
  apps: [
    {
      name: 'web-tim-viec',
      script: 'dist/main.js',
      exec_mode: 'cluster',
      instances: process.env.PM2_INSTANCES || 2, // 'max' = số nhân CPU; máy ít RAM để 2
      watch: false,
      max_memory_restart: process.env.PM2_MAX_MEMORY || '400M',
      // Giới hạn heap của V8 (MB) thấp hơn max_memory_restart: V8 dọn rác sớm thay vì phình RSS tới ngưỡng
      // làm pm2 khởi động lại. Cache trong RAM đã có giới hạn riêng (CACHE_MAX_MB).
      node_args: `--enable-source-maps --max-old-space-size=${process.env.PM2_MAX_OLD_SPACE_MB || 256}`,
      // Tắt êm: chờ app đóng kết nối HTTP/Mongo (enableShutdownHooks) trước khi kill
      kill_timeout: 10000,
      wait_ready: true, // main.ts gọi process.send('ready') khi đã listen
      listen_timeout: 15000,
      exp_backoff_restart_delay: 200,
      max_restarts: 20,
      merge_logs: true,
      time: true,
      out_file: './logs/out.log',
      error_file: './logs/error.log',
      env: {
        NODE_ENV: 'production',
      },
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
