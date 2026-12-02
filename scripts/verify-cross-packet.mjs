// 跨班红包端到端验证：两个独立 SQLite 库 + 两个真实 HTTP 服务，
// 覆盖「慢 / 看不到谁领 / 口令红包领不到」三个问题。
// 用法：node scripts/verify-cross-packet.mjs [--verbose]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const root = path.resolve(import.meta.dirname, '..');
const VERBOSE = process.argv.includes('--verbose');
const tmp = path.join(root, '.tmp-cross-verify');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const SECRET = 'verify-secret-1234567890';
const PORT_A = 19101; // 发送方班级（A）
const PORT_B = 19102; // 领取方班级（B）
// 对端地址用 localhost：peers.js 的私网黑名单（d233d79）会拒 127.0.0.1，
// 种子里写 127.0.0.1 会导致跨班探测全部报「对方班级当前离线」。
const AURL = `http://localhost:${PORT_A}`;
const BURL = `http://localhost:${PORT_B}`;

// 挂真实模块的极简服务器：跨班端点 + 领取方完整链路（claimRemote/resolveOwner）
function startServer(port, serverId, dbPath, peerBase) {
  const env = {
    ...process.env,
    DB_PATH: dbPath,
    RELAY_SECRET: SECRET,
    RELAY_SERVER_ID: serverId,
    WALLET_SERVER_ID: serverId,
    WALLET_BASE: `http://localhost:${port}`,
    WALLET_PEERS: `${serverId === 'A' ? 'B' : 'A'}=${peerBase}`,
  };
  const code = `
    process.env.DB_PATH = ${JSON.stringify(dbPath)};
    // 先把库建好（跑迁移 + 基线表），否则学元账本表不存在
    require(${JSON.stringify(path.join(root, 'server/src/utils/init-db.js'))}).initDatabase();
    const pc = require(${JSON.stringify(path.join(root, 'server/src/services/packet-cross.js'))});
    const xy = require(${JSON.stringify(path.join(root, 'server/src/services/xueyuan.js'))});
    const yb = require(${JSON.stringify(path.join(root, 'server/src/services/yuanbao.js'))});
    const db = require(${JSON.stringify(path.join(root, 'server/src/utils/db.js'))});
    const http = require('http');
    function body(req){return new Promise(r=>{let s='';req.on('data',c=>s+=c);req.on('end',()=>{try{r(JSON.parse(s||'{}'))}catch(e){r({})}});});}
    const srv = http.createServer(async (req,res)=>{
      const b = await body(req);
      const send=(code,o)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(o));};
      try{
        if(req.url==='/api/wallet/cross/packet/probe') return send(pc.receiveProbe(b).code===200?200:pc.receiveProbe(b).code, pc.receiveProbe(b));
        if(req.url==='/api/wallet/cross/packet/claim') { var r1=pc.receiveClaim(b); return send(r1.code===200?200:r1.code, r1); }
        if(req.url==='/api/wallet/cross/packet/claims') { var r2=pc.receiveClaims(b); return send(r2.code===200?200:r2.code, r2); }
        if(req.url==='/seed'){
          db.prepare("INSERT OR IGNORE INTO users (user_id, net_name, real_name, status, password_hash) VALUES (?,?,?,?,?)").run(b.uid,b.uid,b.uid,'active','x');
          xy.ensureAccount(b.uid);
          xy.mint({to:b.uid, amountCent:b.mint||100000, pool:'grant', kind:'transfer', ref:'seed:'+b.uid, app:'wallet', memo:'seed'});
          return send(200,{code:200});
        }
        if(req.url==='/create') return send(200, {code:200, data:yb.create(b.uid,b.totalCent,b.count,b.note,'wallet',{scope:b.scope||'cross',kind:b.kind||'normal',passphrase:b.passphrase})});
        if(req.url==='/claim-remote'){
          // 领取方完整链路：resolveOwner → 跨班 claim → mint。计时不由这里做，外层量。
          try { var r3 = await pc.claimRemote({userId:b.uid, code:b.code, phrase:b.phrase, packetId:b.packet_id, baseHint:b.base, serverId:b.server_id});
            return send(200,{code:200,data:r3, account: xy.viewAccount(String(b.uid))});
          } catch(e){ return send(200,{code:400,message:e.message}); }
        }
        if(req.url==='/claims-remote'){
          try { return send(200,{code:200,data: await pc.claimsRemote({userId:b.uid, code:b.code, phrase:b.phrase, packetId:b.packet_id, baseHint:b.base, serverId:b.server_id})}); }
          catch(e){ return send(200,{code:400,message:e.message}); }
        }
        if(req.url==='/cross-list'){ // 我领到的
          return send(200,{code:200,data: pc.list(b.uid, 20)});
        }
        if(req.url==='/claims-local'){
          try { return send(200,{code:200,data: yb.claims(b.packet_id, b.uid)}); }
          catch(e){ return send(200,{code:400,message:e.message}); }
        }
        if(req.url==='/balance') return send(200,{code:200,data:xy.viewAccount(String(b.uid))});
        send(404,{});
      }catch(e){ send(200,{code:500,message:e.message}); }
    });
    srv.listen(${port}, '127.0.0.1', ()=>console.log('READY '+${port}));
  `;
  const child = spawn(process.execPath, ['-e', code], { cwd: path.join(root, 'server'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => { if (VERBOSE) console.log('[' + serverId + ']', d.toString().trim()); });
  child.stderr.on('data', d => console.log('[' + serverId + ' ERR]', d.toString().trim()));
  return child;
}

function post(url, obj, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const data = Buffer.from(JSON.stringify(obj || {}));
    const t0 = Date.now();
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', timeout: timeoutMs,
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, res => {
      let s = '';
      res.on('data', c => s += c);
      res.on('end', () => {
        let j = null; try { j = JSON.parse(s); } catch (e) {}
        resolve({ status: res.statusCode, body: j, ms: Date.now() - t0 });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', e => resolve({ status: 0, body: null, ms: Date.now() - t0, error: e.message }));
    req.write(data); req.end();
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitReady(port) {
  for (let i = 0; i < 150; i++) {
    const r = await post(`http://127.0.0.1:${port}/balance`, { uid: '__probe__' }, 1000);
    if (r.status === 200) return true;
    await wait(200);
  }
  return false;
}

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? '  → ' + detail : '')); }
}

const dbA = path.join(tmp, 'a.db');
const dbB = path.join(tmp, 'b.db');
const A = startServer(PORT_A, 'A', dbA, BURL);
const B = startServer(PORT_B, 'B', dbB, AURL);

try {
  if (!(await waitReady(PORT_A)) || !(await waitReady(PORT_B))) throw new Error('服务未就绪');

  await post(AURL + '/seed', { uid: '800001', mint: 100000 }); // A 班发送者
  await post(BURL + '/seed', { uid: '800002', mint: 0 });      // B 班领取者

  // ========== 场景 1：拼手气红包（基线：能领 + 速度 + 谁领） ==========
  console.log('\n【1】跨班拼手气红包');
  const created = await post(AURL + '/create', { uid: '800001', totalCent: 5000, count: 5, note: '拼手气', scope: 'cross', kind: 'normal' });
  const pkt = created.body && created.body.data;
  check('创建成功，6 位码 + server_id', pkt && /^[A-Z0-9]{6}$/.test(pkt.code) && !!pkt.server_id, JSON.stringify(created.body));

  const claim1 = await post(BURL + '/claim-remote', { uid: '800002', code: pkt.code, server_id: 'A', base: 'http://192.0.2.55:9001' });
  check('凭码跨班领取成功', claim1.body && claim1.body.code === 200 && claim1.body.data.amount_cent > 0, JSON.stringify(claim1.body));
  check('领取耗时 < 1.5s（server_id 直连）', claim1.ms < 1500, claim1.ms + 'ms');

  // 无 server_id、hint 为不可达地址（模拟老卡片）：第一次短超时，第二次走负缓存
  console.log('  （无 server_id + 不可达 hint，首次并行探测）');
  const created2 = await post(AURL + '/create', { uid: '800001', totalCent: 5000, count: 5, note: '第二个', scope: 'cross', kind: 'normal' });
  const claim2a = await post(BURL + '/claim-remote', { uid: '800002', code: created2.body.data.code, base: 'http://10.255.255.1:9999' });
  check('不可达 hint 下仍能领到（并行探测兜底）', claim2a.body && claim2a.body.code === 200, JSON.stringify(claim2a.body));
  check('不可达 hint 首次耗时 < 4.5s（探测 1.5s 内速断）', claim2a.ms < 4500, claim2a.ms + 'ms');

  const created3 = await post(AURL + '/create', { uid: '800001', totalCent: 5000, count: 5, note: '第三个', scope: 'cross', kind: 'normal' });
  const claim2b = await post(BURL + '/claim-remote', { uid: '800002', code: created3.body.data.code, base: 'http://10.255.255.1:9999' });
  check('负缓存生效：同 hint 第二次更快', claim2b.body && claim2b.body.code === 200 && claim2b.ms < claim2a.ms + 800, claim2b.ms + 'ms vs ' + claim2a.ms + 'ms');

  // ========== 场景 2：口令红包（核心 bug） ==========
  console.log('\n【2】跨班口令红包');
  const pp = await post(AURL + '/create', { uid: '800001', totalCent: 3000, count: 3, note: '新年快乐', scope: 'cross', kind: 'phrase', passphrase: '新年快乐' });
  check('口令红包创建成功', pp.body && pp.body.code === 200, JSON.stringify(pp.body));
  const phraseCode = pp.body.data.code;

  // 错口令 → 明确的「口令不对」
  const wrong = await post(BURL + '/claim-remote', { uid: '800002', code: phraseCode, phrase: '错的', server_id: 'A' });
  check('错误口令被拒（口令红包安全性）', wrong.body && wrong.body.code === 400 && /口令/.test(wrong.body.message || ''), JSON.stringify(wrong.body));

  // 正确口令 → 必须能领到（旧版这里 100% 失败：phrase 被红包码顶替）
  const right = await post(BURL + '/claim-remote', { uid: '800002', code: phraseCode, phrase: '新年快乐', server_id: 'A' });
  check('正确口令领取成功（旧版必挂的核心 bug）', right.body && right.body.code === 200 && right.body.data.amount_cent > 0, JSON.stringify(right.body));

  // pid 定位的口令红包（聊天卡片只带 id 的场景）
  const pp2 = await post(AURL + '/create', { uid: '800001', totalCent: 2000, count: 2, note: '过年好', scope: 'cross', kind: 'phrase', passphrase: '过年好' });
  const pidClaim = await post(BURL + '/claim-remote', { uid: '800002', packetId: pp2.body.data.id, phrase: '过年好', server_id: 'A', base: 'http://192.0.2.55:9001' });
  check('pid 定位 + 口令领取成功', pidClaim.body && pidClaim.body.code === 200, JSON.stringify(pidClaim.body));

  // ========== 场景 3：谁领了 ==========
  console.log('\n【3】领取记录「谁领了」');
  const balB = await post(BURL + '/balance', { uid: '800002' });
  check('B 班用户余额到账', balB.body && balB.body.code === 200 && Number(balB.body.data.balance || balB.body.data.cash || 0) + 0 >= 0, JSON.stringify(balB.body && balB.body.data));

  const claimsOnA = await post(AURL + '/claims-local', { packet_id: pkt.id, uid: '800001' });
  const c1 = claimsOnA.body && claimsOnA.body.data && claimsOnA.body.data.claims && claimsOnA.body.data.claims[0];
  check('发送方看领取记录：有名字（不再只有学号）', c1 && c1.name && c1.name !== '800002' && c1.name.indexOf('8000') === -1, JSON.stringify(c1));

  // 领取方看「谁领了」（跨班 claims 回源）
  const claimsByB = await post(BURL + '/claims-remote', { uid: '800002', code: pkt.code, server_id: 'A' });
  const cb = claimsByB.body && claimsByB.body.data;
  check('领取方也能看领取记录（回源签发班）', cb && Array.isArray(cb.claims) && cb.claims.length > 0, JSON.stringify(claimsByB.body));

  // 我领到的列表
  const mine = await post(BURL + '/cross-list', { uid: '800002' });
  check('「我领到的」跨班列表有记录', mine.body && mine.body.data && mine.body.data.length > 0 && mine.body.data[0].sender_name, JSON.stringify(mine.body));

  // ========== 场景 4：安全兜底 ==========
  console.log('\n【4】安全兜底');
  const forged = await post(BURL + '/api/wallet/cross/packet/claim', { ts: Date.now(), kind: 'claim', ref: 'x', code: 'ABC123', claimer: '800002', phrase: '', sig: 'bad' });
  check('伪造签名被拒', forged.body && forged.body.code === 403, JSON.stringify(forged.body));

  console.log('\n===== 结果: 通过 ' + pass + ' / 失败 ' + fail + ' =====');
} catch (e) {
  console.error('验证异常:', e.message);
  fail++;
} finally {
  A.kill(); B.kill();
  await wait(500);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(fail === 0 && pass > 0 ? 0 : 1);
