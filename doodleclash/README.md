# DoodleClash v1.1.0-dev.1
Private-room multiplayer drawing and guessing game. Node.js, Express, Socket.IO and native HTML Canvas. No database or paid APIs.

## Local development

From the repository root, run:

```sh
cd doodleclash
npm ci
npm start
```

Use Node.js 20 or newer. The game runs on port 3000 by default and accepts a `PORT` override. The health check is `GET /health`. Start a private room and use a separate browser session to join as a second player.

## Tests

```sh
node offline-check.js
npm test
node --test party-test.js
for file in *.js public/*.js; do node --check "$file" || exit; done
```

The offline test covers the original game logic and dictionary. The integration tests use local Socket.IO clients and exercise private choices, hints, guessing, scoring, and server enforcement. For browser changes, play a two-player match, including touch drawing, fill, undo, and the final scoreboard.

## Party Update

- **Precision** gives the host four assistance settings: count + blanks (default), count only, blanks only, and disabled. Optional reveals disclose at most one more letter or digit at 50% and 75% of drawing time and keep at least one hidden. Count-only reveals specify positions. Guesses accept multi-word answers, punctuation variants, and Unicode. Close spellings earn no points and receive limited private feedback. The artist can request three new choices once within the original choice timer when the selected pool has enough alternatives.
- **Dictionary** has 2,269 built-in records and 2,262 unique normalized answers. This checkpoint adds 187 original prompts and retains the 2,082 legacy records, including some overlap between existing packs. New packs cover India, world cultures, science and technology, careers, and funny situations, with additions to games, anime, and film.
- **Chaos** is optional. Classic has no modifiers, Classic + Chaos rolls per turn (20% by default), and Chaos modifies every turn. The eight modifiers are Monochrome, No Regrets, Speed Demon, Thin Line, Big Brush Energy, Limited Palette, Mirror Madness, and One Stroke. Speed Demon uses a 30-second timer and scores based on that timer.

### Custom packs

Open **Custom packs** as the host. Create a named pack or edit a saved one, then choose **Save to room**. Select the pack in the lobby to use it. Saved packs are stored in the host's browser and can be exported to JSON. Room packs last as long as the room. Each room supports up to five custom packs, with 3–60 entries per pack and a combined limit of 65,000 characters. Import files are limited to 64 KB.

TXT accepts one entry per line, with tabs or vertical bars between answer, clue, difficulty, category, and optional comma-separated aliases. A file containing only answers can be imported as a draft and needs clues, difficulties, and categories before saving. JSON accepts an array of entries or an object with a name and entries:

```json
{
  "name": "Invented Objects",
  "entries": [
    {
      "word": "Lemon-powered clock",
      "hint": "Fruit juice and two electrodes make a timekeeper tick",
      "difficulty": "medium",
      "category": "Invented objects",
      "aliases": ["Citrus clock"]
    }
  ]
}
```

Add at least three distinct entries before saving. Difficulties are `easy`, `medium`, and `hard`. Use descriptive clues without the answer. The server rejects duplicate answers and aliases across the built-in dictionary and room packs. A match requires three different prompts at its selected difficulty.

## Rules
- 2–12 guests; room code is 6 letters. Host sets 45–120 seconds, 1–5 rounds, difficulty and packs.
- Each round gives every connected starting player a drawing turn. Three word choices, 10 seconds to select; auto-select if time expires. Mixed mode offers mostly medium choices. Words are not repeated until the selected pool needs replenishment. Choose the pack(s) everyone knows.
- Guesser points = round(100 + 700 × fraction of drawing time remaining) + position bonus (200, 120, 60, 0). Hint users get 65% of that total, rounded. No points for a wrong answer.
- Artist earns round(raw guess points × 0.35 × min(1, 3/number of eligible guessers)) per correct guess, capped at 1,000 total per turn. Hint penalty does not reduce artist points.
- Guess validation ignores case, spaces and punctuation and accepts selected aliases. No fuzzy matching. Correct answers are not publicly echoed. Correct guessers' chat input locks through the turn results; drawing players cannot type while drawing.
- Clutch Hint stays private, costs 35% of guesser points, and is available once per turn in the last 15 seconds. Progressive letter reveals are a separate host option.
- Mouse or touch; pen, white eraser, fill, custom colors, brush size, undo and clear. B/E/F shortcuts and Ctrl/Cmd+Z for undo.
- Turn ends when all active guessers solve or the timer expires. Final scores and awards follow. Host can replay with the same settings.

## Files
- `server.js`: room and game logic, validation, scoring, timers.
- `public/index.html`, `style.css`, `app.js`: frontend.
- `words.json` and `party-words.json`: server-only original and expansion prompts.
- `party.js`: assist modes, close-guess matching, pack validation and Chaos modifier definitions.
- `public/packs.js`: custom pack editor and import/export.
- `make_words.py`: source for generating dictionary (optional, Python not required to play).
- `test.js`, `offline-check.js`, `party-test.js`: tests.
- `render.yaml`: optional Render blueprint.

## First-release limits
This is a starter build, not a load-tested public production service. Rooms and scores live in memory, and are lost if Render restarts or sleeps. Run one server instance. Reconnect tokens are stored per browser tab; reconnecting restores scores and the current drawing when the room remains alive, but a disconnected artist's turn ends immediately. A room with no connected players expires after two minutes. Mid-match new guests cannot join. No permanent accounts, moderation dashboard, kick/vote system, public matchmaking or user-entered custom word editor in this version. Themed packs are built-in, and the JSON can be extended by editing the repository. Difficulty is editorial rather than play-tested; hard prompts may be very challenging. Test a full match before inviting a large group.
