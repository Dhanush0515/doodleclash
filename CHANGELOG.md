# Changelog

## 1.1.0-dev.2-partial

- Added optional guessing streaks. Each consecutive solve after the first adds 5%, up to 25%. Missed guessing turns reset the streak, drawing leaves it intact, and Clutch Hint still deducts 35%.
- Added live emoji reactions with short animations and server rate limits. Reactions have no per-match usage limit.

## 1.1.0-dev.1 · Gameplay Expansion

- Added host controls for letter count, answer blanks, and timed reveals. Added Unicode-aware exact and close guesses and one artist choice replacement per turn when three alternatives are available.
- Added 187 curated prompts across Indian and international culture, science and technology, professions, games, anime, film, and funny situations. The server now loads 2,269 built-in records representing 2,262 unique normalized answers. All 2,082 legacy records remain.
- Added a host editor with TXT and JSON import, JSON export, browser storage, and server-side validation of custom packs.
- Added Classic + Chaos and Chaos modes with eight server-selected drawing modifiers, room instructions, and synchronized board replay.
- Preserved Clutch Hint and its 35% penalty, Classic mode, the original scoring rules, and the in-memory room model.
