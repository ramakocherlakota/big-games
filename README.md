# EZ Eyes Games

Free card and board games for people with low vision, especially **macular degeneration**
(loss of central vision). Big cards, big print, strong contrast, and a voice that reads the
game to you.

**Play now: https://ramakocherlakota.github.io/big-games/**

The games run in a web browser and work best on an iPad. There is nothing to buy and no account
to make. Games against the computer work without the internet once the home page has been opened;
playing with friends on other devices needs the internet.

| Game | What it is | Play with friends on other devices |
|---|---|---|
| [Gin Rummy](gin/) | Standard gin rummy against the computer. Giant cards, spoken moves, hints. | Yes, one friend |
| [Cribbage](cribbage/) | Two-player cribbage against the computer, to 121. Spoken counting, a pegboard. | Yes, one friend |
| [Texas Hold'em](poker/) | No-limit hold'em against 1–5 computer players, with a "What did I do wrong?" review. | Yes, up to six people |
| [Hearts](hearts/) | Hearts against three computer players. Passing, shooting the moon, hints. | Yes, up to four people |
| [Spades](spades/) | Partnership spades with bidding, nil and bags, against computer players. | Yes, up to four people |
| [Reversi](reversi/) | The disc-turning game on an 8 × 8 board, against the computer or for two people sharing a screen. | Yes, one friend |
| [Mancala](mancala/) | Six cups each, three to six stones a cup (Kalah rules), against the computer or for two people sharing a screen. | Yes, one friend |
| [Goats and Tigers](tigers/) | Bagh-Chal, from Nepal: 20 goats try to trap 4 tigers. Against the computer or for two people sharing a screen. | Yes, one friend |
| [Crack the Code](code/) | Work out a hidden row of shapes, on your own or taking turns with the computer. 3 to 6 places, 4 to 8 shapes. | Yes, one friend |

The first time you open a game, it asks how you want to play: the game's own choices, colors and speech
(`firstTime` in `shared/ui.js`). After that it goes straight to your game, and the choices are in the Menu.

## Help for players

The [home page](https://ramakocherlakota.github.io/big-games/#help) has the same help in large type.

### Setting it up on an iPad

Add the home page to get one icon for all the games, or add a single game to get its own icon.

1. Open the page in **Safari**.
2. Tap the **Share** button (a square with an up arrow), then **Add to Home Screen**. On newer
   iPadOS versions, tap **View More** first if it isn't showing.
3. If there is an **Open as Web App** switch, turn it on. Then tap **Add**.

Opened from its icon, a game keeps its saved progress safe from Safari's automatic cleanup of
website data.

### Speech and voices

If you hear nothing, check the volume, that the iPad isn't in silent mode, and **Menu → Speech** in
the game.

The games can only use the voices Safari offers to websites, which they list under **Menu → Voice**.
Downloaded "Enhanced" or "Premium" voices (**Settings → Accessibility → Read & Speak → Voices →
English**; called "Spoken Content" on older iPadOS) are often *not* offered to web pages, so they
may not appear; if one does, the games pick it automatically. Restarting the iPad after downloading
a voice sometimes helps.

### VoiceOver

The games' own speech can overlap with VoiceOver. To let VoiceOver read instead, open **Menu →
Speech** and choose **Play silently**.

The games were made for people with some sight, and some may be hard to play with VoiceOver alone.

## Feedback

Is something hard to see, hear or use, or is there a game you would like? Write to
[info@ez-eyes-games.org](mailto:info@ez-eyes-games.org).

## License

The code is under the [MIT License](LICENSE): anyone may use, change and share it, as long as they
keep the copyright notice. The MIT License does not cover the font:

- The **Atkinson Hyperlegible** font is copyright Braille Institute of America, under the SIL Open
  Font License ([`shared/fonts/OFL.txt`](shared/fonts/OFL.txt)).

The rest of this page is for people working on the code.

## Layout

Each app lives in its own folder and gets its own web address, under a shared home
page that links to all of them:

```
https://ramakocherlakota.github.io/big-games/              ← home page (index.html)
https://ramakocherlakota.github.io/big-games/reversi/      ← Reversi
https://ramakocherlakota.github.io/big-games/<next-app>/   ← future apps
```

The EZ Eyes Games icon at the left of each game's top bar goes back to the home page. (Each manifest's `scope`
is `../` so that the link stays inside a game opened from the home screen.)

The home page works offline too (`sw.js`), and opening it saves every game listed on it for
offline play. A new app needs its own `sw.js`, and its name in `GAMES` in the root `sw.js`; each
`sw.js` clears only its own old caches, since all of them share one store.

To add an app: create a new folder with its own `index.html`, and add a card for it
to the root `index.html` (copy the Reversi `<a class="app">` line) and a row to the
table above. Each app keeps its own settings and can be added to the iPad Home Screen
separately.

The card games share code in `shared/`: `cards.js` (card names, sorting, shuffling),
`ui.js` (saved settings, speech with pauses and Safari workarounds, big cards,
hold-to-enlarge, panels, How to play, the common Menu settings) and `cards.css` (the
themes, the Atkinson Hyperlegible font, cards, buttons and panels). A new card game
loads those first and adds its own `engine.js`, `app.js` and `style.css`; its service
worker caches the shared files too.

## Texas Hold'em

No-limit Texas Hold'em against 1 to 5 computer players (chosen in the Menu, default 3),
blinds 10/20, 1,000 chips each. It's an endless table: anyone who runs out buys back in.

- **The table:** each opponent's name, playing style, chips and last action, with the
  dealer button; the five shared cards and the **pot** in large type; your two cards
  bigger still, with your hand in words ("Your best hand: two pair, kings and 7s") and
  the cards that make it outlined in green.
- **Betting:** Fold / Check / Call and **Bet… / Raise…**, which opens a screen of big
  preset amounts (smallest allowed, 3× before the flop, half the pot, the pot, all in)
  plus − / + to fine-tune. Every move at the table is read aloud ("Hank raises to 60.").
- **Hint** gives a suggestion with your chances ("Call: calling 40 needs 22%, and you
  have about 38% against 2 players").
- **What did I do wrong?** (or **Review my play** after a hand you didn't lose) grades
  each of your decisions: your chances at that point against the kinds of hands the
  others' betting suggested, the pot odds, and a verdict (Good / OK / Mistake) with the
  reason. It's a careful estimate, not a poker solver.
- At the end of each hand a big box shows the result: who won ("🏆 You win!" or "Hank wins"),
  the winning hand with its five cards (the winner's own outlined), any side pots, and how many
  chips you gained or lost, with Next hand, the review, and OK to look at the table.
- **Hands** lists the poker hands from best to worst with example cards.
- **🎯 Chen score** is practice for the Chen formula, a quick way to score starting hands:
  tap what you think your two cards score (−1 to 20) and it says whether you're right, with
  the score worked out step by step. "Try another hand" deals random practice hands, and a
  running tally is kept.
- After a hand, tap an opponent whose cards were shown to see their two cards big, their best
  hand, and the five cards that make it. **Why did they bet like that?** explains each of their moves this
  hand: their estimated chances, the price of a call, and whether a bet was a bluff.
- **🔢 Show the math**, on each decision in the review and in "Why did they bet like that?",
  counts exactly instead of estimating (`poker/math.js`): which of the opponent's possible
  hands beat yours now (by kind, with simple rules like "any king" or "any two clubs"), your
  outs, and your chances over every possible finish, plus the pot odds. Before the flop,
  with too many boards to count, it ranks the starting hand, estimates your chances against
  1, 2, 3… players by simulation, explains why multiplying chances is only rough, and gives
  a rule of thumb you can do in your head (`quickEstimate`: pairs 50 plus 3 per step up;
  otherwise the high card's starting value, plus 1 per step the low card is above a 2, 2 if
  in a row, 1 if one apart, 3 if suited; each extra player takes off 30% of that for a hand
  under 50, a quarter from 50 to 70, a fifth above 70). Fitted to simulations of all 169
  kinds of starting hands: against one player it's within a point on average and 4 at
  worst; against 2-5 players, about 3 points on average. The computer
  players still use the quick simulation while playing.
- **📜 History** (or tap the pot) shows the betting so far this hand, street by street,
  blinds included, and the betting order for the current round with your place in it.
- Seats show D, SB and BB for the dealer button and the blinds, and under your cards it says
  where you act ("You act 3rd of 4"). How to play explains the button, the blinds and who
  goes first. When nobody raised your big blind, the button reads "Check (see the flop)".
  Your own D/SB/BB badge sits on your cards. The pot shows the bet to match, and How to play
  explains that a call matches the biggest bet, not the whole pot.
- Same speech, silent mode, message toggle, hold-to-enlarge and phone layout as the other
  card games.

The computer players (Rose, careful; Hank, likes to bluff; Mae, solid; Ozzie, bets big;
Lou, plays lots of hands) only use their own cards, the board and the betting. They
estimate their chances by dealing out hundreds of imaginary finishes.

`poker/engine.js` has the rules (hand ranking, blinds including heads-up, minimum raises,
all-ins, side pots, split pots); `poker/ai.js` the strategy and the review.

The screen (`poker/app.js`) never touches the real game. A *table* runs the game and sends
*frames*, `{ view, events }`, one per move; `poker/view.js` makes the view, which is only
what your seat may see (no deck, other players' cards only once shown, the computer
players' reasoning only for players who showed). The screen plays frames back at a
comfortable pace. `poker/table-local.js` is the offline table: the engine and the
computer players in the browser, saved in localStorage. `shared/table-remote.js` is the
table for games with friends: the same frames, from the server below. `node poker/test/view.test.js` checks that views
give nothing away, including a "swap test": two games that differ only in hidden cards
must look identical to your seat, move for move, until those cards are shown.
`node poker/test/math.test.js` checks the exact counts (including outs and agreement with a
long simulation). `node poker/test/engine.test.js` checks the hand ranking against the exact category
counts of all 2,598,960 five-card hands, seven-card hands against the best of 21,
side pots, and 7,500 random hands for chip conservation; `node poker/test/ai.test.js`
checks winning chances against known figures (aces vs a random hand: 85%), the review,
and that the computer players beat a random player.

### Poker with friends

Menu → **Play with friends**: enter your name, pick how many computer players fill the
empty seats, and tap *Start a table for friends*. You get a six-letter table code and a
*Send the invitation* button (the phone's share sheet, or a copied link). Friends open the
link (or Menu → Play with friends → enter the code), type their name and join; the person
who started the table taps *Start the game*. Up to six seats. The screen works exactly as
against the computer, except that "Why did they bet like that?" is only for computer players.

- Each move has a minute (a clock shows the last minute). If time runs out, the game checks
  for you if it can, or folds. Miss two turns in a row and you're *sitting out* (checking or
  folding at once) until you tap *I'm back*, make a move, or tap *Next hand*.
- *Next hand* deals once everyone present has tapped it, or 25 seconds after the first did.
- Reloading, or a phone going to sleep, is fine: the page reconnects and picks up your seat.
- Menu → *Leave the game with friends* goes back to your game against the computer, which
  was kept as it was. Offline play never needs the server.
- The invitation is the only key: anyone with the link can join until the game starts.
  Games are deleted 12 hours after the last move.

#### The server (`server/poker/`)

The same server also hosts Hearts and Spades (below), Cribbage, Gin Rummy, Reversi, Mancala, Goats and Tigers, and Crack the Code (see *Two-player games with a friend*): `kinds.js` says, for each game, how
its table is made, who may move now, how a computer or an absent person moves and what each
seat may see; `game.js` (seats, turns, deadlines) is the same for all of them. A game record's
`type` says which game it is (none means poker).

```
browser ──WebSocket──► API Gateway ──► Lambda (server/poker/handler.js) ──► DynamoDB
```

`game.js` is the game room (seats, the real table with the deck, turn deadlines), with no
AWS in it; `server.js` handles the messages (create, join, resume, start, act, next, tick,
leave) against any store; `dynamo-store.js` and `handler.js` connect it to AWS. The Lambda
runs the same `poker/engine.js`, `ai.js` and `view.js` as the browser, so a friend's
screen gets exactly the frames the offline game makes. Saving a game only succeeds if
nobody else saved since it was read (a version number), so two people pressing at once
can't corrupt it. Nothing polls: the server sends moves as they happen, and a turn's
deadline is enforced when any player's device notices it has passed and says so.
Tokens are random and only their hashes are stored.

Cost is pay-per-use with nothing running between games: DynamoDB on demand with items
that delete themselves (TTL), two weeks of logs, and API throttling (20 messages a second
across everyone). A few evenings of poker a month should cost cents.

Tests (no AWS needed): `cd server/poker && npm install && npm test` — 150 hands with three
people and two computer players checking chips, that nobody ever receives another
player's cards early, out-of-turn and bad messages, missed turns and sitting out,
simultaneous presses, reconnecting, and the Lambda handler against fake AWS services;
`test/tricks.test.js` plays whole games of Hearts and Spades with friends (passing at
once, partners, invitations for the wrong game, sitting out); `test/pairs.test.js` plays whole
games of the two-player games between two people.

Trying it locally: `cd server/poker && npm run dev` (a WebSocket server on port 8787 with
the same code; `POKER_TURN_MS=6000` for short turns), serve the repo with
`python3 -m http.server 8765`, and open `http://localhost:8765/poker/?server=ws://localhost:8787`
(or `/hearts/`, `/spades/`, `/cribbage/`, `/gin/`, `/reversi/`, `/mancala/`, `/tigers/`, `/code/`) in two browsers.

#### Keeping the cost down

- **The spending shutoff** (`server/poker/guard.js`): every 15 minutes a second small function
  estimates what the server has cost this month, and at the limit ($20 unless changed) switches
  playing with friends off. It comes back by itself on the first of the next month (UTC). Games against
  the computer never need the server. To change the limit, set the GitHub repository variable
  `MONTHLY_LIMIT_USD` and run the workflow; 0 keeps the server off. The estimate leans high. While
  the server is off, starting or joining a table says it can't be reached.
- **Limits for each visitor** (`server/poker/limits.js`): connections, messages and new tables,
  loose enough for a whole care home on one internet address. Whoever passes the message limit is
  told to wait half a minute and then disconnected; the game's page comes back to its seat by itself.
- If the server is switched off (or overloaded) in the middle of a game, the next move says the
  server didn't answer, instead of nothing happening.

`node server/poker/test/guard.test.js` checks both.

#### Deploying it

`.github/workflows/deploy-poker-server.yml` runs the tests and deploys
(`server/poker/infra/deploy.sh`: the CloudFormation stack in `infra/template.yaml`, then
the function's code) whenever server or game code changes on `main`. It signs in to AWS
with GitHub's OIDC, so no AWS keys are stored in GitHub. One-time setup:

1. With AWS credentials that can create IAM roles, from the repo:
   `server/poker/infra/setup-github-oidc.sh`. It creates the role
   `amd-apps-poker-deploy` (only `main` of this repository may use it, and only for this
   stack's resources) and prints its ARN.
2. In GitHub: Settings → Secrets and variables → Actions → **Variables**: add
   `AWS_DEPLOY_ROLE_ARN` with that ARN (a repository variable, not an environment one).
   Optionally, under the **Secrets** tab, add `POKER_ALERT_EMAIL` to get an email if the
   poker server's own AWS costs pass $5 in a month, or are forecast to (a secret, so it
   stays out of the public logs). Everything the stack makes is tagged `app=amd-apps-poker`;
   after the first deploy, switch that tag on in the AWS Billing console → Cost allocation
   tags, or the budget has nothing to count. (It can take a day for the tag to appear there.)
   The same address is told when the spending shutoff switches the server off or on; AWS first
   sends it a "Subscription Confirmation" email with a link to click. (The shutoff works without it.)
   If the setup was done before the shutoff existed, run `setup-github-oidc.sh` again first:
   the deploy role needs its newer permissions.
3. Run the workflow (Actions → Deploy poker server → Run workflow). Its summary shows the
   server's address, `wss://….execute-api.us-east-1.amazonaws.com/prod`. Put it in
   `shared/online-config.js` (used by every game with friends); until then the games say playing with friends isn't
   switched on yet.

## Hearts and Spades

Four players, thirteen cards each, follow suit, the highest card of the suit led takes the
trick. You play against three computer players (Rose, Hank and Mae), or with friends.

- **Hearts**: pass 3 cards (left, right, across, then no passing), the 2 of clubs leads, no
  points on the first trick, hearts can't be led until broken. Each heart is 1 point, the
  queen of spades 13; take all 26 (shoot the moon) and everyone else gets 26. The game
  ends at 100 (or 50, chosen in the Menu above *Start a new game*) and the lowest score wins.
  The computer players shoot the moon when their cards look strong enough: they pass low
  cards, then lead cards nobody can beat, and give up once someone else has a point. When
  one player has 8 or more points, all of them so far, and keeps winning tricks, the others
  try to stop them: they take a trick with points in it, keep high cards, and give hearts to
  anyone else who's winning. The numbers behind this are `MOON` in `shared/tricks/ai.js`.
- **Spades**: you and the player across are partners. Everyone bids how many tricks they'll
  take (or nil, none at all); spades are trumps and can't be led until broken. Making the
  team's bid scores 10 a trick plus 1 per extra trick (a bag); falling short loses 10 a
  trick; every 10 bags costs 100; nil is ±100 (a nil bidder's tricks count as bags). First
  team to 500 (or 300 or 200) wins; a team at −200 loses.
  **Blind nil**: when your team is 100 or more behind, you decide before seeing your cards
  (they stay face down: *Look at my cards* or *Bid blind nil*). It's ±200; after the bidding
  the blind nil bidder and their partner each give the other 2 cards. One per team: a
  computer partner lets you decide first, and once one of you bids it the other isn't asked.
  Menu → Blind nil turns it off. The computer players only go blind when 200 behind or when the
  other team is close to winning, deciding from the score alone (they never peek).
  When their partner bids nil they cover it: they lead high cards (sure winners first, or a
  suit the nil bidder is out of) and win tricks high when the nil bidder plays after them.
  When an opponent bids nil, the computer players try to break it: they lead low cards in
  suits the nil bidder still has, play low and don't trump when the nil bidder plays after
  them, and stay under the nil bidder's card when it's winning (this took them from breaking
  about 1 nil in 10 to about 1 in 2, and they beat the earlier version 58% of the time).
  Bids lean a little low, since being set costs more than a bag, and a king counts for less
  the longer its suit (someone is sooner out of it and can trump).
  The others' bids can tip a close bid: up a trick when they've bid low, down when they've
  bid high (3 is usual). Once their own team has made its bid, the computer players go for
  setting the other team if that takes at most 3 more of the tricks left, rather than
  avoiding bags; otherwise they avoid bags. The Hint says so when either is the reason.

The screen: everyone keeps a fixed place around the table, like north, east, south and
west: the player across from you at the top (your Spades partner, with a double border),
the players on your left and right at the sides, and you at the bottom. Each box shows
just the name and the card that player put on the trick (or their bid); tapping a player
tells their cards left, tricks, points or bid, and score (your own box does the same, and
reads out your cards by suit). In Spades each box also shows the bid in its bottom left
corner and the number of tricks won in its bottom right; in Hearts, tricks taken (left) and
points this hand (right, in red). The suit that was led shows large above the player on your left (`renderLed`); tap it to see the card. Whoever leads the trick has an L in the top left corner of their box, from when they have the lead (across from the D for the dealer), and the next player's place
is outlined (a finished trick stays up for a moment with the winner outlined); your hand
below, with cards you may not play dimmed (tapping one says why). The hand's cards shrink
to fit the space left on the screen (on a short phone the table's cards shrink too), so
nothing overlaps.
Tap a card, then **Play**. Passing: tap 3 cards, then **Pass**; the cards you received are
marked NEW until the first trick ends. Bidding: **Make your bid…** opens big number buttons
0 (nil) to 13; tap one, then the green **Bid N** button to make it (so a stray tap can't). **Hint** chooses for you and says why (from the computer players' own
reasoning). **Tricks** shows every trick of the hand; **Scores** every hand's score. Every
move is read aloud; same speech, silent mode, themes, sizes and phone layout as the other
card games.

The code is shared by both apps (`hearts/` and `spades/` hold only the page, icons and
service worker): `shared/tricks/engine.js` (the rules of both games),
`ai.js` (the computer players, which use only their own cards and what's been played, and
give the Hint), `view.js` (what one seat may see: other hands become card counts),
`table-local.js` (the offline table) and `app.js` (the screen, the same frames model as
poker). `node shared/tricks/test/tricks.test.js` checks the rules, passing, scoring (moon,
sets, bags, nil), that views give nothing away (including a swap test), whole games through
the offline table, and that the computer players beat random play (Hearts: about 26 points
a game against 90; Spades: 59 games in 60).

**With friends**: Menu → Play with friends works as in poker, on the same server. The game
always has four seats; computer players fill the empty ones. In Spades, two friends can
choose to sit as partners. When you pass cards in Hearts, everyone chooses at once. If time
runs out (a minute a move), or you're sitting out, the computer plays your move for you.
An invitation only works in the game it was made for.

## Two-player games with a friend

Cribbage, Gin Rummy, Reversi, Mancala, Goats and Tigers, and Crack the Code: Menu → **Play with a friend** (in all but
Cribbage and Gin Rummy also a choice under *New game*). As in poker, one person starts a table and sends the invitation, the other joins, and
the first taps *Start the game*. There are two seats and no computer player to fill one. The
game against the computer is kept as it was, and comes back when you leave.

- **Cribbage** allows two minutes a move; then the computer plays that move for you, and after
  two in a row you're sitting out until you tap *I'm back*. After the pegging, each person goes
  through the count of the hands at their own pace; the next deal starts when both have tapped
  *Next deal*, or two minutes after the first did.
- **Gin Rummy** also allows two minutes a move (drawing and throwing away are separate moves).
  The result of each hand stays up until you tap *Next hand*, in the same way.
  On your turn the time left is said aloud at one minute and at 15 seconds (or tap the clock), and
  you're told when the computer made a move for you, or when the next hand has started without you.
- **Reversi, Mancala, Goats and Tigers, and Crack the Code** have no time limit. A game is kept for two weeks after the last move, so
  it can go on for days. (Nothing tells you it's your turn while the page is closed.) Each person sees
  themselves as player 0 (the solid discs; the cups on the left or along the bottom), so what is
  theirs looks the same on both screens. In Mancala, whoever starts the table picks the number of
  stones. A move can't be taken back.
- If someone leaves for good, the computer plays on for them.

`shared/friends.js` has the panels (start, join, the table, leaving) and the connection, for any
two-player game. `cribbage/view.js` and `gin/table.js` make
what one person may see: hidden cards (nothing is hidden in the board games: see `boardKind` in
`kinds.js`) become `null` (so they can be counted, no more), and the players are
turned around so that you are always player 0, which is what the screens expect.
(In gin the two are called "you" and "cpu".) `gin/table.js` also has the flow of a hand between
two people; against the computer that's in `gin/app.js`.

## Reversi and Mancala

`shared/duel.js` and `duel.css` are everything around the board in a two-player board game: turns,
the computer (Easy, Medium, Very hard), two people sharing the screen or on their own devices, hints, taking a move back,
the panels and speech. Each game's `engine.js` has the rules and the computer player, and its
`app.js` the board and the words.

- **Look, then play.** Tapping a move only shows what it would do. The green button plays it;
  tapping it again clears it. The *Move* buttons go through every move, so nothing small has to be hit.
- **Shape as well as color.** In Reversi one side has solid discs, the other rings. In Mancala each
  cup shows a big number, and the other side's cups are inverted (dark numbers on solid light cups).
- **Hints that teach** (each game's `coach.js`, for Goats and Tigers too). Hint gives a move and its main
  reason; a *Why?* button beside it explains the idea, what the move does (in Reversi, how many
  moves it leaves the other side; in Mancala, what they could take next; in Goats and Tigers, the goats in
  danger and the room the tigers have), how it compares with the move you were looking at (or a tempting
  one), and a question to ask yourself next time. Near the end, Reversi and Mancala try to play the game out.
  While you're looking at a move of your own, the Hint button is *Good?*: it says whether that move is good,
  and why or why not (`judge` in each `coach.js`, and `shared/judge.js`).
- **Where they could play next.** In Reversi, looking at a move also shows, as small hollow dots, where the other
  player could go after it, in place of your own dots (Menu to hide them).
- **No help, like a real board** (Menu: the setting `real`, and `bare` in each `app.js`) turns off hints, dots, warnings
  and everything about what a move would do. The numbers and the score stay, since they're there to be read.
- **How did I do?** (On the result screen, against the computer only: `review` in `shared/duel.js` and each `app.js`.)
  Once a game ends, it takes a quick look at each of your moves and a longer one at those that seem to have cost the
  most, then shows the three that cost the most, in the order they were played: the board as it was, your move, a better one and why.
- **Finding a square** (Reversi, and Goats and Tigers: `Duel.numbered`). The rows and columns are numbered along the edges (Menu to hide them), and
  the two numbers for the move you're looking at light up. Holding any square shows and says its row and
  column, whose piece is there, and what playing there would do. In Mancala, holding a cup says how many stones it has,
  where the last one would land and what is across from it.
- **Slow enough to follow.** Discs land, then turn; stones drop one at a time (the speed is in the
  Menu, and a tap skips to the end).
- Mancala's board stands on end when the device is upright, so the cups can be wide.

Tests: `node reversi/test/engine.test.js` (move counts against the published ones) and
`node mancala/test/engine.test.js`. Both play whole games and check that each level beats the one
below. `coach.test.js` beside each checks what the hints say against the board (add `print` to read some).

## Goats and Tigers

Bagh-Chal, on the same `shared/duel.js`. The goats go first: 20 are put down one at a time, then
walk one step along the lines. Tigers walk, or jump a goat to the empty point behind it and take it
(they needn't). Five goats taken wins for the tigers; four tigers that can't move wins for the
goats. The same position three times, or 100 moves with no goat put down or taken, is a tie.

- Goats are rings with a G and tigers solid squares with a T (or pictures: Menu). Goats a tiger could
  take next are marked with an exclamation mark, which can be turned off.
- Tap a piece, then a dot; or a point that only one piece can reach. The *Move* buttons go through
  every move, or only those of the piece you've tapped.
- Players take turns having the goats, or choose a side for a new game. A move is one number:
  `625 + point` to put a goat down, else `25 * from + to`.

Test: `node tigers/test/engine.test.js` (the rules, whole games, and that each level beats the one below).

## Crack the Code

A code-breaking game in the family of the old pencil-and-paper game Bulls and Cows. Every shape has its
own outline and its own color. Each answer says how many shapes are in the right place (✓) and how
many more are right but in the wrong place (↔).

- **On your own:** crack the computer's code in 8, 10 or 12 guesses, or with no limit.
- **Against the computer, or a friend:** each chooses a secret code, then they take turns guessing the
  other's. If whoever went first cracks it, the other gets one last guess, so it can be a tie.
- **Hint** says how many codes still fit every answer and fills in one of them. An option in the Menu
  says when a guess can't be right.
- `code/engine.js` has the rules, the table for one or two players, `view` (what each may see: the other's
  secret only at the end) and the computer, which works only from its own guesses. Easy forgets many
  answers, Medium a few; Very hard uses them all and picks the guess that should tell it the most.

Test: `node code/test/engine.test.js`.

## Cribbage

Standard two-player cribbage against the computer: six cards each, two to the dealer's
crib, the starter (a jack is 2 for his heels), pegging to 31 with go and last card,
then the hands and crib counted (fifteens, pairs, runs, flushes, nobs), first to 121.
The deal alternates; the computer deals first. Skunks (under 91) and double skunks
(under 61) are announced.

- **Big cards** (the same look as Gin Rummy, including hold-to-enlarge) and a large
  **Count** during pegging, with the cards in the current count marked You or Me.
- **Two taps** to act: choose two cards and tap Put in crib; choose a card and tap
  Play. Cards that would go over 31 are dimmed; when nothing fits, a big **Go** button
  appears.
- **After the last card** the table stays in view for a moment (until the voice is done), then
  a box says what each player scored in the play, what for, and where the game stands. It
  stays until you tap **Count the hands**.
- **Counting the hands** gets its own screen: the four cards and the starter, then each
  item with its cards ("Fifteen 4: 4♣ + 5♦ + 6♠", "A run of 4: 3♠ 4♣ 5♦ 6♠"), read aloud
  the way people count ("fifteen 2, fifteen 4, a pair makes 6…").
- **The score** sits in the top bar; tapping it opens a **pegboard**: three streets of
  40 holes per player plus the game hole, each player with a front and back peg.
- **Hint** suggests which two cards to put in the crib (with the kept hand's average
  score) and which card to play; the same speech, silent mode and
  phone layout as Gin Rummy.
- **Messages** always show. **💬 Earlier messages** lists everything said this game, newest
  first and grouped by deal; tapping one reads it aloud. The computer waits while it's open.

`cribbage/engine.js` is written for any number of players: the deal and the pegging
already handle 3 (five cards each, one from the deck to the crib) and 4. The screen is
two-player for now. `node cribbage/test/engine.test.js 400` checks the hand scoring
against an independent brute-force scorer on 20,000 random hands, plus known hands
(the 29), pegging cases, and full computer games for 2, 3 and 4 players (Medium beats
Easy about three games in four).

## Gin Rummy

Standard gin rummy against the computer: 10-card hands, knock with 10 or less, 25-point
gin and undercut bonuses, first to 100, with game (100), per-hand (25) and shutout
(double) bonuses. The first face-up card goes to the non-dealer, then the dealer; if both
pass, the non-dealer draws. The deal alternates. A hand with two cards left in the deck
and no knock doesn't count.

Low-vision design:

- **High contrast** themes (yellow on black by default, also white on black and black
  on white), size settings, and the
  [Atkinson Hyperlegible](https://brailleinstitute.org/freefont) font, designed by
  the Braille Institute for low-vision readers.
- **Big, simple cards**: just a huge number and suit, no small corner marks or
  picture-card art, never overlapping.
- **Four suit colors** (spades white/black, hearts red, diamonds orange, clubs green), so
  hearts and diamonds never look alike.
- **The hand arranges itself**: with "Put my melds first" checked (the default), runs and
  sets come first in solid boxes and the loose cards follow in a dashed box, sorted by
  suit or by number; unchecked, the whole hand is sorted that way. The deadwood total is
  always shown.
- **You can arrange the loose cards yourself**: drag a card to a new spot, or choose it
  and tap ◀ / ▶ beside Discard. Your order is kept as cards come and go (a new card joins
  at the end). The **⇅ Sort by…** button beside "Your hand" sorts them again in one tap,
  switching between by suit and by number.
- **Spoken table talk**: every computer move is read out ("I took your 8 of hearts. I
  threw away the jack of clubs."), and every card you tap is named along with its role.
- **Two taps to discard** (choose a card, then Discard / Knock / Gin), so a mis-tap
  can't throw the wrong card. Knock and Gin buttons appear only when allowed.
- **Hint** suggests whether to take the discard and which card to throw away, says why,
  and selects the card for you.
- **Played** lists the discard pile by suit and the cards the computer picked up, and can
  read them aloud (optional memory help).
- **No hints** (Menu, in all five card games and the code-breaking game: the setting `hints`) takes the Hint button away, and "What should I bid?" in
  Hearts and Spades. Anything with the class `hint-part` goes.
- **Hold a card to see it big**: pressing and holding any card in the hand, or the
  discard pile, shows a large copy above the finger; letting go or starting to drag hides
  it. Looking at the discard this way doesn't take it; a quick tap or the button does.
  All the card games work this way (`shared/ui.js`): a tap does what the card does, and a
  hold (0.4 seconds) only shows the card and says its name.
- **Hold anything else to read it big**: in every game, holding a button or a message for half
  a second shows its words very big and says them; letting go does nothing else
  (`shared/hold.js`). Single letters and
  ordinary links are left out (the button back to all the games is not). `data-hold` on an element gives other words to show.
- **On phones** the cards are laid out about four to a row instead of six, so each is much
  bigger; finished melds are drawn smaller so the loose cards stay large. If the
  whole hand still wouldn't fit, the cards shrink a little.
- **Messages** always show, in a box of fixed size beside the piles, so they never push the
  hand down; a long one scrolls. While you take your turn, the other player's last move stays
  above your own.
- **Play silently** (Menu → Speech) turns all speech off. Hints, the score and the
  hand summary then appear in the message box instead, and the speech-only settings and
  buttons are hidden.
- **Layoffs and scoring are done automatically**, with a results screen showing both
  hands, laid-off cards and the running score.

### The computer opponent

`gin/engine.js` holds the rules and strategy. The computer only uses its own hand and
public information (the discard pile and what you've picked up), never your cards or the
deck order.

- **Easy**: makes its melds but plays loosely: sometimes keeps the wrong card or passes
  on a useful discard.
- **Medium**: finds its best melds, keeps pairs and near-runs whose missing cards are
  still live, takes a discard only when it completes or extends a meld (or gets it down
  to knocking range), and knocks as soon as it can.

- **Hard** (`gin/hard.js`) looks ahead: for each choice it imagines 600 hands you might be
  holding, given what you've picked up, thrown away and left lying, plays each one out quickly,
  and does what comes out best on average. So it's three times less likely to throw a card close
  to one you took than close to one you left, and it often waits for a better moment to knock.
  It takes a few hundredths of a second.

`node gin/test/engine.test.js 2000` runs the rule tests and computer-vs-computer matches.
Medium wins about two hands in three against Easy. Hard and Medium win about as many hands as
each other, but Hard's are worth more: over 4,000 hands it gained 4.0 points a hand on Medium
(give or take 0.7). Making Hard refuse more firmly to throw useful cards made it weaker.
**Hint** asks the Hard player, whatever the level, and says when a card could help the other
player or when it's better to wait than to knock. **Played** shows the discard pile by suit and by who threw each card, and what each player has
picked up.

### Hosting

The site is plain static files, published by GitHub Pages ("Deploy from a branch",
`main`, root folder) automatically on every push to `main`. It is at
https://ramakocherlakota.github.io/big-games/. The `.nojekyll` file tells GitHub to
serve the files as-is.

Most of the AWS resources are named `amd-apps-poker`, from when this project had that name:
they're only names, and renaming them would mean making them again. The deploy role trusts this
repository by name and number (`server/poker/infra/github-oidc-trust-policy.json`); GitHub puts
both in the token it shows AWS, so after a rename, add the new name there and run
`setup-github-oidc.sh` again. `tools/old-address/` is what the small repository now called
`amd-apps` holds: pages that forward old links to the same place here.

To try it locally: `python3 -m http.server` in the repo root, then open
http://localhost:8000/.
