# DoodleClash

## Architecture

The Git root contains the app in `doodleclash/`. Run npm commands from that directory. The app requires Node.js 20 or later and uses npm with a committed lockfile.

- `doodleclash/server.js` serves the frontend with Express and handles rooms, turns, scoring, reconnects, and shared drawing through Socket.IO. Room state lives in one server process. The default port is 3000 and the health endpoint is `/health`.
- `doodleclash/public/` contains the browser UI, Canvas rendering, and Socket.IO client code. The server serves these files directly.
- `doodleclash/words.json` is the server-only dictionary. Its optional generator is `doodleclash/make_words.py`.

## Development

Use `npm ci` for a clean install and `npm start` to run locally. Keep changes focused and preserve existing Socket.IO events, payloads, and game rules unless the task calls for changing them. Keep answers and private hints scoped to the intended socket. When changing dependencies, commit the manifest and lockfile together. Keep local configuration, credentials, and generated files out of Git.

## Verification

Run these commands from `doodleclash/`:

```sh
node offline-check.js
npm test
node --check server.js
node --check test.js
node --check offline-check.js
node --check public/app.js
```

The offline script checks game logic and the dictionary. The integration test starts its own server and uses real local Socket.IO clients. For UI or multiplayer changes, also use two browser sessions to join a private room and play a match. Check drawing, fill, undo, guessing, and the scoreboard. Include touch input when working on the Canvas.

## Branches and releases

Keep `main` stable. Use `party-update` for the next development phase. Before releasing, run the verification commands on the intended commit and check the version in `package.json` and `package-lock.json`. Tag the verified stable commit with the matching annotated `vMAJOR.MINOR.PATCH` tag. Check the existing remote branch and tag before publishing Git refs.

Confirm whether publishing to a branch can trigger a Render deploy. For repository-only changes, use Render's documented auto-deploy skip directive on commits pushed to a deploy branch. Make service changes and deployments only when explicitly requested.
