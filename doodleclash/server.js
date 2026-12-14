const express=require('express'), http=require('http'), {Server}=require('socket.io'), crypto=require('crypto');
const { packs, modes, modifiers, assistance, norm, isClose, wordParts, wordAssistance, playable, validatePack } = require('./party');
const legacyWords = require('./words.json').map(entry => ({ ...entry, category:packs[entry.pack] }));
const builtInWords = [...legacyWords, ...require('./party-words.json')];
const builtInKeys = new Set(builtInWords.flatMap(entry => [entry.word, ...entry.aliases].map(norm)));
const modifierIds = Object.keys(modifiers);
const app=express(), server=http.createServer(app), io=new Server(server,{maxHttpBufferSize:100000});
app.use(express.static(__dirname+'/public')); app.get('/health',(_,res)=>res.send('ok'));
const rooms=new Map(), alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ';

const clean=(s,n)=>String(s??'').trim().slice(0,n);
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const players=r=>[...r.players.values()]; const active=r=>players(r).filter(p=>p.online); const artist=r=>r.players.get(r.artist);
const publicPlayer=p=>({id:p.id,name:p.name,avatar:p.avatar,score:p.score,online:p.online,guessed:p.guessed,rank:p.rank,elapsed:p.elapsed,earned:p.earned,drawPoints:p.drawPoints,streak:p.streak || 0});
function state(r) {
  const drawing = r.phase === 'draw';
  return {
    code:r.code, host:r.host, settings:r.settings, phase:r.phase, players:players(r).map(publicPlayer),
    artist:r.artist, round:r.round, deadline:r.deadline, serverNow:Date.now(), turn:r.turn,
    pack:drawing ? packs[r.word.pack] || 'Custom pack' : undefined,
    answer:r.phase==='results'||r.phase==='finished' ? r.word?.word : undefined,
    awards:r.awards||null, modifier:r.modifier, drawDuration:r.drawDuration,
    strokeUsed:!!r.strokeClosed, packOptions:packOptions(r),
    ...(drawing ? wordAssistance(r.wordParts, r.settings.assistance, r.revealOrder, r.revealStage) : {}),
  };
}
function emit(r){io.to(r.code).emit('state',state(r))}
function privateState(r,p) {
  if (!p.online) return;
  const selecting = p.id === r.artist && r.phase === 'choose';
  io.to(p.socket).emit('private', {
    word:p.id === r.artist && r.phase === 'draw' ? r.word.word : null,
    choices:selecting ? r.choices.map((w,i) => ({index:i,word:w.word,difficulty:w.difficulty,pack:packName(r,w.pack),category:w.category})) : null,
    replaceChoices:selecting && !r.replaced && choicePool(r, r.choices).length >= 3,
    turn:r.turn, choiceRevision:selecting ? Number(r.replaced) : undefined,
    hint:p.hinted && r.phase==='draw' ? r.word.hint : null, hinted:!!p.hinted,
  });
}
function schedule(r,ms,fn){clearTimeout(r.timer);r.deadline=Date.now()+ms;r.timer=setTimeout(()=>{if(rooms.get(r.code)===r)fn(r)},ms)}
function message(r,type,text,name){io.to(r.code).emit('chat',{type,text,name})}
function packOptions(r) {
  return [...Object.entries(packs), ...(r?.customPacks || []).map(pack => [pack.id, pack.name])];
}

function packName(r, id) {
  return packs[id] || r.customPacks.find(pack => pack.id === id)?.name;
}

function settings(s = {}, customPacks = []) {
  if (!s || typeof s !== 'object') s = {};
  const available = new Set(packOptions({customPacks}).map(([id]) => id));
  const selected = Array.isArray(s.packs) ? [...new Set(s.packs.filter(id => available.has(id)))] : [];
  return {
    duration:[45,60,80,90,120].includes(+s.duration) ? +s.duration : 80,
    rounds:[1,2,3,4,5].includes(+s.rounds) ? +s.rounds : 3,
    difficulty:['mixed','easy','medium','hard'].includes(s.difficulty) ? s.difficulty : 'mixed',
    packs:selected.length ? selected : ['general'],
    assistance:assistance.includes(s.assistance) ? s.assistance : 'both',
    progressive:s.progressive === true,
    streaks:s.streaks === true,
    mode:modes.includes(s.mode) ? s.mode : 'classic',
    chaosChance:Number.isInteger(s.chaosChance) && s.chaosChance >= 0 && s.chaosChance <= 100 ? s.chaosChance : 20,
  };
}
function pool(r) {
  return [...builtInWords, ...r.customPacks.flatMap(pack => pack.entries)]
    .filter(entry => r.settings.packs.includes(entry.pack));
}

function choicePool(r, excluded = []) {
  const blocked = new Set(excluded.map(entry => norm(entry.word)));
  const relevant = pool(r).filter(entry => !blocked.has(norm(entry.word)) &&
    (r.settings.difficulty === 'mixed' || entry.difficulty === r.settings.difficulty));
  return [...new Map(relevant.map(entry => [norm(entry.word), entry])).values()];
}

function selectChoices(r, candidates) {
  candidates = shuffle(candidates);
  if (r.settings.difficulty !== 'mixed') return candidates.slice(0,3);
  const chosen = [];
  for (const difficulty of ['medium', 'medium', crypto.randomInt(100) < 65 ? 'easy' : 'hard']) {
    const word = candidates.find(entry => entry.difficulty === difficulty && !chosen.includes(entry));
    if (word) chosen.push(word);
  }
  return chosen.concat(candidates.filter(entry => !chosen.includes(entry))).slice(0,3);
}
function start(r){if(active(r).length<2 || !playable(pool(r), r.settings.difficulty, 3))return false;for(let p of players(r))if(!p.online)r.players.delete(p.id);r.round=1;r.order=active(r).map(p=>p.id);r.cursor=-1;r.used=new Set();r.awards=null;players(r).forEach(p=>{p.score=0;p.streak=0;p.drawPoints=0;p.best=null;p.correct=0;p.guesses=0;p.clutch=0;p.drawSolved=0;p.drawPossible=0});next(r);return true}
function next(r) {
  if (active(r).length < 2) return finish(r);
  do {
    r.cursor++;
    if (r.cursor >= r.order.length) {
      r.round++;
      if (r.round > r.settings.rounds) return finish(r);
      r.cursor = 0;
    }
  } while (!r.players.get(r.order[r.cursor])?.online);
  r.artist = r.order[r.cursor];
  r.phase = 'choose';
  r.turn++;
  r.word = null;
  r.strokes = [];
  r.count = 0;
  r.artistEarned = 0;
  r.replaced = false;
  r.oneStroke = null;
  r.strokeClosed = false;
  r.revealStage = 0;
  const chaos = r.settings.mode === 'chaos' ||
    (r.settings.mode === 'mixed' && crypto.randomInt(100) < r.settings.chaosChance);
  r.modifier = chaos ? modifiers[modifierIds[crypto.randomInt(modifierIds.length)]] : null;
  r.drawDuration = r.modifier?.duration || r.settings.duration;
  r.eligible = new Set(active(r).filter(p => p.id !== r.artist).map(p => p.id));
  players(r).forEach(p => {
    p.guessed = false; p.rank = null; p.elapsed = null; p.earned = 0; p.hinted = false;
    p.closeNotices = 0;
  });
  const all = choicePool(r);
  let available = all.filter(entry => !r.used.has(norm(entry.word)));
  if (available.length < 3) {
    r.used.clear();
    available = all;
  }
  r.choices = selectChoices(r, available);
  io.to(r.code).emit('reset');
  schedule(r,10000, room => choose(room,0));
  emit(r);
  players(r).forEach(p => privateState(r,p));
}
function choose(r,i) {
  if (r.phase !== 'choose' || !r.choices[i]) return;
  r.word = r.choices[i];
  r.used.add(norm(r.word.word));
  r.phase = 'draw';
  r.started = Date.now();
  r.wordParts = wordParts(r.word.word);
  r.revealOrder = shuffle(r.wordParts.flatMap((part, index) => /[\p{L}\p{N}]/u.test(part) ? [index] : []));
  const duration = r.drawDuration * 1000;
  schedule(r, duration, endTurn);
  if (r.settings.progressive && r.settings.assistance !== 'off' && r.revealOrder.length > 1) {
    const reveal = stage => {
      if (r.phase !== 'draw') return;
      r.revealStage = stage;
      emit(r);
      if (stage === 1 && r.revealOrder.length > 2) {
        r.revealTimer = setTimeout(() => reveal(2), Math.max(0, r.started + duration * .75 - Date.now()));
      }
    };
    r.revealTimer = setTimeout(() => reveal(1), duration * .5);
  }
  emit(r);
  players(r).forEach(p => privateState(r,p));
}
function endTurn(r){if(r.phase!=='draw')return;clearTimeout(r.revealTimer);r.phase='results';
for (const id of r.eligible) {
  const player = r.players.get(id);
  if (player && !player.guessed) player.streak = 0;
}
let a=artist(r);if(a){a.drawSolved+=r.count;a.drawPossible+=r.eligible.size}schedule(r,5000,next);emit(r);players(r).forEach(p=>privateState(r,p));message(r,'system','The word was '+r.word.word)}
function finish(r){clearTimeout(r.timer);clearTimeout(r.revealTimer);r.phase='finished';r.deadline=0;let ps=players(r), fastest=ps.filter(p=>p.best!==null).sort((a,b)=>a.best-b.best)[0], bestArtist=[...ps].filter(p=>p.drawPossible).sort((a,b)=>b.drawSolved/b.drawPossible-a.drawSolved/a.drawPossible)[0];r.awards={fastest:fastest?`${fastest.name} · ${(fastest.best/1000).toFixed(1)}s`:null,artist:bestArtist?`${bestArtist.name} · ${Math.round(100*bestArtist.drawSolved/bestArtist.drawPossible)}% solved`:null,clutch:[...ps].sort((a,b)=>b.clutch-a.clutch)[0]?.clutch?[...ps].sort((a,b)=>b.clutch-a.clutch)[0].name:null};emit(r)}
function checkEnd(r){if(r.phase==='draw'&&[...r.eligible].every(id=>{let p=r.players.get(id);return !p?.online||p.guessed}))endTurn(r)}
function detach(socket){let r=rooms.get(socket.data.room),p=r?.players.get(socket.data.pid);if(!r||!p||p.socket!==socket.id)return;p.online=false;p.socket=null;if(r.host===p.id)r.host=active(r)[0]?.id||p.id;if(r.artist===p.id&&r.phase==='choose'){r.phase='results';schedule(r,1500,next)}else if(r.artist===p.id&&r.phase==='draw')endTurn(r);else checkEnd(r);emit(r);if(!active(r).length){clearTimeout(r.cleanup);r.cleanup=setTimeout(()=>{if(!active(r).length){clearTimeout(r.timer);rooms.delete(r.code)}},120000)}}
io.on('connection',s=>{let lastGuess=0, drawWindow=0,drawCount=0;const ctx=()=>{let r=rooms.get(s.data.room),p=r?.players.get(s.data.pid);return p?.socket===s.id?[r,p]:[]};
function join(r,p,cb){clearTimeout(r.cleanup);let previous=p.socket;p.online=true;p.socket=s.id;if(previous&&previous!==s.id)io.sockets.sockets.get(previous)?.disconnect(true);s.data.room=r.code;s.data.pid=p.id;s.join(r.code);if(!r.players.get(r.host)?.online)r.host=p.id;cb({ok:true,code:r.code,id:p.id,token:p.token});s.emit('board',r.strokes);emit(r);privateState(r,p)}
const newPlayer=d=>({id:crypto.randomUUID(),token:crypto.randomBytes(24).toString('hex'),name:clean(d.name,20)||'Guest',avatar:Math.max(0,Math.min(11,Math.floor(Number(d.avatar)||0))),score:0,drawPoints:0,online:false,guessed:false,best:null,correct:0,guesses:0,clutch:0,drawSolved:0,drawPossible:0});
s.on('create',(d,cb)=>{if(typeof cb!=='function'||!d||s.data.room)return;if(rooms.size>=500)return cb({error:'Server is busy. Try again later.'});let code;do{code=Array.from({length:6},()=>alphabet[crypto.randomInt(alphabet.length)]).join('')}while(rooms.has(code));let p=newPlayer(d),r={code,host:p.id,players:new Map([[p.id,p]]),settings:settings(),phase:'lobby',round:0,deadline:0,strokes:[],turn:0,customPacks:[]};rooms.set(code,r);join(r,p,cb)});
s.on('join',(d,cb)=>{if(typeof cb!=='function'||!d||s.data.room)return;let r=rooms.get(clean(d.code,6).toUpperCase());if(!r)return cb({error:'Room not found'});let p=players(r).find(p=>p.token===d.token&&d.token);if(!p){if(!['lobby','finished'].includes(r.phase))return cb({error:'Match in progress. Join after it ends.'});if(r.players.size>=12){for(let q of players(r))if(!q.online)r.players.delete(q.id)}if(r.players.size>=12)return cb({error:'Room is full'});p=newPlayer(d);r.players.set(p.id,p)}join(r,p,cb)});
s.on('settings', d => {
  const [r,p] = ctx();
  if (r && p.id === r.host && ['lobby','finished'].includes(r.phase)) {
    r.settings = settings(d,r.customPacks);
    emit(r);
  }
});
s.on('customPacks', (raw, cb) => {
  if (typeof cb !== 'function') return;
  const [r,p] = ctx();
  if (!r || p.id !== r.host || !['lobby','finished'].includes(r.phase)) {
    return cb({error:'Only the host can edit room packs between matches.'});
  }
  try {
    if (!raw || typeof raw !== 'object' || Boolean(raw.upsert) === Boolean(raw.remove)) {
      throw new Error('Specify one pack to save or delete.');
    }
    const changed = raw.upsert?.id || raw.remove;
    const candidate = r.customPacks.filter(pack => pack.id !== changed);
    if (raw.upsert) candidate.push(raw.upsert);
    if (candidate.length > 5 || JSON.stringify(candidate).length > 65000) {
      throw new Error('Use up to five packs and 65,000 characters of pack data.');
    }
    const occupied = new Set(builtInKeys);
    const ids = new Set();
    const names = new Set(Object.values(packs).map(name => name.toLowerCase()));
    const updates = candidate.map(data => {
      const pack = validatePack(data, occupied);
      const name = pack.name.toLowerCase();
      if (ids.has(pack.id) || names.has(name)) throw new Error('Pack names and IDs must be unique.');
      ids.add(pack.id);
      names.add(name);
      pack.entries.forEach(entry => [entry.word,...entry.aliases].forEach(value => occupied.add(norm(value))));
      return pack;
    });
    r.customPacks = updates;
    r.settings = settings(r.settings, updates);
    emit(r);
    cb({ok:true});
  } catch (error) {
    cb({error:error.message});
  }
});
s.on('start', () => {
  const [r,p] = ctx();
  if (r && p.id === r.host && ['lobby','finished'].includes(r.phase) && !start(r)) {
    s.emit('notice', 'Starting requires two players and three unique words for the chosen difficulty.');
  }
});
s.on('choose', value => {
  const [r,p] = ctx();
  if (!r || p.id !== r.artist || r.phase !== 'choose' || Date.now() >= r.deadline) return;
  if (Number.isInteger(value) && !r.replaced) return choose(r,value);
  if (value?.turn === r.turn && value.revision === Number(r.replaced) && Number.isInteger(value.index)) {
    choose(r,value.index);
  }
});
s.on('replaceChoices', turn => {
  const [r,p] = ctx();
  if (!r || p.id !== r.artist || r.phase !== 'choose' || turn !== r.turn ||
      r.replaced || Date.now() >= r.deadline) return;
  const all = choicePool(r, r.choices);
  if (all.length < 3) return;
  const unused = all.filter(entry => !r.used.has(norm(entry.word)));
  r.choices = selectChoices(r, unused.length >= 3 ? unused : all);
  r.replaced = true;
  privateState(r,p);
});
s.on('hint',()=>{let[r,p]=ctx();if(r?.phase==='draw'&&r.eligible.has(p.id)&&!p.guessed&&!p.hinted&&r.deadline-Date.now()<=15000&&r.deadline>Date.now()){p.hinted=true;privateState(r,p)}});
s.on('guess',v=>{let[r,p]=ctx();if(!r||typeof v!=='string'||Date.now()-lastGuess<350)return;lastGuess=Date.now();let text=clean(v,120);if(!text)return;if(r.phase==='draw'){if(Date.now()>=r.deadline||!r.eligible.has(p.id)||p.guessed)return;p.guesses++;let n=norm(text), correct=!!n&&[r.word.word,...(r.word.aliases||[])].some(w=>norm(w)===n);if(correct){let elapsed=Math.max(0,Date.now()-r.started), rank=++r.count, raw=Math.round(100+700*Math.max(0,r.deadline-Date.now())/(r.drawDuration*1000))+([200,120,60][rank-1]||0), hintMultiplier=p.hinted?.65:1;
if (r.settings.streaks) p.streak++;
const bonus = r.settings.streaks ? Math.min(25,(p.streak-1)*5) : 0;
const earned = Math.round(raw * (1+bonus/100) * hintMultiplier);
p.guessed=true;p.rank=rank;p.elapsed=elapsed;p.earned=earned;p.score+=earned;p.correct++;p.best=p.best===null?elapsed:Math.min(p.best,elapsed);if(r.deadline-Date.now()<=15000)p.clutch++;let a=artist(r), gain=Math.max(0,Math.min(1000-r.artistEarned,Math.round(raw*.35*Math.min(1,3/r.eligible.size))));a.score+=gain;a.drawPoints+=gain;a.earned+=gain;r.artistEarned+=gain;message(r,'success',`${p.name} guessed! #${rank} · ${(elapsed/1000).toFixed(1)}s`);emit(r);checkEnd(r)}else if([r.word.word,...r.word.aliases].some(w=>norm(w).length>=3&&n.includes(norm(w))))s.emit('chat',{type:'system',text:'Your guess contains the answer. Try the answer by itself.'});
else if ([r.word.word,...r.word.aliases].some(word => isClose(n,norm(word)))) {
  if (p.closeNotices++ < 3) s.emit('chat',{type:'system',text:'Close guess! Check your spelling.'});
} else message(r,'guess',text,p.name)}else if(['lobby','finished','results'].includes(r.phase)&&!(r.phase==='results'&&p.guessed))message(r,'guess',text,p.name)});
s.on('stroke', d => {
  const [r,p] = ctx();
  if (!r || r.phase !== 'draw' || r.artist !== p.id || Date.now() >= r.deadline || !d || (d.turn !== undefined && d.turn !== r.turn)) return;
  const now = Date.now();
  if (now - drawWindow > 1000) { drawWindow = now; drawCount = 0; }
  if (++drawCount > 180 || r.strokes.length >= 6000) return;
  const point = pt => Array.isArray(pt) && pt.length === 2 && pt.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
  if (!['pen','fill'].includes(d.tool) || !point(d.a) || !point(d.b) ||
      typeof d.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(d.color) ||
      !Number.isFinite(d.size) || d.size < 1 || d.size > 60 || typeof d.group !== 'string') return;
  const modifier = r.modifier;
  const group = clean(d.group,40);
  if (!group) return;
  const color = d.color.toLowerCase();
  const channels = color.slice(1).match(/../g).map(channel => parseInt(channel,16));
  if (modifier?.noCorrections && (d.eraser || channels.every(channel => channel > 235))) return;
  if (modifier?.palette && !modifier.palette.includes(color) && !(d.eraser === true && color === '#ffffff' && d.tool === 'pen')) return;
  if (modifier?.oneStroke) {
    if (d.tool !== 'pen' || r.strokeClosed) return;
    if (!r.oneStroke && (d.a[0] !== d.b[0] || d.a[1] !== d.b[1])) return;
    if (r.oneStroke && (r.oneStroke.group !== group ||
        d.a.some((value,index) => value !== r.oneStroke.last[index]))) return;
    if (!r.oneStroke) r.oneStroke = {group, color, size:d.size, last:d.b};
    if (r.oneStroke.color !== color || r.oneStroke.size !== d.size) return;
    r.oneStroke.last = d.b;
  }
  const item = {tool:d.tool,a:d.a,b:d.b,color,size:modifier?.size || d.size,group};
  if (modifier?.mirror) item.mirror = true;
  r.strokes.push(item);
  io.to(r.code).emit('stroke',item);
});
s.on('strokeEnd', data => {
  const [r,p] = ctx();
  if (r?.phase === 'draw' && r.artist === p.id && r.modifier?.oneStroke &&
      r.turn === data?.turn && r.oneStroke?.group && r.oneStroke.group === data.group && !r.strokeClosed) {
    r.strokeClosed = true;
    emit(r);
  }
});
s.on('undo',turn=>{let[r,p]=ctx();if(r?.phase==='draw'&&r.artist===p.id&&(turn===undefined||turn===r.turn)&&!r.modifier?.noCorrections&&r.strokes.length){let g=r.strokes.at(-1).group;while(r.strokes.at(-1)?.group===g)r.strokes.pop();io.to(r.code).emit('board',r.strokes)}});
s.on('clear',turn=>{let[r,p]=ctx();if(r?.phase==='draw'&&r.artist===p.id&&(turn===undefined||turn===r.turn)&&!r.modifier?.noCorrections){r.strokes=[];io.to(r.code).emit('board',[])}});
s.on('reaction', emoji => {
  if (!['👏','😂','🔥','🎉'].includes(emoji)) return;
  const [r,p] = ctx();
  if (!r || r.phase === 'lobby') return;
  const now = Date.now();
  if (now < (p.nextReaction || 0) || now < (r.nextReaction || 0)) return;
  p.nextReaction = now+750;
  r.nextReaction = now+125;
  io.to(r.code).volatile.emit('reaction',emoji);
});
s.on('disconnect',()=>detach(s));});
if(require.main===module)server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('DoodleClash running'));module.exports={server,io,rooms};
