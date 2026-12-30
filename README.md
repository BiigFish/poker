# Poker

Casual No-Limit Texas Hold'em for up to 10 friends, or blackjack against the house for up to 7, plus spectators. Pick a game, open a table, share the link, play. No accounts, play chips only.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # game rules
npm run deploy     # build and publish to Cloudflare (asks you to log in the first time)
```

To try poker alone, open a table and press **Add bot**. Blackjack has no bots; one person can play the house. The host can add and remove bots at any time (Players tab). They play at random and never look at any cards.

## How it fits together

- `src/shared/engine.ts`: the poker rules, as plain functions with no network or clock. Tests sit beside it.
- `src/shared/blackjack.ts`: the blackjack rules, built the same way.
- `src/shared/people.ts`: what both games share: people, seats, the host and game events.
- `src/shared/bots.ts`: how bots play. The server runs them; they wait while no person is in the game.
- `src/shared/cards.ts`: deck, shuffle, hand ranking.
- `src/shared/protocol.ts`: messages, and `viewFor`, which decides what each player may see. Hidden cards never reach other browsers.
- `src/worker/index.ts`: one Cloudflare Durable Object per table. It owns the deck and the clock, and checks every action.
- `src/client/`: React UI. `Room.tsx` and `Stage.tsx` serve both games; `Blackjack.tsx` holds the blackjack table and controls, and `quips.ts` what the dealer says. Stickers lie beneath cards and chips; drawings (`Ink.tsx`) go over everything, are see-through, and fade. Colors are variables at the top of `styles.css`; `cues.ts` decides which sounds each player hears and how a result is announced; `sound.ts` plays the recorded cards and chips in `sounds/` and synthesizes the rest.

Players' own stickers and sounds are kept in their browser (`library.ts`, IndexedDB) and copied to a table the first time they're used there. `src/shared/media.ts` holds the limits and checks the real contents of every file.

A table's state is saved only so that a server restart can't interrupt a hand. It is deleted 15 minutes after everyone leaves.

In either game, **Buy back in** gives you the table's starting chips again. A minus and a count beside your name (−1, −2, …) show everyone how many times you've done it.

## Poker house rules

- Late arrivals are dealt in on the next hand, without posting a blind.
- The dealer button moves to the next active player (no "dead button").
- At showdown the winner shows. Beaten players choose to show or muck, and doing nothing mucks.
- Anyone who folds may show their cards straight away, even while others are still playing. Winning without a showdown is also a choice.
- Once everyone is all-in, all remaining hands are turned up.
- Miss your turn twice, or once while disconnected, and you sit out until you return.
- Leaving your seat, or the table with **Home**, keeps your stack; you can buy back in only when you're out of chips.

## Blackjack house rules

- Six decks, freshly shuffled every round. The dealer hits soft 17, and checks for blackjack before anyone plays.
- Blackjack pays 3 to 2, with half chips rounded up.
- Cards are dealt once everyone has bet or time runs out. Not betting skips the round; missing two in a row (one while disconnected) sits you out.
- Double on any first two cards, also after a split. Split once, and only two cards of the same rank. Split aces get one card each, and 21 after a split pays 1 to 1.
- Insurance is up to half the bet and pays 2 to 1.
- Running out of time stands. Leaving your seat mid-round takes effect when the round ends; leaving the table stands on your hand at once.
- You can buy back in when you can't cover the minimum bet; the new chips are added to what you have left.

## Credits

The card and chip recordings are from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney (CC0), converted to M4A so that every browser can play them.

The spade icon is from [Twemoji](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/2660.svg), copyright 2020 Twitter, Inc and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). The home-screen version has a background and margin added.
