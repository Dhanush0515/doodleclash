# DoodleClash v1.0
Private-room multiplayer drawing and guessing game. Node.js, Express, Socket.IO and native HTML Canvas. No database or paid APIs.

## Deploy without VS Code or Terminal
1. Extract the ZIP. Open the `doodleclash` folder.
2. Create a new repository on GitHub named `doodleclash` (private is fine). Don't overwrite Blind XO.
3. Open the repository's upload files page and drag the CONTENTS of the extracted project folder into it, including the `public` directory. Commit. Ensure `package.json`, `server.js`, `words.json` and `public/` appear at repository root.
4. Open https://dashboard.render.com/ and choose New > Web Service. Connect your new GitHub repository.
5. Name: doodleclash (or another available name); Language: Node; Branch: main; Root Directory: blank; Build Command: `npm install`; Start Command: `npm start`; Instance: Free (or paid if preferred). Select a nearby available region. Create the service.
6. Open the generated onrender.com URL. Create a room and share its code or invitation link. Test with separate browsers or a private window.

## Local development (optional)
Install Node.js 20 or newer, open Terminal in the extracted folder, run `npm install`, then `npm start`. Visit http://localhost:3000. localhost is not accessible to friends over the internet without additional networking.

## Tests
`node offline-check.js` tests game logic using an in-process fake Socket.IO adapter. `npm test` runs a real local Socket.IO integration smoke test after dependencies have been installed. The latter manipulates the server deadline in the test to avoid waiting 65 seconds for hints. Test mobile touch, fill/undo and complete matches manually as well. Actual network integration could not be run in the authoring environment because npm registry DNS access failed.

## Rules
- 2–12 guests; room code is 6 letters. Host sets 45–120 seconds, 1–5 rounds, difficulty and packs.
- Each round gives every connected starting player a drawing turn. Three word choices, 10 seconds to select; auto-select if time expires. Mixed mode offers mostly medium choices. Words are not repeated until the selected pool needs replenishment. Choose the pack(s) everyone knows.
- Guesser points = round(100 + 700 × fraction of drawing time remaining) + position bonus (200, 120, 60, 0). Hint users get 65% of that total, rounded. No points for a wrong answer.
- Artist earns round(raw guess points × 0.35 × min(1, 3/number of eligible guessers)) per correct guess, capped at 1,000 total per turn. Hint penalty does not reduce artist points.
- Guess validation ignores case, spaces and punctuation and accepts selected aliases. No fuzzy matching. Correct answers are not publicly echoed. Correct guessers' chat input locks through the turn results; drawing players cannot type while drawing.
- Clutch Hint is private, once per turn, in the last 15 seconds. No letter reveals. Word lengths and selected pack remain visible.
- Mouse or touch; pen, white eraser, fill, custom colors, brush size, undo and clear. B/E/F shortcuts and Ctrl/Cmd+Z for undo.
- Turn ends when all active guessers solve or the timer expires. Final scores and awards follow. Host can replay with the same settings.

## Files
- `server.js`: room and game logic, validation, scoring, timers.
- `public/index.html`, `style.css`, `app.js`: frontend.
- `words.json`: 2,082 prompt entries, clues, difficulty and aliases, with some overlapping terms across themed packs. Kept outside public folder.
- `make_words.py`: source for generating dictionary (optional, Python not required to play).
- `test.js`, `offline-check.js`: tests.
- `render.yaml`: optional Render blueprint.

## First-release limits
This is a starter build, not a load-tested public production service. Rooms and scores live in memory, and are lost if Render restarts or sleeps. Run one server instance. Reconnect tokens are stored per browser tab; reconnecting restores scores and the current drawing when the room remains alive, but a disconnected artist's turn ends immediately. A room with no connected players expires after two minutes. Mid-match new guests cannot join. No permanent accounts, moderation dashboard, kick/vote system, public matchmaking or user-entered custom word editor in this version. Themed packs are built-in, and the JSON can be extended by editing the repository. Difficulty is editorial rather than play-tested; hard prompts may be very challenging. Test a full match before inviting a large group.
