// In-memory stand-in for the TGCloud runtime, running the REAL tgcloud/endpoints/autonomous_journal.js.
import fs from 'node:fs';
import vm from 'node:vm';

export class EndpointError extends Error { constructor(d) { super(d); this.description = d; } }

export function makeServer() {
  const rows = []; const pages = { __t: 'pages', userId: { name: 'userId' }, pageId: { name: 'pageId' }, rev: { name: 'rev' } };
  const match = (row, cond) => Object.entries(cond || {}).every(([k, v]) => row[k] === v);
  const db = {
    select() { const q = {}; const b = { from() { return b; }, where(c) { q.c = c; return b; }, async get() { const row = rows.find(r => match(r, q.c)); return row ? { ...row } : null; }, async all() { return rows.filter(r => match(r, q.c)).map(r => ({ ...r })); } }; return b; },
    insert() {
      let values = null, target = [];
      const q = {
        values(v) { values = v; return q; },
        onConflictDoNothing({ target: t }) { target = Array.isArray(t) ? t : [t]; return q; },
        returning() { return q; },
        async run() {
          if (target.length && rows.some(r => target.every(c => r[c.name] === values[c.name]))) return [];
          const row = { ...values }; rows.push(row); return [{ ...row }];
        }
      };
      return q;
    },
    update() {
      let values = null, condition = null;
      const q = {
        set(v) { values = v; return q; },
        where(c) { condition = c; return q; },
        returning() { return q; },
        async run() {
          const changed = rows.filter(r => match(r, condition));
          changed.forEach(r => Object.assign(r, values));
          return changed.map(r => ({ ...r }));
        }
      };
      return q;
    }
  };
  const src = fs.readFileSync('tgcloud/endpoints/autonomous_journal.js', 'utf8').replace(/^import .*;\n/gm, '').replace('export default async function', 'async function endpoint');
  const run = vm.runInNewContext(src + '\nendpoint;', { db, EndpointError, eq: (c, v) => ({ [c.name]: v }), and: (...cs) => Object.assign({}, ...cs), userAutonomousJournalPages: pages, requireUser: async ctx => { if (!ctx?.initData?.user?.id) throw new EndpointError('Open Shytphone from Telegram to sync your data.'); return ctx.initData.user.id; }, JSON, Date, Math, Number, Array, Object, String, TextEncoder });
  return {
    rows,
    call: (userId, payload) => run(payload, { initData: { user: userId ? { id: userId } : null } }),
    // Telegram.WebApp.Serverless.call-shaped function for one user
    serverless: userId => ({ call(ep, payload, cb) { if (ep !== 'autonomous_journal') return cb(new Error('unexpected endpoint ' + ep)); run(payload, { initData: { user: { id: userId } } }).then(r => cb(null, { result: r }), e => cb(null, { result: { error: e.description || e.message } })); } })
  };
}
