# Poker

Casual No-Limit Texas Hold'em for up to 10 friends, and blackjack and roulette against the house for up to 7 each, plus spectators. Open a room, share the link, and play any of them, or all three at once, from one pile of chips. No accounts, play chips only.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # game rules
npm run deploy     # build and publish to Cloudflare (asks you to log in the first time)
```

To try poker alone, open a room, take a seat at poker and press **Add bot**. Blackjack and roulette have no bots; one person can play the house. The host can add and remove bots at any time (Players tab). They play at random and never look at any cards.

## Rooms

- Everyone in a room gets one pile of chips, used in every game. Chips bet in one game can't be used in another until they come back.
- Games open side by side when there is width for them, up to three. The rest wait in the tabs in the top bar, which show when it's your turn and how you did. Minimizing a game keeps your seat, and its clock keeps running.
- Keyboard shortcuts go to the game you last clicked, marked by a dark line above it.
- **Sit out**, **Leave seat** and **Pause** are in each game's title bar. Leaving your seat during a poker hand folds it, so it asks first.
- The panel at the right (chat with reactions, drawing and stickers, sounds, players, history) is shared by all games. Muting is in **Settings**.
- Chips are colored by value and stack up with the amount. From 5,000 they become plaques, the rectangular chips casinos use.
- Anyone seated at a game can start it. Only the host can pause it, resume it after that, or change settings. Starting chips are the same for the whole room.

## How it fits together

- `src/shared/engine.ts`: the poker rules, as plain functions with no network or clock. Tests sit beside it.
- `src/shared/blackjack.ts`: the blackjack rules, built the same way.
- `src/shared/roulette.ts`: the roulette rules, the wheel and every bet.
- `src/shared/house.ts`: what blackjack and roulette share: betting, rounds and limits.
- `src/shared/people.ts`: what all games share: people, seats, the host and game events.
- `src/shared/games.ts`: the list of rules the server picks from.
- `src/shared/room.ts`: a room: the same people around a table for each game. It carries everyone's chips from table to table, so the rules of each game know nothing about the others.
- `src/shared/bots.ts`: how bots play. The server runs them; they wait while no person is in the game.
- `src/shared/cards.ts`: deck, shuffle, hand ranking.
- `src/shared/protocol.ts`: messages, and `viewFor`, which decides what each player may see. Hidden cards never reach other browsers.
- `src/worker/index.ts`: one Cloudflare Durable Object per room. It owns the decks and the clock, and checks every action.
- `src/client/`: React UI. `Room.tsx` holds the room, `Tabs.tsx` its games, and `Pane.tsx` and `Stage.tsx` serve every game. `Poker.tsx`, `Blackjack.tsx` and `Roulette.tsx` each hold one game's table and controls, and answer what the room asks about it (`GameUi` in `games.tsx`). `Chips.tsx` draws chips, and `Slider.tsx` is the row of choices with a sliding highlight. Where the roulette wheel and layout don't both fit, they take turns (`Shape` in `Stage.tsx`). `controls.tsx` and `house.ts` hold what they share, and `quips.ts` what the blackjack dealer says. Stickers lie beneath cards and chips; drawings (`Ink.tsx`) go over everything, are see-through, and fade. Colors are variables at the top of `styles.css`; `cues.ts` decides which sounds each player hears and how a result is announced; `sound.ts` plays the recorded cards and chips in `sounds/` and synthesizes the rest.

To add a game: write its rules, list it in `GAMES` (`protocol.ts`), and the type checker points out everywhere else it is needed.

Players' own stickers and sounds are kept in their browser (`library.ts`, IndexedDB) and copied to a room the first time they're used there. `src/shared/media.ts` holds the limits and checks the real contents of every file.

A room's state is saved only so that a server restart can't interrupt a hand. It is deleted 15 minutes after everyone leaves.

**Buy back in** gives you the room's starting chips again, once you have too few to play and no bets left in any game. The **History** tab lists the last 30 hands or rounds, newest first. Poker shows the winner and you; blackjack shows what every player won or lost; roulette shows the number and your own win or loss. No cards are kept.

A minus and a count beside your name (−1, −2, …) show everyone how many times you've done it.

## Poker house rules

- Late arrivals are dealt in on the next hand, without posting a blind.
- The dealer button moves to the next active player (no "dead button").
- At showdown the winner shows. Beaten players choose to show or muck, and doing nothing mucks.
- Anyone who folds may show their cards straight away, even while others are still playing. Winning without a showdown is also a choice.
- Once everyone is all-in, all remaining hands are turned up.
- Miss your turn twice, or once while disconnected, and you sit out until you return.
- Leaving your seat, or the room with **Home**, keeps your chips; at poker you can buy back in only when you're out of chips.
- Chips you win in another game during a hand can be bet in that hand. You can't go all in while you have bets elsewhere that you could still take back.

## Blackjack house rules

- Six decks, freshly shuffled every round. The dealer hits soft 17, and checks for blackjack before anyone plays.
- Blackjack pays 3 to 2, with half chips rounded up.
- Cards are dealt once everyone has bet or time runs out. Not betting skips the round; missing two in a row (one while disconnected) sits you out.
- Double on any first two cards, also after a split. Split once, and only two cards of the same rank. Split aces get one card each, and 21 after a split pays 1 to 1.
- Insurance is up to half the bet and pays 2 to 1.
- Running out of time stands. Leaving your seat mid-round takes effect when the round ends; leaving the table stands on your hand at once.
- You can buy back in when you can't cover the minimum bet; the new chips are added to what you have left.

## Roulette house rules

- American wheel: 0, 00 and 1 to 36. Both zeros lose every outside bet.
- All standard bets: single numbers (35 to 1), splits (17), streets and trios with a zero (11), corners (8), the top line 0-00-1-2-3 (6), six lines (5), dozens and columns (2), and red/black, odd/even, 1–18/19–36 (1).
- The minimum and maximum are for everything you bet on one spin, not for each spot.
- The wheel spins once everyone has pressed **Done**, or when time runs out. Bets you didn't confirm still count then, unless they are under the minimum: those come back to you.
- Not betting skips the spin; missing two in a row (one while disconnected) sits you out.
- Once the wheel spins, bets stay in even if you leave. Leaving your seat takes effect when the round ends.
- Buying back in works as in blackjack.

## Credits

The typeface is [Archivo](https://github.com/Omnibus-Type/Archivo), copyright The Archivo Project Authors, under the SIL Open Font License 1.1.

The card and chip recordings are from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney (CC0), converted to M4A so that every browser can play them.

The spade icon is from [Twemoji](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/2660.svg), copyright 2020 Twitter, Inc and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). The home-screen version has a background and margin added.
