# Poker

Casual No-Limit Texas Hold'em for up to 10 friends, plus spectators. Open a table, share the link, play. No accounts, play chips only.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # poker rules
npm run deploy     # build and publish to Cloudflare (asks you to log in the first time)
```

To try it alone, open a table and press **Add bot**. The host can add and remove bots at any time (Players tab). They play at random and never look at any cards.

## How it fits together

- `src/shared/engine.ts`: the rules, as plain functions with no network or clock. Tests sit beside it.
- `src/shared/bots.ts`: how bots play. The server runs them; they wait while no person is in the game.
- `src/shared/cards.ts`: deck, shuffle, hand ranking.
- `src/shared/protocol.ts`: messages, and `viewFor`, which decides what each player may see. Hidden cards never reach other browsers.
- `src/worker/index.ts`: one Cloudflare Durable Object per table. It owns the deck and the clock, and checks every action.
- `src/client/`: React UI. Stickers lie beneath cards and chips; drawings (`Ink.tsx`) go over everything, are see-through, and fade. Colors are variables at the top of `styles.css`; sounds are synthesized in `sound.ts`.

Players' own stickers and sounds are kept in their browser (`library.ts`, IndexedDB) and copied to a table the first time they're used there. `src/shared/media.ts` holds the limits and checks the real contents of every file.

A table's state is saved only so that a server restart can't interrupt a hand. It is deleted 15 minutes after everyone leaves.

## House rules

- Late arrivals are dealt in on the next hand, without posting a blind.
- The dealer button moves to the next active player (no "dead button").
- At showdown the winner shows. Beaten players choose to show or muck, and doing nothing mucks.
- Anyone who folds may show their cards straight away, even while others are still playing. Winning without a showdown is also a choice.
- Once everyone is all-in, all remaining hands are turned up.
- Miss your turn twice, or once while disconnected, and you sit out until you return.
- Leaving your seat keeps your stack; you can rebuy only when you're out of chips.

## Credits

The spade icon is from [Twemoji](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/2660.svg), copyright 2020 Twitter, Inc and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). The home-screen version has a background and margin added.
