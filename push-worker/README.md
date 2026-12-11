# 健身空间 · 免费后台推送服务（Cloudflare Workers）

用于支持 iPhone 主屏幕 PWA 在切去刷抖音/微信时，**完全不跳转**即可在休满 3 分钟（或倒计时结束）准时弹出顶部横幅提醒。

- **费用**：完全免费（Cloudflare Workers Free Plan，含 SQLite Durable Objects Alarms，每日 10 万次免费额度，无需绑定信用卡）。
- **隐私**：不存任何训练记录，仅在休息倒计时期间临时保存单次推送订阅，到点推送或取消后立即删除。

## 3 步部署（约 2 分钟）

1. 在 `push-worker` 目录生成 VAPID 密钥对：
   ```powershell
   node generate-vapid.mjs
   ```
2. 登录 Cloudflare 并写入密钥：
   ```powershell
   npx wrangler login
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   ```
3. 一键部署上线：
   ```powershell
   npx wrangler deploy
   ```

部署后会得到一个 `https://fitness-space-push.<你的子域>.workers.dev` 地址，把它填进「健身空间」右上角 **🔔 提醒设置** 里，点「开启后台横幅推送」即可生效！
