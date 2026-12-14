'use strict';

const packStorageKey = 'dc-custom-packs';
const packDialog = $('packDialog');
const savedPack = $('savedPack');
const packEntries = $('packEntries');
const packName = $('packName');
const packStatus = $('packStatus');
const savePack = $('savePack');
const deletePack = $('deletePack');
const exportPack = $('exportPack');
let library = [];

try {
  const stored = JSON.parse(localStorage.getItem(packStorageKey) || '[]');
  if (Array.isArray(stored)) library = stored.filter(pack => pack && typeof pack.id === 'string' &&
    typeof pack.name === 'string' && Array.isArray(pack.entries));
} catch {}

function setPackButtons(busy = false) {
  const existing = library.some(pack => pack.id === savedPack.value);
  savePack.disabled = busy;
  deletePack.disabled = busy || !existing;
  exportPack.disabled = busy || !existing;
}

function formatEntries(entries) {
  return entries.map(entry => {
    if (typeof entry === 'string') return entry;
    if (!entry || typeof entry !== 'object' || !['word','hint','difficulty','category'].every(key =>
        typeof entry[key] === 'string' && !/[\t\r\n]/.test(entry[key])) ||
        (entry.aliases !== undefined && (!Array.isArray(entry.aliases) ||
          entry.aliases.some(alias => typeof alias !== 'string' || /[\t\r\n]/.test(alias))))) {
      throw new Error('Each JSON entry needs word, hint, difficulty, category, and optional string aliases.');
    }
    return [entry.word,entry.hint,entry.difficulty,entry.category,entry.aliases?.length ? JSON.stringify(entry.aliases) : ''].join('\t');
  }).join('\n');
}

function openPack(id = '') {
  savedPack.replaceChildren(new Option('New pack',''));
  for (const pack of library) savedPack.append(new Option(pack.name,pack.id));
  savedPack.value = id;
  const current = library.find(pack => pack.id === id);
  packName.value = current?.name || '';
  packStatus.textContent = '';
  try { packEntries.value = current ? formatEntries(current.entries) : ''; }
  catch (error) { packEntries.value = ''; packStatus.textContent = error.message; }
  setPackButtons();
}

function storeLibrary() {
  try { localStorage.setItem(packStorageKey,JSON.stringify(library)); }
  catch { packStatus.textContent += ' Browser storage is unavailable. Export a copy to keep it.'; }
}

function modifyRoomPacks(update, onSuccess) {
  setPackButtons(true);
  socket.timeout(5000).emit('customPacks', update, (error, result) => {
    setPackButtons();
    if (error || !result?.ok) {
      packStatus.textContent = result?.error || 'The server did not confirm the change. Try saving again.';
      return;
    }
    onSuccess();
    storeLibrary();
  });
}

$('managePacks').onclick = () => { openPack(); packDialog.showModal(); };
$('closePacks').onclick = () => packDialog.close();
savedPack.onchange = () => openPack(savedPack.value);
$('importPack').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 64000) throw new Error('Import files must be at most 64 KB.');
    const source = (await file.text()).replace(/^\uFEFF/,'');
    if (/\.json$/i.test(file.name)) {
      const data = JSON.parse(source);
      const entries = Array.isArray(data) ? data : data?.entries;
      if (!Array.isArray(entries) || entries.length > 60) throw new Error('Import up to 60 entries.');
      packEntries.value = formatEntries(entries);
      if (typeof data.name === 'string') packName.value = data.name;
    } else {
      const lines = source.split(/\r?\n/).filter(line => line.trim());
      if (lines.length > 60) throw new Error('Import up to 60 lines.');
      packEntries.value = lines.join('\n');
    }
    packStatus.textContent = 'Imported into the editor. Complete any missing fields, then save.';
  } catch (error) { packStatus.textContent = error.message; }
};

savePack.onclick = () => {
  const id = savedPack.value || 'custom-' + Array.from(crypto.getRandomValues(new Uint8Array(8)),
    value => value.toString(16).padStart(2,'0')).join('');
  let entries;
  try {
    entries = packEntries.value.split(/\r?\n/).filter(line => line.trim()).map(line => {
      const fields = line.split(line.includes('\t') ? '\t' : '|').map(field => field.trim());
      if (fields.length < 4 || fields.length > 5) throw new Error('Each line needs four fields and optional aliases.');
      const [word,hint,difficulty,category,aliases = ''] = fields;
      return {word,hint,difficulty,category,aliases:aliases.startsWith('[')
        ? JSON.parse(aliases) : aliases.split(',').map(value => value.trim()).filter(Boolean)};
    });
  } catch (error) { packStatus.textContent = error.message; return; }
  const pack = {id,name:packName.value.trim(),entries};
  if (entries.length < 3 || entries.length > 60 || JSON.stringify(pack).length > 64000) {
    packStatus.textContent = 'Use 3–60 entries with up to five fields and less than 64 KB of text.';
    return;
  }
  modifyRoomPacks({upsert:pack}, () => {
    library = [...library.filter(item => item.id !== id),pack];
    openPack(id);
    packStatus.textContent = 'Saved. Select the pack under Word packs to include it in the match.';
  });
};

deletePack.onclick = () => {
  const id = savedPack.value;
  modifyRoomPacks({remove:id}, () => {
    library = library.filter(pack => pack.id !== id);
    openPack();
    packStatus.textContent = 'Pack deleted.';
  });
};

exportPack.onclick = () => {
  const pack = library.find(item => item.id === savedPack.value);
  if (!pack) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify({name:pack.name,entries:pack.entries},null,2)],
    {type:'application/json'}));
  const link = el('a');
  link.href = url;
  link.download = (pack.name.replace(/[^\p{L}\p{N}_-]+/gu,'-') || 'doodleclash-pack') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
