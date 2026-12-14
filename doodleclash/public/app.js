'use strict';
const $=id=>document.getElementById(id), socket=io(), faces=['😎','👾','🐱','🦊','🐸','🐼','🤖','👻','🦄','🐙','🦖','🐵'];let avatar=0,session=null,S=null,P={},offset=0,tool='pen',color='#171717',drawing=false,last=null,group='',lastSent=0;
const canvas=$('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true}),W=canvas.width,H=canvas.height;
const el=(tag,text,cls)=>{let e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};const visible=(id,yes)=>$(id).hidden=!yes;
function reset(){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);drawing=false}reset();
function rgb(hex){return [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16),255]}
function flood(x,y,hex){x=Math.min(W-1,Math.max(0,Math.floor(x)));y=Math.min(H-1,Math.max(0,Math.floor(y)));const img=ctx.getImageData(0,0,W,H),d=img.data,idx=(y*W+x)*4,old=Array.from(d.slice(idx,idx+4)),next=rgb(hex);if(old.every((v,i)=>v===next[i]))return;const stack=[y*W+x],visited=new Uint8Array(W*H);const mark=p=>{if(visited[p])return false;visited[p]=1;let i=p*4;if(!old.every((v,j)=>Math.abs(d[i+j]-v)<=8))return false;d.set(next,i);return true};if(!mark(stack[0]))return;while(stack.length){let p=stack.pop(),px=p%W;for(let q of [px>0?p-1:-1,px<W-1?p+1:-1,p>=W?p-W:-1,p<W*(H-1)?p+W:-1])if(q>=0&&mark(q))stack.push(q)}ctx.putImageData(img,0,0)}
function paint(s) {
  paintMark(s);
  if (s.mirror) {
    paintMark({...s,a:[1-s.a[0],s.a[1]],b:[1-s.b[0],s.b[1]]});
  }
}
function paintMark(s){if(s.tool==='fill'){flood(s.a[0]*W,s.a[1]*H,s.color);return}ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineWidth=s.size;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(s.a[0]*W,s.a[1]*H);ctx.lineTo(s.b[0]*W,s.b[1]*H);ctx.stroke();if(s.a[0]===s.b[0]&&s.a[1]===s.b[1]){ctx.beginPath();ctx.arc(s.a[0]*W,s.a[1]*H,s.size/2,0,Math.PI*2);ctx.fill()}}
socket.on('stroke',paint);socket.on('board',strokes=>{reset();strokes.forEach(paint)});socket.on('reset',()=>{reset();P={};$('messages').replaceChildren()});
function setAvatar(i){avatar=i;[...$('avatars').children].forEach((b,j)=>b.classList.toggle('selected',i===j))}faces.forEach((f,i)=>{let b=el('button',f);b.setAttribute('aria-label','Avatar '+(i+1));b.onclick=()=>setAvatar(i);$('avatars').append(b)});setAvatar(0);
try{$('name').value=localStorage.getItem('dc-name')||'';session=JSON.parse(sessionStorage.getItem('dc-session')||'null')}catch{}const inviteCode=new URLSearchParams(location.search).get('room');if(inviteCode)$('code').value=inviteCode.toUpperCase();if(session&&inviteCode&&session.code!==inviteCode.toUpperCase())session=null;
function enter(type,data){$('error').textContent='';socket.emit(type,data,res=>{if(res.error){$('error').textContent=res.error;session=null;sessionStorage.removeItem('dc-session');visible('room',false);visible('home',true);return}session=res;sessionStorage.setItem('dc-session',JSON.stringify(res));visible('home',false);visible('room',true);history.replaceState(null,'','?room='+res.code)})}
function joinData(){let name=$('name').value.trim()||'Guest';localStorage.setItem('dc-name',name);return{name,avatar}}
$('create').onclick=()=>enter('create',joinData());$('join').onclick=()=>{let code=$('code').value.trim().toUpperCase();if(!/^[A-Z]{6}$/.test(code)){$('error').textContent='Enter a six-letter room code.';return}enter('join',{...joinData(),code})};$('code').onkeydown=e=>{if(e.key==='Enter')$('join').click()};
socket.on('connect',()=>{$('status').textContent='● Online';$('status').style.color='#5ee5a1';if(session)enter('join',{code:session.code,token:session.token})});socket.on('disconnect',()=>{$('status').textContent='Reconnecting…';$('status').style.color='#f7cd77'});
$('leave').onclick=()=>{if(confirm('Leave this room?')){sessionStorage.removeItem('dc-session');location.href='/'}};$('invite').onclick=async()=>{let url=location.origin+'/?room='+S.code;try{await navigator.clipboard.writeText(url);$('invite').textContent='Copied!';setTimeout(()=>$('invite').textContent='Copy invite link',1400)}catch{prompt('Copy your invite link:',url)}};
const settingIds = ['duration','rounds','difficulty','assistance','mode','chaosChance'];
for (let chance = 0; chance <= 100; chance += 1) {
  const option = el('option',chance + '%');
  option.value = chance;
  $('chaosChance').append(option);
}
function settings() {
  $('lobbyNotice').textContent = '';
  socket.emit('settings',{
    duration:+$('duration').value, rounds:+$('rounds').value, difficulty:$('difficulty').value,
    assistance:$('assistance').value, mode:$('mode').value, chaosChance:+$('chaosChance').value,
    progressive:$('progressive').checked, streaks:$('streaks').checked,
    packs:[...$('packs').querySelectorAll('input:checked')].map(input => input.value),
  });
}
for (const id of [...settingIds,'progressive','streaks','packs']) $(id).onchange = settings;
$('start').onclick = () => socket.emit('start');
function renderSettings(host) {
  for (const id of settingIds) {
    $(id).value = S.settings[id];
    $(id).disabled = !host;
  }
  $('streaks').checked = S.settings.streaks;
  $('streaks').disabled = !host;
  $('progressive').checked = S.settings.progressive;
  $('progressive').disabled = !host || S.settings.assistance === 'off';
  visible('chanceSetting', S.settings.mode === 'mixed');
  const container = $('packs');
  const signature = JSON.stringify(S.packOptions);
  if (container.dataset.options !== signature) {
    container.replaceChildren();
    for (const [id,name] of S.packOptions) {
      const label = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      label.append(input, ' ' + name);
      container.append(label);
    }
    container.dataset.options = signature;
  }
  for (const input of container.querySelectorAll('input')) {
    input.checked = S.settings.packs.includes(input.value);
    input.disabled = !host;
  }
}
function wordDisplay() {
  if (S.phase !== 'draw') return S.phase === 'results' ? S.answer || '—' : '—';
  if (isArtist()) return P.turn === S.turn ? P.word || '…' : '…';
  const reveals = S.reveals?.map(item => item.position + ': ' + item.letter).join(', ');
  return [S.mask, S.letterCount === undefined ? null : S.letterCount + ' letters', reveals, S.pack]
    .filter(Boolean).join(' · ');
}
const me=()=>S?.players.find(p=>p.id===session?.id);const isArtist=()=>S?.artist===session?.id;const canDraw=()=>S?.phase==='draw'&&isArtist()&&socket.connected;
function playerList(id,ps,lobby=false){let out=$(id);out.replaceChildren();ps.forEach((p,i)=>{let row=el('div',undefined,'player'+(p.guessed?' solved':'')+(S.artist===p.id&&S.phase==='draw'?' drawingNow':'')+(!p.online?' offline':''));row.append(el('span',faces[p.avatar]||faces[0],'avatar'));let info=el('div',undefined,'identity');info.append(el('b',(i===0&&!lobby&&p.score>0?'👑 ':'')+p.name+(p.id===session?.id?' (you)':'')));let status=!p.online?'Disconnected':lobby?(p.id===S.host?'Host':'Ready'):p.guessed?`#${p.rank} · ${(p.elapsed/1000).toFixed(1)}s`:p.id===S.artist?'Drawing':`#${i+1}`;info.append(el('small',status));if(!lobby&&S.settings.streaks)info.append(el('small',(p.streak?'🔥 ':'')+'Streak: '+p.streak,'streak'));row.append(info);if(!lobby)row.append(el('span',p.score,'score'));out.append(row)})}
function overlay(){let o=$('overlayContent');o.replaceChildren();visible('overlay',S.phase!=='draw');if(S.phase==='choose'){o.append(el('h2',isArtist()?'Choose your word':`${S.players.find(p=>p.id===S.artist)?.name||'Artist'} is choosing…`));if(isArtist()&&P.turn===S.turn&&P.choices){
  const {turn,choiceRevision:revision,choices,replaceChoices}=P;
  const list=el('div',undefined,'choices');
  choices.forEach(w=>{
    const button=el('button',w.word);
    button.append(el('small',w.difficulty+' · '+(w.category || w.pack)));
    button.onclick=()=>socket.emit('choose',{turn,revision,index:w.index});
    list.append(button);
  });
  o.append(list);
  if(replaceChoices){
    const button=el('button','Replace choices','replace-choices');
    button.onclick=()=>{button.disabled=true;socket.emit('replaceChoices',turn)};
    o.append(button);
  }
}else o.append(el('p',isArtist()?'Loading choices…':'Get ready to guess.','muted'))}else if(S.phase==='results'){o.append(el('div','THE WORD WAS','eyebrow'),el('h2',S.answer||'Turn skipped'));let list=el('div',undefined,'resultsList');[...S.players].sort((a,b)=>(a.rank||99)-(b.rank||99)).forEach(p=>{let row=el('div',undefined,'resultRow');row.append(el('span',p.name+(p.rank?` · #${p.rank} (${(p.elapsed/1000).toFixed(1)}s)`:'')+(p.id===S.artist?' · Artist':'')),el('b','+'+(p.earned||0)));list.append(row)});o.append(list)}else if(S.phase==='finished'){let ps=[...S.players].sort((a,b)=>b.score-a.score);o.append(el('div','MATCH COMPLETE','eyebrow'),el('h2','🏆 '+(ps[0]?.name||'Nobody')+' wins!','winner'));let list=el('div',undefined,'resultsList');ps.forEach((p,i)=>{let row=el('div',undefined,'resultRow');row.append(el('span',`${i+1}. ${p.name}`),el('b',p.score+' pts'));list.append(row)});o.append(list);for(let [key,label] of [['fastest','⚡ Fastest guess'],['artist','🎨 Master artist'],['clutch','💡 Clutch king']])if(S.awards?.[key])o.append(el('div',label+': '+S.awards[key],'award'));if(S.host===session?.id){let b=el('button','Play again');b.onclick=()=>socket.emit('start');o.append(b)}else o.append(el('small','Waiting for host to restart.'))}}
function render(){if(!S||!session)return;let lobby=S.phase==='lobby',host=S.host===session.id;visible('home',false);visible('room',true);visible('lobby',lobby);visible('game',!lobby);visible('managePacks',host&&(lobby||S.phase==='finished'));if($('managePacks').hidden&&$('packDialog').open)$('packDialog').close();$('roomCode').textContent=S.code;$('count').textContent=S.players.filter(p=>p.online).length+'/12';if(lobby){playerList('lobbyPlayers',S.players,true);$('hostNotice').textContent=host?'You are the host. Configure the match.':'Waiting for the host to start.';renderSettings(host);$('start').disabled=!host||S.players.filter(p=>p.online).length<2;return}playerList('players',[...S.players].sort((a,b)=>b.score-a.score));$('round').textContent=`ROUND ${Math.min(S.round,S.settings.rounds)} / ${S.settings.rounds}`;$('phase').textContent=S.phase==='draw'?(isArtist()?'You are drawing':`${S.players.find(p=>p.id===S.artist)?.name||'Artist'} is drawing`):S.phase==='choose'?'Word selection':S.phase==='finished'?'Final results':'Turn results';$('word').textContent=wordDisplay();renderModifier();let blocked=S.phase==='choose'||(S.phase==='draw'&&(isArtist()||me()?.guessed))||(S.phase==='results'&&me()?.guessed);$('guess').disabled=blocked;$('guessForm').querySelector('button').disabled=blocked;$('chatNotice').textContent=me()?.guessed&&['draw','results'].includes(S.phase)?'Correct! Chat is read-only until next turn.':isArtist()&&S.phase==='draw'?'Draw without using letters or numbers.':'';overlay();tick()}
socket.on('notice', message => {
  $('lobbyNotice').textContent = message;
  if (S?.phase !== 'lobby') $('chatNotice').textContent = message;
});
socket.on('state',v=>{S=v;offset=v.serverNow-Date.now();render()});socket.on('private',v=>{P=v;render()});socket.on('chat',m=>{let item=el('div',m.name?m.name+': '+m.text:m.text,'msg '+m.type);$('messages').append(item);while($('messages').children.length>150)$('messages').firstChild.remove();$('messages').scrollTop=$('messages').scrollHeight});
$('guessForm').onsubmit=e=>{e.preventDefault();let v=$('guess').value.trim();if(v&&!$('guess').disabled){socket.emit('guess',v);$('guess').value=''}};$('hint').onclick=()=>socket.emit('hint');function tick(){if(!S||S.phase==='lobby')return;let left=Math.max(0,Math.ceil((S.deadline-Date.now()-offset)/1000));$('timer').textContent=S.phase==='finished'?'✓':left;$('timer').classList.toggle('urgent',S.phase==='draw'&&left<=15);$('progress').style.width=(S.phase==='draw'?100*left/S.drawDuration:S.phase==='choose'?10*left:S.phase==='results'?20*left:0)+'%';let eligible=S.phase==='draw'&&!isArtist()&&!me()?.guessed;$('hint').disabled=!eligible||left>15||left<=0||P.hinted;$('hintText').textContent=P.hint&&S.phase==='draw'?P.hint:!eligible?'Available to active guessers only.':left>15?`Unlocks in ${left-15}s`:'Private clue · costs 35% of your guess points.'}setInterval(tick,200);
const allColors = ['#171717','#ffffff','#ef4444','#f97316','#facc15','#22c55e','#14b8a6','#3b82f6','#8b5cf6','#ec4899','#92400e','#9ca3af'];
const toolButtons = [...document.querySelectorAll('[data-tool]')];
let pointerId = null;
let strokeStyle;

function selectTool(nextTool) {
  const button = toolButtons.find(item => item.dataset.tool === nextTool);
  if (button.disabled) return;
  tool = nextTool;
  toolButtons.forEach(item => item.classList.toggle('selected', item === button));
}

function renderModifier() {
  const active = ['choose','draw'].includes(S.phase);
  const modifier = active ? S.modifier : null;
  visible('modifier', !!modifier);
  $('modifier').textContent = modifier ? modifier.name + ' · ' + modifier.instruction : '';
  visible('tools', canDraw());
  const locked = !!S.strokeUsed;
  const colors = modifier?.palette || allColors.filter(value => !modifier?.noCorrections || value !== '#ffffff');
  const signature = JSON.stringify(colors);
  if ($('colors').dataset.palette !== signature) {
    $('colors').replaceChildren();
    for (const value of colors) {
      const button = el('button');
      button.style.background = value;
      button.setAttribute('aria-label','Color ' + value);
      button.onclick = () => { color = value; $('customColor').value = value; selectTool('pen'); };
      $('colors').append(button);
    }
    $('colors').dataset.palette = signature;
  }
  for (const button of $('colors').children) button.disabled = locked;
  if (modifier?.palette && !colors.includes(color)) color = colors[0];
  if (modifier?.noCorrections && color.slice(1).match(/../g).every(channel => parseInt(channel,16) > 235)) {
    color = colors[0];
  }
  $('customColor').value = color;
  $('customColor').disabled = locked || !!modifier?.palette;
  $('size').disabled = locked || !!modifier?.size;
  $('undo').disabled = $('clear').disabled = !!modifier?.noCorrections;
  for (const button of toolButtons) {
    button.disabled = (modifier?.noCorrections && button.dataset.tool === 'eraser') ||
      (modifier?.oneStroke && button.dataset.tool === 'fill');
  }
  if (toolButtons.find(button => button.dataset.tool === tool).disabled) selectTool('pen');
}

toolButtons.forEach(button => button.onclick = () => selectTool(button.dataset.tool));
$('customColor').oninput = event => {
  const value = event.target.value;
  if (S?.modifier?.noCorrections && value.slice(1).match(/../g).every(channel => parseInt(channel,16) > 235)) {
    event.target.value = color;
    return;
  }
  color = value;
  selectTool('pen');
};
const point = event => {
  const rect = canvas.getBoundingClientRect();
  return [Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))];
};
function send(a,b) {
  socket.emit('stroke',{a,b,...strokeStyle,group,turn:S.turn});
}
canvas.onpointerdown = event => {
  if (!canDraw() || S.strokeUsed || pointerId !== null || event.button !== 0) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  pointerId = event.pointerId;
  last = point(event);
  group = Date.now() + '-' + Math.random().toString(36).slice(2);
  strokeStyle = {color:tool==='eraser'?'#ffffff':color,size:+$('size').value,
    eraser:tool==='eraser',tool:tool==='fill'?'fill':'pen'};
  send(last,last);
  drawing = tool !== 'fill';
  lastSent = performance.now();
};
canvas.onpointermove = event => {
  if (!drawing || !canDraw() || event.pointerId !== pointerId || performance.now()-lastSent<12) return;
  const next = point(event);
  send(last,next);
  last = next;
  lastSent = performance.now();
};
function endPointer(event) {
  if (event.pointerId !== pointerId) return;
  if (drawing && canDraw()) {
    if (event.type === 'pointerup') send(last,point(event));
    if (S.modifier?.oneStroke) {
      S.strokeUsed = true;
      socket.emit('strokeEnd',{turn:S.turn,group});
      renderModifier();
    }
  }
  pointerId = null;
  drawing = false;
}
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = endPointer;
$('undo').onclick = () => { if (canDraw() && !$('undo').disabled) socket.emit('undo',S.turn); };
$('clear').onclick = () => { if (canDraw() && !$('clear').disabled) socket.emit('clear',S.turn); };
document.addEventListener('keydown', event => {
  if (!canDraw() || ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName) || $('packDialog').open) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === 'z') { event.preventDefault(); $('undo').click(); }
  else if (key === 'b') selectTool('pen');
  else if (key === 'e') selectTool('eraser');
  else if (key === 'f') selectTool('fill');
});

for (const [emoji,label] of [['👏','Applaud'],['😂','Laugh'],['🔥','Fire'],['🎉','Celebrate']]) {
  const button = el('button',emoji);
  button.type = 'button';
  button.setAttribute('aria-label',label);
  button.onclick = () => socket.volatile.emit('reaction',emoji);
  $('reactions').append(button);
}
socket.on('reaction', emoji => {
  if (!S || S.phase === 'lobby') return;
  const popup = $('reactionPop');
  const item = el('span',emoji);
  popup.replaceChildren(item);
  setTimeout(() => item.remove(),650);
});
