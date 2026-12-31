# Poker

Read [README.md](README.md) first: it covers the code layout and house rules. This file holds only what the code doesn't make obvious.

## Decisions already made

- Casual No-Limit Hold'em, blackjack and roulette with play money, for friends. A room holds all of them at once, and each player has one pile of chips for every game. More game types may come later.
- Invite link and nickname only: no logins, no external database. Everything is hosted on Cloudflare.
- Desktop first, but phones must stay usable.
- Minimal monochrome look with red suits, colored chips and a real roulette layout. New looks may come later, so colors stay in the variables at the top of `styles.css`.
- Emoji reactions appear only in the Chat tab. Emoji stickers stay, in the Draw tab.
- The roulette wheel never covers the layout, and roulette has no round table.
- Games sit side by side when there is room, and otherwise wait in tabs that show your turn and results. The right-hand panel is shared.
- Someone the host removes can rejoin with the link. This is intended.
- Bots play at random on purpose and never look at any cards. Blackjack and roulette have no bots, on purpose.
- The blackjack dealer is the house, with unlimited chips. The blackjack rules in the README were chosen by the owner, and for roulette the double-zero wheel, all standard bets, limits per spin, and spinning when everyone is done or time runs out.

## Must stay true

- Hidden cards, the deck and seat tokens never leave the server. Everything a player receives about a game goes through `viewFor`, which `roomView` calls for each table. Results name cards too, so a mucked hand must be left out of them, and `history` holds no cards at all.
- The server checks every action and every uploaded file. Never trust the client.
- The roulette pocket is chosen only once betting has closed, never before.
- Whatever happens at a table goes through `on` in `room.ts`, or that player's chips would differ between games.
- Tokens are kept only in the room's own list of people, never at the tables.
- The rules in `src/shared/` (`engine.ts`, `blackjack.ts`, `roulette.ts`, `house.ts`, `room.ts`) stay pure: no network, storage or clock. Waiting is always `table.timer`.
- Stickers lie beneath cards, chips and names. Anything that can sit above a sticker needs a solid background, not transparency.
- Drawings go on top but stay see-through, so text under them is readable. They must also show on the black roulette squares, so no `mix-blend-mode: multiply`.
- Seat positions depend on the table's shape for roulette: use `seatSpots(view, shape)` with `TableShape`, and match the bands in `styles.css`.
- Each player sees themselves at the bottom. Anything placed near a seat is stored relative to that seat (`Anchored`). At roulette, anything on the layout is stored relative to the layout instead (`ON_LAYOUT`), because it lies close to the seats and is turned on phones.
- Bots only play while a person with chips is in the game. Otherwise an open tab could use up Cloudflare's free daily allowance.

## Known and accepted

Found in review and left as they are by the owner. Don't report them again, and fix them only when asked.

- A blind can put a player all in while they still have open bets in another game, which they can then take back (`startHand` in `engine.ts`).
- When roulette spins early, a bet under the minimum is played if its owner's other chips have gone to another game (`checkBets` in `house.ts`).
- A player with no chips in the current poker hand can buy back in through blackjack or roulette while still playing it (`rebuyAt` in `room.ts`).
- When space shrinks, the game opened longest ago is minimized, even if it is the one in use (`visible` in `Room.tsx`).
- Switching games in Settings drops unsaved edits (`Settings.tsx`).
- While the host is offline, someone who is only watching can become host ahead of seated players (`hostOf` in `room.ts`).

## Traps

- `useEffect(() => something())` returns that value to React as cleanup. `scrollIntoView` returns a promise in newer browsers, which crashed the whole page. Use braces.
- A game can be narrow on a wide screen. Styles for narrow tables go in `@container pane`, not `@media`.
- Cloudflare settings live in `cloudflare.config.ts` and are used by the `cf` tool. There is no Wrangler file.
- Vite allows one dev server per project. Check whether one is already running before starting another.
- Test table codes use only the letters in `CODE_LETTERS`.

## Checking a change

1. `npm test` and `npm run build` (the build also checks types).
2. Try the actual feature in a browser, all the way through, including Cancel and closing panels. Repeat this after any late edit: passing tests and a clean build do not catch crashes in the page.
3. For anything about cards, confirm that another player's messages don't contain them.

Add a test beside the code for any change to rules, bots or upload checks.
