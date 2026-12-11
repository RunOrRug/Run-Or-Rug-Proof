// Run or Rug — checks a show's proof log against the Solana blockchain.
// Used by the verify page (index.html) and the command line (verify.js). Needs fair.js and generator.js.
//
// For every chart and every draw it checks:
//   1. the lock was written down BEFORE the deciding block existed (target slot = lock slot + AHEAD_SLOTS)
//   2. the block used really is the first block at or after the target slot   (asks Solana: getBlocks)
//   3. the block hash in the log is that block's real hash                       (asks Solana: getBlock)
//   4. charts: generator.js turns that hash into the exact same chart, numbers and answer
//      draws:  fair.js turns that hash into the exact same winner from the locked list
// and it flags anything a host could use to re-roll: a chart or draw repeated after Undo, or charts from a file.

(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const fair = node ? require('./fair') : root.RRFair;
  const gen = node ? require('./generator') : root.RRGenerator;

  // urls: one Solana RPC address or a list. If one refuses (some block requests from websites) or is down,
  // the next one is tried, and the one that works is kept. rpc.used says which one answered.
  function makeRpc(urls, fetchFn) {
    const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
    let at = 0, last = 0, id = 0;
    const rpc = async function (method, params) {
      let lastErr;
      while (at < list.length) {
        const url = list[at];
        for (let tries = 0; tries < 3; tries++) {
          const wait = Math.max(0, last + 180 - Date.now()); // stay under public rate limits
          if (wait) await new Promise((r) => setTimeout(r, wait));
          last = Date.now();
          try {
            const res = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
            if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500 * (tries + 1))); continue; }
            let j; try { j = await res.json(); } catch { throw new Error(`HTTP ${res.status}`); }
            if (j.error) {
              // real Solana answers (negative codes, e.g. a skipped slot) are returned as errors; anything else means "this server won't help"
              if (typeof j.error.code === 'number' && j.error.code < 0) throw Object.assign(new Error(j.error.message), { solana: true });
              throw new Error(j.error.message || `HTTP ${res.status}`);
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            rpc.used = url;
            return j.result;
          } catch (e) {
            if (e.solana) throw e;
            lastErr = e;
            if (/forbidden|denied|unauthori|not available|403|401/i.test(e.message)) break; // refused: go to the next server
            await new Promise((r) => setTimeout(r, 600 * (tries + 1)));
          }
        }
        at++; // this server didn't work, try the next
      }
      throw new Error(`no Solana server answered (${lastErr ? lastErr.message : 'none set'})`);
    };
    return rpc;
  }

  // the first block at or after targetSlot, as Solana itself reports it
  async function firstBlock(rpc, targetSlot) {
    const slots = await rpc('getBlocks', [targetSlot, targetSlot + 200, { commitment: 'finalized' }]);
    if (!slots || !slots.length) throw new Error(`no finalized block found after slot ${targetSlot}`);
    const b = await rpc('getBlock', [slots[0], { commitment: 'finalized', transactionDetails: 'none', rewards: false, maxSupportedTransactionVersion: 0 }]);
    return { slot: slots[0], blockhash: b.blockhash, blockTime: b.blockTime };
  }

  // log = the downloaded proof log. codeFiles = { 'fair.js': sha256, 'generator.js': sha256 } of the code you are running.
  // onItem(item) is called for every result: { round, kind, title, checks: [{ ok, text }], chart?, draw? }
  async function verifyLog(log, { rpcUrl, fetchFn, codeFiles, onItem }) {
    const rpc = makeRpc(rpcUrl, fetchFn || fetch);
    verifyLog.rpc = rpc;
    const emit = (it) => { it.ok = it.checks.every((c) => c.ok !== false); if (onItem) onItem(it); return it; };
    const items = [];
    const ev = log.events || [];
    const ahead = (log.code && log.code.aheadSlots) || fair.AHEAD_SLOTS;

    // 0. same code?
    const codeChecks = [];
    for (const f of ['fair.js', 'generator.js']) {
      const want = log.code && log.code.files && log.code.files[f], have = codeFiles && codeFiles[f];
      codeChecks.push({ ok: !!want && want === have, text: `${f} fingerprint on stream ${want ? want.slice(0, 12) : '?'} · this page's copy ${have ? have.slice(0, 12) : '?'}` });
    }
    const starts = ev.filter((e) => e.type === 'code' || e.type === 'show-start');
    const otherCode = starts.filter((e) => e.files && (e.files['fair.js'] !== log.code.files['fair.js'] || e.files['generator.js'] !== log.code.files['generator.js']));
    codeChecks.push({ ok: otherCode.length === 0, text: otherCode.length ? `the code changed during the show (${otherCode.length}× a different fingerprint)` : `the same code ran the whole show (${starts.length} start${starts.length === 1 ? '' : 's'} logged)` });
    items.push(emit({ kind: 'code', title: 'The code', checks: codeChecks }));

    // re-roll detection: what happened since the last undo
    const undoAt = ev.map((e, i) => (e.type === 'undo' ? i : -1)).filter((i) => i >= 0);
    const undoBetween = (a, b) => undoAt.some((u) => u > a && u < b);

    const modeFile = ev.filter((e) => e.type === 'chart-mode' && e.mode === 'file');
    if (modeFile.length) items.push(emit({ kind: 'warn', title: 'Chart source', checks: [{ ok: false, text: 'the host switched charts to a hand-picked file during this show' }] }));

    const seenChart = {}, seenDrawEnd = {};
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type === 'undo') {
        items.push(emit({ kind: 'undo', round: e.to && e.to.round, title: `Host pressed Undo (${e.from.phase}, round ${e.from.round} → ${e.to.phase}, round ${e.to.round})`, checks: [{ ok: null, text: 'shown so you can see it; a chart or draw that gets done again after this is flagged below' }] }));
        continue;
      }
      if (e.type === 'redraw') {
        items.push(emit({ kind: 'redraw', round: e.round, title: `Round ${e.round}: redraw`, checks: [{ ok: null, text: `entry #${e.entry} ${e.reason}; the next draw uses a new future block` }] }));
        continue;
      }
      if (e.type !== 'chart' && e.type !== 'draw') continue;
      const isChart = e.type === 'chart';
      const lockIdx = (() => { for (let j = i - 1; j >= 0; j--) if (ev[j].type === e.type + '-lock' && ev[j].round === e.round) return j; return -1; })();
      const lock = ev[lockIdx];
      const checks = [];
      const item = { kind: e.type, round: e.round, title: isChart ? `Round ${e.round} chart · ${e.tier}` : `Round ${e.round} draw`, checks, event: e };

      if (e.test) { checks.push({ ok: false, text: 'made with a TEST block (practice), not a real Solana block' }); items.push(emit(item)); continue; }

      // 1. locked first, decided by a future block
      checks.push({ ok: !!lock, text: lock ? `locked at slot ${lock.lockSlot.toLocaleString('en-US')} (${lock.at.slice(11, 19)} UTC), shown on stream` : 'no lock was written down before this' });
      if (lock) checks.push({ ok: lock.targetSlot === lock.lockSlot + ahead && e.targetSlot === lock.targetSlot && e.lockSlot === lock.lockSlot, text: `decided by the first block at or after slot ${lock.targetSlot.toLocaleString('en-US')} (lock + ${ahead})` });

      // 2 + 3. ask Solana
      let real = null;
      try {
        real = await firstBlock(rpc, e.targetSlot);
        checks.push({ ok: real.slot === e.slot, text: `Solana says the first block from slot ${e.targetSlot.toLocaleString('en-US')} is ${real.slot.toLocaleString('en-US')}${real.slot === e.slot ? '' : ` (log says ${e.slot})`}`, slot: real.slot });
        checks.push({ ok: real.blockhash === e.blockhash, text: `its hash is ${real.blockhash.slice(0, 10)}…${real.blockhash === e.blockhash ? ', same as on stream' : `, NOT ${e.blockhash.slice(0, 10)}… from the log`}` });
        if (lock && real.blockTime) {
          const lockT = Date.parse(lock.at) / 1000, gap = real.blockTime - lockT;
          checks.push({ ok: gap > -2, text: gap > -2 ? `that block was made ${Math.max(0, Math.round(gap))}s after the lock, so nobody could know it at the lock` : `that block is ${Math.round(-gap)}s OLDER than the lock` });
        }
      } catch (err) {
        checks.push({ ok: false, text: `couldn't ask Solana: ${err.message}` });
      }
      const hash = real ? real.blockhash : e.blockhash;

      // 4. recompute
      if (isChart) {
        const c = gen.generateCoin(e.tier, hash, e.round);
        const ans = c.mc24h > c.cutoffMc ? 'RUN' : 'RUG';
        checks.push({ ok: c.cutoffMc === e.cutoffMc && c.mc24h === e.mc24h && c.ticker === e.ticker, text: `generator.js makes $${c.ticker}: cut-off $${c.cutoffMc.toLocaleString('en-US')} → 24h $${c.mc24h.toLocaleString('en-US')}` + (c.cutoffMc === e.cutoffMc && c.mc24h === e.mc24h && c.ticker === e.ticker ? ', same as on stream' : `, but the stream showed $${e.ticker} $${e.cutoffMc.toLocaleString('en-US')} → $${e.mc24h.toLocaleString('en-US')}`) });
        const rev = ev.find((x, j) => j > i && x.type === 'reveal' && x.round === e.round);
        checks.push({ ok: ans === e.answer && (!rev || rev.outcome === ans), text: `answer: ${ans}${rev ? ` · revealed on stream as ${rev.outcome}` : ''}` });
        if (seenChart[e.round] != null) checks.push({ ok: false, text: undoBetween(seenChart[e.round], i) ? 'this round\'s chart was made AGAIN after an Undo (a re-roll)' : 'this round got a second chart' });
        seenChart[e.round] = i;
        item.chart = c;
      } else {
        const pool = (lock && lock.pool) || [];
        const ns = pool.map((p) => p.n);
        checks.push({ ok: pool.length > 0 && pool.length === e.poolSize && new Set(ns).size === ns.length, text: `${pool.length} players were locked into the draw (list below)` });
        if (pool.length) {
          const { index, hex } = fair.pickIndex(hash, pool.length);
          const w = pool[index];
          checks.push({ ok: w && w.n === e.entry, text: `sha256(hash) mod ${pool.length} = ${index} → entry #${w ? w.n : '?'} ${w ? w.kick : ''}${w && w.n === e.entry ? ', same winner as on stream' : ` (stream picked #${e.entry})`}` });
          item.draw = { pool, index, hex, winner: w };
        }
        // a second draw for the same round must be explained by a redraw (winner didn't follow)
        if (seenDrawEnd[e.round] != null) {
          const prev = seenDrawEnd[e.round];
          const redraw = ev.some((x, j) => j > prev && j < i && x.type === 'redraw' && x.round === e.round);
          const undone = undoBetween(prev, i);
          checks.push({ ok: redraw && !undone, text: undone ? 'this draw was done AGAIN after an Undo (a re-roll)' : redraw ? 'redraw after the winner didn\'t follow' : 'a second draw without a redraw reason' });
        }
        seenDrawEnd[e.round] = i;
      }
      items.push(emit(item));
    }

    const fin = ev.filter((e) => e.type === 'final').pop();
    if (fin) items.push(emit({ kind: 'final', title: 'Payouts', checks: [{ ok: null, text: `${(fin.paid || []).length} payments listed in the log` }], final: fin }));
    return items;
  }

  const api = { verifyLog, makeRpc, firstBlock };
  if (node) module.exports = api; else root.RRVerify = api;
})(typeof self !== 'undefined' ? self : this);
