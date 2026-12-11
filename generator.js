// Generates a coin chart from a Solana block hash, so nobody (not even the host) knows the result in advance,
// and anyone can recreate the exact same chart later from the same block hash and round number.
//
// Each tier behaves differently:
//   Very volatile   — tiny market cap, wild swings, sudden pumps and full rugs
//   Medium volatile — mid market cap, medium moves, could go either way
//   Low volatile    — market cap in the millions, calmer percentage moves
//   King of the Hill — big coin, a bit more drama than bonding
//
// Works in Node (require) and in a browser (window.RRGenerator, load fair.js first).
//
// Charts include momentum (moves tend to continue a little), pumps that often fade, and volume that rises on big moves,
// so a sharp chart reader has a small edge, but it is never certain.

(function (root) {
const fair = (typeof module !== 'undefined' && module.exports) ? require('./fair') : root.RRFair;

const GENERATOR_VERSION = 'gen-2';
const HOURS_BEFORE = 36; // full history (Zoom Out shows all of it; viewers normally see the last 12)
const HOURS_AFTER = 24;
// how much a coin must move in 24h to count, per tier (a RUN of a fresh launch means at least doubling)

const TIERS = {
  'Very volatile':    { start: [5e3, 30e3],   vol: 0.15, jumpP: 0.07, jump: [0.3, 1.5], rugP: 0.008, momentum: 0.18, floor: 600, minUp: 1.0, up: 0.58 },
  'Medium volatile':  { start: [60e3, 400e3], vol: 0.08, jumpP: 0.04, jump: [0.15, 0.5], rugP: 0.0025, momentum: 0.15, floor: 5e3, minUp: 0.5, up: 0.55 },
  'Low volatile':     { start: [1e6, 6e6],    vol: 0.05, jumpP: 0.025, jump: [0.08, 0.3], rugP: 0.0005, momentum: 0.12, floor: 1e5, minUp: 0.3, up: 0.5 },
  'King of the Hill': { start: [3e6, 15e6],   vol: 0.06, jumpP: 0.03, jump: [0.1, 0.4], rugP: 0.0008, momentum: 0.14, floor: 2e5, minUp: 0.4, up: 0.5 }
};

const WORDS = ['MOON', 'CAT', 'DOG', 'PEPE', 'FROG', 'APE', 'BONK', 'WIF', 'CHAD', 'GIGA', 'SOL', 'PUMP', 'BASED', 'TURBO', 'ROCKET', 'SHIB', 'GOAT', 'DEGEN', 'BULL', 'BEAR', 'KING', 'MEME', 'ZOOM', 'NEKO', 'BABY', 'MEGA', 'COPE', 'HODL', 'WAGMI', 'GM'];

// small, fast, seedable random number generator (sfc32)
// older saved shows used these names
const OLD_NAMES = { 'Fresh launch': 'Very volatile', 'Trending': 'Medium volatile', 'Bonding': 'Low volatile' };

function rng(seedHex) {
  let a = parseInt(seedHex.slice(0, 8), 16) >>> 0, b = parseInt(seedHex.slice(8, 16), 16) >>> 0;
  let c = parseInt(seedHex.slice(16, 24), 16) >>> 0, d = parseInt(seedHex.slice(24, 32), 16) >>> 0;
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); d = (d + 1) | 0;
    const r = (t + d) | 0; c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}

function generateOnce(tier, seedHex) {
  const p = TIERS[OLD_NAMES[tier] || tier] || TIERS['Medium volatile'];
  const r = rng(seedHex);
  const gauss = () => { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const between = ([lo, hi]) => lo * Math.pow(hi / lo, r());

  const n = HOURS_BEFORE + HOURS_AFTER;
  const chart = [], volume = [];
  let mc = between(p.start), last = 0, recentPump = 0;
  for (let i = 0; i <= n; i++) {
    // log-returns with no built-in drift: up and down are equally likely on average
    let lr = p.momentum * last + p.vol * gauss();
    // pumps that often fade: after a big run-up, lean slightly down
    if (recentPump > 0.5) lr -= p.vol * 0.4;
    if (r() < p.jumpP) lr += (r() < p.up ? 1 : -1) * Math.log(1 + between(p.jump)); // pumps slightly more common than dumps, to balance out rugs // sudden pump or dump
    if (r() < p.rugP) lr = Math.log(0.05 + r() * 0.2);                             // rug: −75% to −95% in an hour
    mc = Math.max(p.floor * (0.5 + r()), mc * Math.exp(lr));
    last = lr;
    recentPump = recentPump * 0.8 + lr;
    chart.push(Math.round(mc));
    volume.push(Math.round(mc * (0.02 + Math.abs(lr) * (1.5 + r() * 2))));
  }
  const name = WORDS[Math.floor(r() * WORDS.length)] + (r() < 0.5 ? WORDS[Math.floor(r() * WORDS.length)] : '');
  return { chart, volume, name };
}

// tier + Solana block hash + round number → the same chart every time
function generateCoin(tier, blockhash, round) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const seed = fair.sha256hex(`${GENERATOR_VERSION}|${blockhash}|${round}|${tier}|${attempt}`);
    const { chart, volume, name } = generateOnce(tier, seed);
    const cutoffIndex = HOURS_BEFORE, end = chart.length - 1;
    // a clear move either way: RUN = up at least minUp (fresh: 2x), RUG = down by the same amount in chart terms (fresh: −50%)
    const minUp = (TIERS[OLD_NAMES[tier] || tier] || TIERS['Medium volatile']).minUp;
    const logMove = Math.log(chart[end] / chart[cutoffIndex]);
    if (Math.abs(logMove) < Math.log(1 + minUp)) continue; // no boring coins: try the next attempt (still fully determined by the hash)
    return {
      ticker: name.slice(0, 10), name: `Generated ${tier.toLowerCase()} coin`, generated: true,
      seed: { version: GENERATOR_VERSION, blockhash, round, tier, attempt },
      chart, volume, cutoffIndex, peekIndex: cutoffIndex + 2,
      cutoffMc: chart[cutoffIndex], mc24h: chart[end]
    };
  }
  throw new Error('Could not generate a chart that moved enough');
}

const api = { generateCoin, TIERS, GENERATOR_VERSION, HOURS_BEFORE, HOURS_AFTER };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.RRGenerator = api;
})(typeof self !== 'undefined' ? self : this);
