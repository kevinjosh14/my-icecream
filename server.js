'use strict';
// Forecast Scoops backend: no npm packages needed (Node 18+).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

// Tiny .env loader (so you can keep secrets in a .env file locally)
try {
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const PORT = +process.env.PORT || 3000;
const ADMIN = process.env.ADMIN_PASSWORD || '';              // required to open /admin
const OWNER = (process.env.OWNER_PHONE || '919043958064').replace(/\D/g, '');
const CMB = process.env.CALLMEBOT_KEY || '';                 // CallMeBot API key (stays secret on the server)
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '', TG_CHAT = process.env.TELEGRAM_CHAT_ID || '';   // free Telegram alerts
const TG_API = process.env.TELEGRAM_API || 'https://api.telegram.org';
const ORIGIN = process.env.ALLOWED_ORIGIN || '';             // only needed if the website is hosted elsewhere (e.g. GitHub Pages)
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');

// Menu: must match the website (indexes are sent, prices are calculated here, not trusted from the browser)
const FL = ['Sunny Mango', 'Monsoon Pistachio', 'Fog Vanilla Bean', 'Thunder Blackberry', 'Snowfall Coconut', 'Rosé Dusk', 'Heatwave Chilli-Lime', 'Aurora Blueberry', 'Drizzle Chai', 'Hailstorm Mint Choc'];
const TY = [['Cone', 2], ['Cup', 2.2], ['Waffle bowl', 2.8], ['Stick', 1.5], ['Sandwich', 2.6], ['Sundae', 3.5]];
const SY = ['Caramel', 'Chocolate', 'Strawberry', 'Mint'];
const TP = ['Sprinkles', 'Cherry', 'Nuts', 'Stars', 'Marshmallow', 'Wafer stick', 'Choc chips', 'Gummy bears', 'Coconut flakes'];
const SZ = ['Sea salt', 'Chilli-lime', 'Cinnamon', 'Matcha dust', 'Black pepper'];
const STATUS = ['new', 'preparing', 'out', 'delivered', 'cancelled'];

// Storage: a JSON file (simple). Free hosts may erase files on restart, so your WhatsApp copy is the permanent record.
fs.mkdirSync(DATA, { recursive: true });
const FILE = path.join(DATA, 'orders.json');
let orders = [];
try { orders = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
const save = () => { const t = FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(orders)); fs.renameSync(t, FILE); };

const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const idx = (a, max, lim = 99) => Array.isArray(a) ? [...new Set(a.map(Number))].filter(i => Number.isInteger(i) && i >= 0 && i < max).slice(0, lim) : [];

function build(b) {
  const name = clean(b.name, 60), phone = clean(b.phone, 20).replace(/[^\d+]/g, ''), hn = clean(b.hn, 30),
    str = clean(b.str, 80), area = clean(b.area, 80), city = clean(b.city, 50), pin = clean(b.pin, 6);
  if (!name || !hn || !str || !city) return { err: 'Please fill in your name, house no., street and city.' };
  if (phone.replace(/\D/g, '').length < 10) return { err: 'Please enter a valid phone number.' };
  if (!/^\d{6}$/.test(pin)) return { err: 'Please enter a 6-digit PIN code.' };
  const s = idx(b.s, FL.length, 3);
  if (!s.length) return { err: 'Please choose at least one scoop.' };
  const ty = Number(b.ty);
  if (!Number.isInteger(ty) || ty < 0 || ty >= TY.length) return { err: 'Invalid serving style.' };
  const d = b.d === null || b.d === undefined ? null : Number(b.d);
  if (d !== null && !(Number.isInteger(d) && d >= 0 && d < SY.length)) return { err: 'Invalid drizzle.' };
  const t = idx(b.t, TP.length), z = idx(b.z, SZ.length);
  const sz = [0.8, 1, 1.3].includes(Number(b.sz)) ? Number(b.sz) : 1;
  const q = Math.min(9, Math.max(1, parseInt(b.q) || 1));
  const pay = ['Cash on delivery', 'Card', 'UPI'].includes(b.pay) ? b.pay : 'Cash on delivery';
  const sub = (TY[ty][1] + s.length * 1.5 + (d !== null ? 0.5 : 0) + t.length * 0.4 + z.length * 0.3) * sz * q;
  const total = Math.round((sub * 1.05 + 1.5) * 100) / 100;
  const id = orders.reduce((m, o) => Math.max(m, o.id), 1000) + 1;
  return {
    o: {
      id, created: new Date().toISOString(), status: 'new', name, phone,
      address: { hn, str, area, city, pin },
      item: { style: TY[ty][0], flavours: s.map(i => FL[i]), drizzle: d !== null ? SY[d] : 'None',
        toppings: t.map(i => TP[i]), seasonings: z.map(i => SZ[i]),
        size: sz === 0.8 ? 'Small' : sz === 1.3 ? 'Large' : 'Regular', qty: q },
      pay, total
    }
  };
}

function waText(o) {
  const a = o.address, i = o.item, L = a => a.length ? a.join(', ') : 'None';
  return ['🍦 NEW ORDER #FS-' + o.id, '', 'Item: ' + i.qty + ' x ' + i.size + ' ' + i.style, 'Flavours: ' + i.flavours.join(', '),
    'Drizzle: ' + i.drizzle, 'Toppings: ' + L(i.toppings), 'Seasonings: ' + L(i.seasonings), '',
    'Name: ' + o.name, 'Phone: ' + o.phone,
    'Address: House no. ' + a.hn + ', ' + a.str + (a.area ? ', ' + a.area : '') + ', ' + a.city + ' - ' + a.pin, '',
    'Payment: ' + o.pay + (o.pay === 'Cash on delivery' ? ' (collect $' + o.total.toFixed(2) + ')' : ' (not verified, please confirm)'),
    'Total: $' + o.total.toFixed(2)].join('\n');
}

async function notify(o) {
  if (!CMB) { console.log('[notify] CALLMEBOT_KEY not set, skipping WhatsApp for order', o.id); return; }
  try {
    const u = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent('+' + OWNER) +
      '&text=' + encodeURIComponent(waText(o)) + '&apikey=' + encodeURIComponent(CMB);
    const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) console.error('[notify] WhatsApp failed', r.status);
  } catch (e) { console.error('[notify] WhatsApp error:', e.message); }
}

async function notifyTelegram(o) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    const r = await fetch(TG_API + '/bot' + TG_TOKEN + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text: waText(o) }), signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) console.error('[notify] Telegram failed', r.status);
  } catch (e) { console.error('[notify] Telegram error:', e.message); }
}

// Helpers
const cors = req => {
  const o = req.headers.origin;
  if (ORIGIN === '*') return { 'Access-Control-Allow-Origin': '*' };
  if (ORIGIN && o === ORIGIN) return { 'Access-Control-Allow-Origin': o, Vary: 'Origin' };
  return {};
};
function send(req, res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors(req) });
  res.end(JSON.stringify(obj));
}
function isAdmin(req) {
  if (!ADMIN) return false;
  const h = req.headers.authorization || '', p = h.startsWith('Bearer ') ? h.slice(7) : '';
  const a = Buffer.from(p), b = Buffer.from(ADMIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const hits = new Map();
function limited(ip) {
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  a.push(now); hits.set(ip, a); return a.length > 10;
}
function readBody(req) {
  return new Promise((ok, no) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 20000) { no(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { no(new Error('bad')); } });
    req.on('error', no);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveFile(res, file) {
  const f = path.resolve(PUBLIC, file);
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(f).pipe(res);
}

http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname, qs = new URL(req.url, 'http://x').searchParams;
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors(req), 'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' });
      return res.end();
    }
    if (p === '/health') return send(req, res, 200, { ok: true });

    // Customer places an order
    if (p === '/api/orders' && req.method === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return send(req, res, 429, { error: 'Too many orders. Please try again later.' });
      const r = build(await readBody(req));
      if (r.err) return send(req, res, 400, { error: r.err });
      orders.push(r.o); save(); notify(r.o); notifyTelegram(r.o);
      return send(req, res, 201, { id: r.o.id, total: r.o.total });
    }
    // Customer checks status (needs the order number and last 4 digits of their phone)
    let m = p.match(/^\/api\/orders\/(\d+)$/);
    if (m && req.method === 'GET') {
      const o = orders.find(x => x.id === +m[1]);
      const last4 = (qs.get('phone') || '').replace(/\D/g, '');
      if (!o || last4.length !== 4 || !o.phone.replace(/\D/g, '').endsWith(last4)) return send(req, res, 404, { error: 'Not found' });
      return send(req, res, 200, { status: o.status });
    }
    // Admin
    if (p === '/api/orders' && req.method === 'GET') {
      if (!isAdmin(req)) return send(req, res, 401, { error: 'Unauthorized' });
      return send(req, res, 200, [...orders].reverse().slice(0, 200));
    }
    if (m && req.method === 'PATCH') {
      if (!isAdmin(req)) return send(req, res, 401, { error: 'Unauthorized' });
      const o = orders.find(x => x.id === +m[1]), b = await readBody(req);
      if (!o) return send(req, res, 404, { error: 'Not found' });
      if (!STATUS.includes(b.status)) return send(req, res, 400, { error: 'Bad status' });
      o.status = b.status; save();
      return send(req, res, 200, o);
    }
    // Website files
    if (req.method === 'GET') {
      if (p === '/') return serveFile(res, 'index.html');
      if (p === '/admin') return serveFile(res, 'admin.html');
      return serveFile(res, p.slice(1));
    }
    res.writeHead(405); res.end('Method not allowed');
  } catch (e) {
    send(req, res, e.message === 'bad' || e.message === 'big' ? 400 : 500, { error: 'Request failed' });
  }
}).listen(PORT, () => console.log('Forecast Scoops running on port ' + PORT + (ADMIN ? '' : '  (WARNING: ADMIN_PASSWORD not set, /admin is locked)')));
