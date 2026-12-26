/** What the blackjack dealer says once their hidden card is turned over. */
import { dealerWillDraw, total } from "../shared/blackjack.ts";
import type { BlackjackView } from "../shared/protocol.ts";

/** Everyone hears the same line, so each has to be true for the whole table. */
export const QUIPS = {
  /** Turned over a hand that still needs cards. */
  draw: [
    "Well, this needs work.", "I can fix this.", "Hold that thought.", "One more for me.", "That won't do.",
    "Don't celebrate yet.", "Rules say I draw.", "I've seen worse. Not often.", "Let's see what the deck thinks.", "Nobody breathe.",
    "Here goes nothing.", "I'm required to be brave.", "Come on, something small.", "This is the exciting part.", "Fingers crossed. Mine, not yours.",
    "I don't get to stand on that.", "A work in progress.", "Watch closely now.", "Deep breath, everyone.", "Not my finest start.",
    "Let me just add to that.", "I meant to do that.", "Plenty of room for improvement.", "The plot thickens.", "Give me a second.",
    "Not done yet.", "Let me sleep on it. Okay, drawing.", "This hand has potential.", "Another card, please, me.", "I like to live dangerously.",
    "We're not there yet.", "Time to roll the dice. Wrong game.", "Hmm. Needs salt.", "Let's make this interesting.", "Suspense is free of charge.",
    "Bear with me.", "I have a plan. It's a card.", "Cover your eyes if you like.", "Drumroll, please.", "Patience, patience.",
    "This could go either way.", "I'd rather not, but rules are rules.", "Halfway to something great.", "The deck owes me one.", "Loading a better hand.",
    "Don't pack up just yet.", "Allow me to complicate things.", "Quiet, I'm concentrating.", "Here comes trouble. Maybe mine.", "I'm feeling lucky. Are you?",
  ],
  /** Dealer has blackjack. */
  blackjack: [
    "Blackjack. Awkward.", "Oh, look at that. Twenty-one.", "I'd say sorry, but look at it.", "Two cards. That's all I needed.", "Well, that was quick.",
    "I didn't even get to draw.", "Read them and weep.", "It was there the whole time.", "I had a feeling about that one.", "Don't look at me. I just work here.",
    "An ace and a friend.", "Some days the job is easy.", "I kept a straight face, though.", "That's what I was hiding.", "Shortest round of the night.",
    "Beautiful, isn't it? No?", "I promise I shuffled.", "The house sends its regards.", "Surprise!", "Natural talent.",
    "Would you believe beginner's luck?", "I'll try to look less pleased.", "You never stood a chance. Literally.", "Twenty-one, right out of the gate.", "Please direct complaints to the deck.",
    "Boom. Twenty-one.", "Ta-da!", "I've been sitting on that.", "Dealt it to myself. How kind.", "It's good to be the house.",
    "Ace in the hole, as they say.", "Now you know why I was smiling.", "That one's going on the fridge.", "I peeked. I knew. I'm sorry.", "Two cards, zero regrets.",
    "Honestly, I'm as shocked as you.", "Perfection takes only two cards.", "Hate to do this to you.", "Is it hot in here, or is it my hand?", "No drawing required.",
    "That's the good stuff.", "My mother will be so proud.", "Can't teach that.", "Sorry, was that rude?", "Blackjack. I'll see myself out.",
    "You could call it a rough start.", "Speed run complete.", "Look away if you're squeamish.", "The best hand in the house. Mine.", "Some cards just belong together.",
  ],
  /** Dealer went over 21. */
  bust: [
    "Too many. Way too many.", "I got greedy.", "And that's a bust.", "Don't tell my manager.", "Well, that's embarrassing.",
    "One card too far.", "Drinks are not on me.", "I flew too close to the sun.", "Math was never my subject.", "Somebody hide the chips.",
    "I blame the shuffle.", "That's coming out of my tips.", "Enjoy it while it lasts.", "Oops.", "I'd like a do-over.",
    "The rules made me do it.", "My generous side is showing.", "The house is on fire.", "Consider it a gift.", "I was doing so well.",
    "That card was not invited.", "Nobody saw that, right?", "Fine. Take it.", "Gravity wins again.", "Boom. That was me.",
    "I really thought that would fit.", "Kaboom, as they say.", "There goes my bonus.",
    "That's a lot of cards.", "I regret nothing. Well, one card.", "Down goes the dealer.", "I should have stayed in bed.", "Whoops, butterfingers.",
    "Who put that card there?", "I've made a huge mistake.", "Overcooked it.", "My calculator says no.", "Please don't clap.",
    "So close to greatness.", "That's one way to do it.", "Abandon ship!", "I'll be hearing about this.", "The house has left the building.",
    "I can explain.", "Too rich for my blood.", "This never happens. Usually.", "Counted wrong. Twice.", "Tell my family I tried.",
    "My hand fell apart.", "Who's laughing now? Not me.", "I went looking for trouble.", "Left the oven on, so to speak.", "A spectacular collapse.",
    "I'll do better. Probably.", "Timber!", "Enough about me. Let's pay out.",
  ],
  /** Every player went over 21. */
  allBust: [
    "I barely had to show up.", "You did my job for me.", "I didn't even need a card.", "Easiest round of my life.", "Twenty-one is the limit, by the way.",
    "Standing is free, you know.", "One more card, they said.", "Bold. Very bold.", "I admire the confidence.", "All I did was stand here.",
    "That escalated quickly.", "Closer to thirty than I expected.", "Did anyone count?", "The deck was not your friend.", "I'll just collect these.",
    "Brave to the very end.", "No survivors.", "I was ready to play, too.", "Well, that was thoughtful of you.", "It's a marathon, not a sprint.",
    "I'd have stopped sooner.", "Too much of a good thing.", "Ambitious. I respect it.", "Next time, try less.", "My cards never got their moment.",
    "Is it something I said?", "You all went without me.", "Less is more, friends.", "That was a short meeting.", "My favorite kind of round.",
    "Hitting is not a hobby.", "I could get used to this.", "A total wipeout.", "Well, I'm still standing.", "Over the top, as usual.",
    "Greed is a harsh teacher.", "I never even broke a sweat.", "The word you wanted was stand.", "Everybody out of the pool.", "You really went for it.",
    "Nobody left to play with.", "Down in flames. Lovely flames.", "I win by just being here.", "You flew right past it.", "Curiosity got the chips.",
    "That's what I call self-service.", "Too many cards spoil the hand.", "A brave effort. A bad one, too.", "I hardly had time to blink.", "Hit me, they said. So I did.",
  ],
  /** At least one player was paid for blackjack. */
  playerBlackjack: [
    "Blackjack at the table! Show-off.", "Three to two, as promised.", "Now that's a blackjack.", "Somebody came prepared.", "Well played. Or well dealt.",
    "You're welcome, by the way.", "I dealt that, you know.", "Pay the ace, please.", "Two cards, no notes.", "That's how it's done.",
    "I should shuffle harder.", "Beautiful. I hate it.", "Someone's having a good night.", "A blackjack. How rude.", "Tips are appreciated.",
    "The ace found a good home.", "Twenty-one without breaking a sweat.", "Frame that one.", "That one stings.", "Very classy. Very expensive.",
    "I'll allow it.", "Can't argue with a blackjack.", "My compliments to the deck.", "Straight to twenty-one. Nice.", "And I was feeling so confident.",
    "Look who brought an ace.", "Winner's circle, right here.", "That's worth a little extra.", "Oh, now you're just showing off.", "Straight from the top shelf.",
    "Blackjack! Ring the bell.", "Save some luck for the rest of us.", "I felt that one in my wallet.", "Hats off to you.", "Nature's perfect hand.",
    "Did you two rehearse this?", "I'll need a bigger tray of chips.", "You can't buy cards like that.", "An ace up top. Very stylish.", "The high roller has arrived.",
    "Take a bow.", "That's one for the scrapbook.", "A bonus for the big hand.", "Remember me when you're famous.", "Gorgeous. Now go away.",
    "The accountant won't like this.", "Nobody move. It's a masterpiece.", "Dealt with love, apparently.", "Some people have all the aces.", "Couldn't have dealt it better.",
  ],
  /** The dealer beat every hand on the table. */
  houseWins: [
    "House wins.", "Better luck next round.", "I'll take those, thank you.", "Nothing personal.", "Close. Not close enough.",
    "The house always gets hungry.", "It's not me, it's the cards.", "Come to the dealer.", "I'd feel bad, but no.", "Thank you for your donation.",
    "This is why they built the casino.", "I've had worse days.", "Your chips are in good hands.", "Another fine evening for the house.", "Don't worry, they're only play chips.",
    "I was rooting for you. Honest.", "That's the job, folks.", "Shake it off.", "You had me worried for a second.", "Well, somebody had to win.",
    "And the crowd goes quiet.", "I'll be here all night.", "Try the lucky hat next time.", "The chips missed me.", "Tough one.",
    "Winner, winner, dealer dinner.",
    "The house says thanks.", "Mine, I believe.", "A pleasure doing business.", "You'll get me next time. Maybe.", "I don't make the rules. I enjoy them.",
    "Chips, come home.", "Hey, at least you looked good.", "This pays for the carpet.", "Not today, friends.", "Well, I'm having fun.",
    "It was a good try.", "That's how the cards fall.", "The lights here aren't free.", "Somebody has to be the villain.", "Ouch. For you, I mean.",
    "I'll put these somewhere safe.", "Practice makes perfect.", "One small win for the house.", "You can't win them all. I can try.", "Cheer up. There's another round.",
    "Don't shoot the dealer.", "Right where I want them.", "I'd offer a refund, but no.", "Be honest, was it the shoes?", "Another brick in the house.",
    "Slow and steady takes the chips.",
  ],
  /** Every hand beat the dealer, without the dealer going bust. */
  playersWin: [
    "Fair and square.", "You got me.", "I'll be checking those cards.", "Well, don't spend it all here.", "Actually, do spend it all here.",
    "Beaten at my own table.", "Nicely done.", "I'm not crying. You're crying.", "Outplayed. I admit it.", "Remember who dealt you that.",
    "Take the chips and be kind.", "The house will remember this.", "Clean sweep.", "Somebody call my supervisor.", "I had it all planned out, too.",
    "You make this look easy.", "I respect that. Quietly.", "Lucky or good? Don't answer.", "That's going in my report.", "Alright, one for you.",
    "Can we go best of three?", "I was just warming up.", "Paying out with a smile. Barely.", "Good hand. Annoyingly good.", "My cards let me down.",
    "Well, aren't you clever.", "I'd clap, but my hands are full.", "Alright, who's been practicing?", "You win. I'll live.", "Go on, gloat a little.",
    "I walked right into that.", "The student beats the dealer.", "A round of applause. A small one.", "I was sure I had that.", "You earned it. Grudgingly.",
    "Today's your day, it seems.", "That's a point for the people.", "The house bows its head.", "I'm putting you on a watchlist.", "Smooth. Very smooth.",
    "Don't get used to it.", "I taught you too well.", "Good for you. I mean it. Mostly.", "My pride hurts more than my chips.", "I'll get you next time.",
    "A deserved win. Moving on.", "Victory looks good on you.", "I need a new strategy. Or any.", "You read me like a book.", "Chips out, chin up.",
  ],
  /** Every hand tied. */
  push: [
    "Push. Nobody move.", "We'll call it a draw.", "Great minds think alike.", "Well, that settled nothing.", "Same again?",
    "Your chips can go home now.", "All that for nothing.", "Twins!", "Nobody wins, nobody cries.", "Let's pretend that never happened.",
    "Copying me, are we?", "A perfect waste of time.", "Evenly matched, it seems.", "I demand a rematch.", "Peace, for now.",
    "As you were.", "Back where we started.", "Snap!", "Neither of us gets to gloat.", "Politely declined on both sides.",
    "How very diplomatic.", "Keep your chips. For now.", "It's a tie. How thrilling.", "Balance in all things.", "Fine, keep it.",
    "Nothing gained, nothing lost.", "Same number, different faces.", "Let's call it practice.", "Jinx!", "We should start a club.",
    "Well, that was symmetrical.", "Everyone gets to go home happy.", "A handshake in card form.", "I see you've copied my homework.", "Truce?",
    "Zero drama. How refreshing.", "It's a wash.", "Your bet had a nice day out.", "Even Steven.", "Stuck in the middle, all of us.",
    "Let's never speak of this.", "We could have skipped that one.", "Mirror, mirror, on the table.", "Nobody's mad. Nobody's rich.", "Close enough to call it even.",
    "The scoreboard yawns.", "A standoff! Very dramatic.", "You blinked. I blinked. Fine.", "Right, let's try that again.", "A tie never hurt anybody.",
  ],
  /** Different results around the table. */
  mixed: [
    "A bit of everything there.", "Not the same story for every hand.", "The cards played favorites.", "I giveth, and I taketh away.", "Mixed reviews this round.",
    "Can't please everyone.", "Something for everyone.", "Chips are going in all directions.", "I'll need a minute to sort this out.", "Split decision.",
    "Life is a mixed bag.", "Compare notes later.", "Not every hand is a masterpiece.", "Well, that was complicated.", "Let me do the math.",
    "It takes all kinds.", "Some hands age better than others.", "A little drama never hurts.", "That's cards for you.", "Results may vary.",
    "Busy round. I like it.", "The deck has a sense of humor.", "Don't fight over it.", "And that's why we deal again.", "Fortune picked its favorites.",
    "Cheers and tears, all at once.", "A little sun, a little rain.", "Pass the chips. Not you.", "Everyone gets a different ending.", "The table is divided.",
    "Well, that's one way to share.", "I need a spreadsheet for this.", "Luck doesn't do group discounts.", "One table, many opinions.", "Win some, lose some.",
    "A colorful set of results.", "High fives and long sighs.", "Depends who you ask.", "It was the best and worst of hands.", "I'm happy and sad about it.",
    "Chips here, no chips there.", "You can't deal happiness evenly.", "Choose your own adventure.", "Half full or half empty?", "The deck refuses to take sides.",
    "A proper mixed grill.", "Reviews are in, and they vary.", "Bit of a patchwork, that one.", "Let's call it balanced.", "Everybody stay friends, please.",
  ],
} as const satisfies Record<string, readonly string[]>;

export type Mood = keyof typeof QUIPS;

/** What the table's result calls for, or null while the dealer has nothing to say. */
export function moodOf(view: BlackjackView): Mood | null {
  const { round } = view;
  const dealer = round?.dealer.filter((c) => c !== null) ?? [];
  if (round?.phase === "dealer") return dealerWillDraw(dealer.slice(0, 2), view.people) ? "draw" : null;
  if (round?.phase !== "done") return null;
  const outcomes = view.people.flatMap((p) => p.hands.map((h) => h.outcome));
  const all = (...kinds: (typeof outcomes)[number][]) => outcomes.every((o) => kinds.includes(o));
  if (dealer.length === 2 && total(dealer).value === 21) return "blackjack";
  if (outcomes.includes("blackjack")) return "playerBlackjack";
  if (all("bust")) return "allBust";
  if (total(dealer).value > 21) return "bust";
  if (all("lose", "bust")) return "houseWins";
  if (all("win")) return "playersWin";
  return all("push") ? "push" : "mixed";
}

/**
 * Worked out from the table and round, so everyone sees the same line without the server
 * sending it. Walking through each list in order avoids hearing one twice in a row.
 */
export function quipFor(view: BlackjackView): string | null {
  const mood = moodOf(view);
  if (!mood) return null;
  const start = [...view.code + mood].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 0);
  return QUIPS[mood][(start + view.handNo) % QUIPS[mood].length]!;
}
