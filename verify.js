#!/usr/bin/env node
// Check a Run or Rug show from the command line (Node 18 or newer, no installs needed):
//   node verify.js shows/<show>.json
//   node verify.js shows/<show>.json --rpc https://your-solana-rpc
const fs = require('fs');
const path = require('path');
const fair = require('./fair');
const { verifyLog } = require('./verify-core');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const rpcUrl = [args.includes('--rpc') ? args[args.indexOf('--rpc') + 1] : null, 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(Boolean);
if (!file) { console.log('usage: node verify.js shows/<show>.json [--rpc URL]'); process.exit(1); }

const log = JSON.parse(fs.readFileSync(file, 'utf8'));
const codeFiles = {};
for (const f of ['fair.js', 'generator.js']) codeFiles[f] = fair.sha256bytes(fs.readFileSync(path.join(__dirname, f)));

const mark = (ok) => (ok === false ? '✗' : ok === true ? '✓' : '·');
let bad = 0;
console.log(`Checking ${log.show} against Solana (${rpcUrl[0]})\n`);
verifyLog(log, {
  rpcUrl, codeFiles,
  onItem(it) {
    if (!it.ok) bad++;
    console.log(`${it.ok ? '✓' : '✗'} ${it.title}`);
    for (const c of it.checks) console.log(`    ${mark(c.ok)} ${c.text}`);
  }
}).then(() => {
  console.log(bad ? `\n✗ ${bad} item(s) did NOT check out.` : '\n✓ Everything checks out: every chart and every pick came from Solana.');
  process.exit(bad ? 2 : 0);
}).catch((e) => { console.error('Error:', e.message); process.exit(1); });
