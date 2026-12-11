# Run or Rug · proof

**Run or Rug** is a free $300 pump.fun game show, live on Kick at [kick.com/abdicenat](https://kick.com/abdicenat).
Every round a player calls a mystery chart: did it **RUN** or did it **RUG**?

This repo exists so you don't have to trust the host. **Every player and every chart comes from the Solana blockchain**, and everything here lets you check that yourself.

👉 **Check a show in your browser:** open this repo's page (`https://<owner>.github.io/run-or-rug-proof/`), pick a show and press *Check everything*.

## How it works

1. **Lock.** When the host presses *Draw* or *Next round*, the game locks what it needs (the list of players in the draw, or the round and its category) and shows the current Solana slot on stream.
2. **Future block.** The result comes from the **first Solana block at or after lock slot + 20** (a few seconds later). That block didn't exist when the lock was shown, so nobody, including the host, could know its hash.
3. **Draw.** `sha256(block hash)` → a big number → divided by the number of locked players → the remainder picks the winner. See [`fair.js`](fair.js).
4. **Chart.** The same block hash seeds the chart generator. Same hash → same chart, on any computer. See [`generator.js`](generator.js).
5. **Log.** Every lock, block, chart, draw, redraw and Undo goes into an append-only log. After each show it's published in [`shows/`](shows).

## What the checker verifies, for every round

- the lock was written down **before** the deciding block existed (target = lock slot + 20)
- the block used is really the **first block at or after the target slot** (asked from Solana with `getBlocks`)
- the block hash is that block's **real hash** (asked from Solana with `getBlock`, linked to Solscan)
- that block was produced **after** the lock
- **charts:** `generator.js` turns that hash into the exact chart, market caps and RUN/RUG answer from the stream
- **draws:** `fair.js` turns that hash into the exact winner from the published list of locked players
- the **code fingerprint** shown on stream matches the files in this repo
- anything that could be a re-roll gets flagged red: a chart or draw done again after an *Undo*, a second draw without a "didn't follow" redraw, or charts switched to a hand-picked file

## Check it yourself

**In the browser:** the page in this repo. It loads `fair.js` and `generator.js` from here and talks to Solana directly.

**On the command line** (Node 18+, nothing to install):

```
node verify.js shows/<show>.json
node verify.js shows/<show>.json --rpc https://your-solana-rpc   # if the public RPC is busy
```

**By hand:** any chart can be rebuilt from its slot, round and category using *check one chart by hand* on the page.

## What you still have to trust

Being honest about it: whether someone counts as "active" in a draw (typed in chat in the last 5 minutes) comes from the game's own chat log. The full list of locked players is published for every draw, so you can compare it with the chat on the VOD. Each lock is also shown on stream as it happens, so the log can be matched against the VOD.

## Files

| file | what it is |
|---|---|
| `fair.js` | the draw and the SHA-256 used everywhere (identical to the file running on stream) |
| `generator.js` | the chart generator (identical to the file running on stream) |
| `verify-core.js` | the checks |
| `verify.js` | command-line checker |
| `index.html` | the browser checker |
| `shows/` | one proof log per show |

Not financial advice. The charts are generated, not real coins.
