# Run or Rug · proof

I'm AbdiCenat, and I run **Run or Rug**: a free $300 pump.fun game show, live on [kick.com/abdicenat](https://kick.com/abdicenat).
Every round someone calls a mystery chart: did it **RUN** or did it **RUG**?

When there's money on the line you shouldn't have to trust me. So I made it impossible for me to pick who plays or what the charts do, and I put everything here so you can check it yourself.

👉 **Check any show:** [runorrug.github.io/run-or-rug-proof](https://runorrug.github.io/run-or-rug-proof/). Pick a show, hit *Check everything*.

## How it works

1. **I press a button, it locks.** When I hit *Draw* or *Next round*, the game locks in who's in the draw (or which round it is) and puts the current Solana slot on screen.
2. **A future block decides.** The result comes from the first Solana block at or after **that slot + 20**, a few seconds later. When the lock shows up on stream, that block hasn't been made yet, so I can't know its hash or wait for one I like.
3. **Picking the player.** `sha256(block hash)` → a big number → divided by the number of locked players → the remainder is the winner. That's all of it: [`fair.js`](fair.js).
4. **Making the chart.** The same block hash seeds the chart generator. Same hash → same chart, on any computer, every time: [`generator.js`](generator.js).
5. **Everything gets logged.** Every lock, block, chart, draw, redraw and even every time I press Undo goes into a log I can't edit from the game. After each show I upload it to [`shows/`](shows).

## What gets checked, every round

- the lock happened **before** the deciding block existed
- the block used really is the **first one after the target slot** (asked straight from Solana)
- the hash is that block's **real hash** (with a Solscan link so you can look yourself)
- **charts:** my code turns that hash into the exact chart, numbers and RUN/RUG you saw on stream
- **draws:** my code turns that hash into the exact winner, from the full list of locked players
- the **code fingerprint** on stream matches the files here, so I didn't swap the code
- anything that looks like a re-roll is flagged red: redoing a chart or draw after Undo, a second draw with no reason, or charts I picked myself

## Check it yourself

**In your browser:** the page above. It runs the same `fair.js` and `generator.js` as my stream and asks Solana directly.

**On the command line** (Node 18+, nothing to install):

```
node verify.js shows/<show>.json
```

**By hand:** take any slot from the stream, put it in *check one chart by hand* on the page, and you'll get the same chart.

## The one thing you still have to trust

To be straight with you: whether someone counts as "active" for a draw (typed in chat in the last 5 minutes) comes from my game's chat log. That's why the full list of locked players is published for every draw, so you can compare it with the chat on the VOD.

## What's in here

| file | what it is |
|---|---|
| `fair.js` | how the player gets picked (the exact file running on my stream) |
| `generator.js` | how charts get made (the exact file running on my stream) |
| `verify-core.js` | the checks |
| `verify.js` | the command-line checker |
| `index.html` | the checker page |
| `shows/` | one log per show |

Not financial advice. The charts are generated, not real coins.
