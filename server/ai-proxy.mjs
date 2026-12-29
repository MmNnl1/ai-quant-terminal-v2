// 固定 AI 通道后端代理（客户无感使用，密钥不暴露）
// 部署：AMD_API_KEY=你的Key ALLOWED_ORIGIN=https://你的页面域名 node server/ai-proxy.mjs
// 密钥只放服务器环境变量，绝不写进公开页面或仓库。仓库只放本文件和占位示例。
import http from 'node:http';

const PORT = process.env.PORT || 8787;
const AMD_API_KEY = process.env.AMD_API_KEY || '';
const AMD_BASE = (process.env.AMD_BASE || 'https://developer.amd.com.cn/radeon/api/v1').replace(/\/+$/, '');
const AMD_MODEL = process.env.AMD_MODEL || 'DeepSeek-V4.1-Flash';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const PERSONA = '你是一位常年实盘交易的老交易员：读过很多交易经典（趋势跟踪、价格行为、仓位管理、交易心理），有完整的交易知识体系，经历过牛熊和爆仓教训。你不预测、不喊单、不追涨杀跌；先看大势和位置，再看信号质量，最后算盈亏比和风险。没把握就坚决不下单，宁可错过不可做错。你自己独立决策：下单还是不下单，你说了算，并给出明确理由。只依据给你的真实数据，不编造消息，不保证收益。';

// 简单限流：每 IP 每分钟 10 次，防止固定通道被刷爆额度。生产环境再加账号鉴权和配额。
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now(), win = Math.floor(now / 60000);
  const rec = hits.get(ip);
  if (!rec || rec.win !== win) { hits.set(ip, { win, n: 1 }); return false; }
  return ++rec.n > 10;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST' || !req.url.startsWith('/api/ai-decision')) return send(404, { error: 'not found' });
  if (!AMD_API_KEY) return send(500, { error: 'server missing AMD_API_KEY' });
  if (rateLimited(req.socket.remoteAddress || 'unknown')) return send(429, { error: 'rate limited' });
  let body = '';
  req.on('data', c => { body += c; if (body.length > 30000) req.destroy(); });
  req.on('end', async () => {
    try {
      const { prompt } = JSON.parse(body || '{}');
      if (!prompt || typeof prompt !== 'string' || prompt.length > 20000) return send(400, { error: 'bad prompt' });
      const r = await fetch(AMD_BASE + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + AMD_API_KEY },
        body: JSON.stringify({ model: AMD_MODEL, temperature: 0.4, max_tokens: 1200,
          messages: [{ role: 'system', content: PERSONA }, { role: 'user', content: prompt }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(502, { error: 'upstream ' + r.status });
      const text = j?.choices?.[0]?.message?.content || '';
      if (!text) return send(502, { error: 'empty upstream response' });
      send(200, { text });
    } catch (e) { send(500, { error: 'proxy error' }); }
  });
});
server.listen(PORT, () => console.log('ai-proxy listening on', PORT));
