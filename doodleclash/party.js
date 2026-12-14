'use strict';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const letter = /[\p{L}\p{N}]/u;
const difficulties = ['easy', 'medium', 'hard'];
const modes = ['classic', 'mixed', 'chaos'];
const assistance = ['both', 'count', 'blanks', 'off'];
const packs = {
  general: 'General', gaming: 'Gaming', anime: 'Anime', movies: 'Movies & TV',
  india: 'India', world: 'Around the World', science: 'Science & Tech',
  people: 'People & Professions', comedy: 'Funny Situations',
};
const modifiers = {
  monochrome: { name: 'Monochrome', instruction: 'Draw in black. The eraser still works.', palette: ['#171717'] },
  noRegrets: { name: 'No Regrets', instruction: 'No eraser, undo, or clear.', noCorrections: true },
  speed: { name: 'Speed Demon', instruction: 'You have 30 seconds to draw.', duration: 30 },
  thin: { name: 'Thin Line', instruction: 'Draw with a 2 px brush.', size: 2 },
  big: { name: 'Big Brush Energy', instruction: 'Draw with a 30 px brush.', size: 30 },
  limited: { name: 'Limited Palette', instruction: 'Draw with navy, orange, or teal.', palette: ['#171717', '#f97316', '#14b8a6'] },
  mirror: { name: 'Mirror Madness', instruction: 'Every mark is mirrored across the center.', mirror: true },
  oneStroke: { name: 'One Stroke', instruction: 'Keep your finger or mouse pressed. Lifting it ends your only stroke.', oneStroke: true, noCorrections: true },
};

function norm(value) {
  return String(value).normalize('NFKD').toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[^\p{L}\p{N}\p{M}]/gu, '').normalize('NFC');
}

function isClose(guess, answer) {
  const a = wordParts(guess);
  const b = wordParts(answer);
  const length = Math.min(a.length, b.length);
  const limit = length >= 8 ? 2 : length >= 4 ? 1 : 0;
  if (!limit || Math.abs(a.length - b.length) > limit || guess === answer) return false;
  let prior = b.map((_, index) => index + 1);
  prior.unshift(0);
  let older;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row[j] = Math.min(row[j - 1] + 1, prior[j] + 1, prior[j - 1] + Number(a[i - 1] !== b[j - 1]),
        swap ? older[j - 2] + 1 : Infinity);
    }
    older = prior;
    prior = row;
  }
  return prior[b.length] <= limit;
}

function wordParts(word) {
  return Array.from(segmenter.segment(word), item => item.segment);
}

function wordAssistance(parts, mode, revealOrder, stages) {
  if (mode === 'off') return {};
  const positions = parts.flatMap((part, index) => letter.test(part) ? [index] : []);
  const shown = new Set(revealOrder.slice(0, Math.min(stages, Math.max(0, positions.length - 1))));
  const output = {};
  if (mode !== 'blanks') output.letterCount = positions.length;
  if (mode !== 'count') {
    output.mask = parts.map((part, index) => letter.test(part) && !shown.has(index) ? '_' : part).join('');
  } else if (shown.size) {
    output.reveals = positions.flatMap((index, i) => shown.has(index) ? [{ position: i + 1, letter: parts[index] }] : []);
  }
  return output;
}

function playable(pool, difficulty, choiceCount) {
  const relevant = difficulty === 'mixed' ? pool : pool.filter(entry => entry.difficulty === difficulty);
  return new Set(relevant.map(entry => norm(entry.word))).size >= choiceCount;
}

function textField(value, min, max) {
  if (typeof value !== 'string' || value.length > max || /[\p{Cc}\p{Bidi_Control}]/u.test(value)) return null;
  const text = value.trim();
  return text.length >= min ? text : null;
}

function validatePack(raw, occupied = new Set()) {
  const id = raw?.id;
  const name = textField(raw?.name, 2, 32);
  if (typeof id !== 'string' || !/^custom-[a-z0-9]{8,24}$/.test(id) || !name ||
      !Array.isArray(raw.entries) || raw.entries.length < 3 || raw.entries.length > 60) {
    throw new Error('Use a pack name (2–32 characters) and 3–60 entries.');
  }
  const seen = new Set(occupied);
  const entries = raw.entries.map((entry, index) => {
    const word = textField(entry?.word, 1, 64);
    const category = textField(entry?.category, 2, 32);
    const hint = textField(entry?.hint, 8, 160);
    const aliases = Array.isArray(entry?.aliases) && entry.aliases.length <= 6
      ? entry.aliases.map(alias => textField(alias, 1, 64)) : null;
    const keys = [word, ...(aliases || [])].map(value => value && norm(value));
    const clueKey = hint && norm(hint);
    if (!word || !category || !clueKey || !difficulties.includes(entry?.difficulty) || !aliases ||
        keys.some(key => !key || !letter.test(key) || clueKey === key || (key.length >= 4 && clueKey.includes(key)))) {
      throw new Error('Entry ' + (index + 1) + ' needs an answer, category, difficulty, and a clue without the answer or aliases.');
    }
    for (const key of keys) {
      if (seen.has(key)) throw new Error('Entry ' + (index + 1) + ' has a duplicate answer or alias.');
      seen.add(key);
    }
    return { word, category, hint, difficulty: entry.difficulty, aliases, pack: id };
  });
  return { id, name, entries };
}

module.exports = { letter, packs, modes, modifiers, assistance, norm, isClose, wordParts, wordAssistance, playable, validatePack };
