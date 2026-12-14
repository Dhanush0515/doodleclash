'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');
const { io: connect } = require('socket.io-client');
const { server, io, rooms } = require('./server');
const { norm, isClose, wordParts, wordAssistance, modifiers, validatePack } = require('./party');
const legacy = require('./words.json');
const added = require('./party-words.json');

test('Unicode, punctuation, assistance modes, and capped reveals', () => {
  assert.equal(norm(' Café—जहाज़! '), norm('CAFE जहाज़'));
  assert.notEqual(norm('जहाज़'), norm('जहाज'));
  assert.equal(norm('ಸಿಹಿ ದೋಸೆ'), norm('ಸಿಹಿ-ದೋಸೆ'));
  assert.equal(isClose(norm('cfaé'), norm('café')), true);
  assert.equal(isClose('bus', 'bug'), false);
  assert.equal(isClose('oversied', 'oversized'), true);
  const parts = wordParts('A—é 7');
  assert.deepEqual(wordAssistance(parts,'both',[],0),{letterCount:3,mask:'_—_ _'});
  assert.deepEqual(wordAssistance(parts,'off',[0,2,4],2),{});
  assert.deepEqual(wordAssistance(parts,'blanks',[0,2,4],2),{mask:'A—é _'});
  assert.deepEqual(wordAssistance(parts,'count',[0,2,4],1),{
    letterCount:3,reveals:[{position:1,letter:'A'}],
  });
  assert.deepEqual(wordAssistance(wordParts('é'),'both',[0],2),{letterCount:1,mask:'_'});
});

function samplePack() {
  return {
    id:'custom-checkpoint',
    name:'Checkpoint picks',
    entries:['Café—जहाज़', 'Pogo elevator', 'Teacup sledge', 'Violin helmet', 'Sandal blimp', 'Marble kayak'].map(word => ({
      word, hint:'An unlikely combination with a recognizable shape', difficulty:'easy', category:'Mashups', aliases:[],
    })),
  };
}

test('validates new dictionary data and rejects unsafe or malformed packs', () => {
  const occupied = new Set(legacy.flatMap(entry => [entry.word,...entry.aliases].map(norm)));
  for (let i = 0; i < added.length; i += 40) {
    const batch = added.slice(i, i+40);
    validatePack({id:'custom-validation',name:'Curated prompts',entries:batch}, occupied);
    batch.forEach(entry => occupied.add(norm(entry.word)));
  }
  const pack = samplePack();
  validatePack(pack);
  assert.throws(() => validatePack({...pack,entries:pack.entries.slice(0,2)}));
  assert.throws(() => validatePack({...pack,entries:[...pack.entries,pack.entries[0]]}));
  assert.throws(() => validatePack(pack,new Set([norm(pack.entries[0].word)])));
  pack.entries[0].aliases = ['Pogo Elevator'];
  assert.throws(() => validatePack(pack));
  pack.entries[0].aliases = ['Sky ship'];
  pack.entries[0].hint = 'Go look at the SKY-SHIP.';
  assert.throws(() => validatePack(pack));
  pack.entries[0].hint = {word:'bad'};
  assert.throws(() => validatePack(pack));
});

test('room privacy, bounded replacement, modifiers and board replay over Socket.IO', {timeout:15000}, async t => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const sockets = [];
  t.after(async () => {
    for (const room of rooms.values()) {
      clearTimeout(room.timer);
      clearTimeout(room.cleanup);
      clearTimeout(room.revealTimer);
    }
    rooms.clear();
    sockets.forEach(socket => socket.disconnect());
    await io.close();
  });

  function event(socket, name, accept = () => true) {
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { socket.off(name,onEvent); reject(new Error('Missing ' + name)); },2500);
      function onEvent(value) {
        if (!accept(value)) return;
        clearTimeout(timer);
        socket.off(name,onEvent);
        resolve(value);
      }
      socket.on(name,onEvent);
    });
  }
  function request(socket, name, value) {
    return socket.timeout(2000).emitWithAck(name,value);
  }
  async function client() {
    const socket = connect(url,{forceNew:true,autoConnect:false,transports:['websocket']});
    sockets.push(socket);
    socket.on('state', value => { socket.state = value; });
    socket.on('private', value => { socket.private = value; });
    socket.on('chat', value => { (socket.chat ??= []).push(value); });
    const ready = event(socket,'connect');
    socket.connect();
    await ready;
    return socket;
  }
  async function room(host, guest) {
    const hello = await request(host,'create',{name:'Artist'});
    const joined = event(host,'state',value => value.players.length === 2);
    const guestData = await request(guest,'join',{code:hello.code,name:'Guesser'});
    assert.equal(guestData.ok,true);
    await joined;
    return {hello,guestData};
  }
  const artist = await client();
  const guesser = await client();
  const {hello} = await room(artist,guesser);
  assert.deepEqual(artist.state.settings.assistance,'both');
  assert.equal(artist.state.settings.chaosChance,20);
  assert.equal(artist.state.settings.progressive,false);
  assert.equal(artist.state.settings.streaks,false);
  const other = await client();
  const extra = await request(other,'join',{code:hello.code,name:'Other'});
  const pack = samplePack();
  assert.match((await request(guesser,'customPacks',{upsert:pack})).error,/Only the host/);
  assert.match((await request(artist,'customPacks',{upsert:{...pack,entries:[]}})).error,/3–60/);
  assert.match((await request(artist,'customPacks',{upsert:{...pack,entries:Array(60).fill({
    word:'Oversized',hint:'X'.repeat(1200),category:'Test',difficulty:'easy',
  })}})).error,/65,000/);
  assert.equal((await request(artist,'customPacks',{upsert:pack})).ok,true);
  assert.equal((await request(artist,'customPacks',{remove:pack.id})).ok,true);
  pack.entries[5].word = 'Edited marble kayak';
  assert.equal((await request(artist,'customPacks',{upsert:pack})).ok,true);
  artist.emit('settings',{packs:[pack.id],assistance:'count',duration:45,streaks:true});
  const choices = event(artist,'private',value => value.choices?.length === 3);
  const guestChoose = event(guesser,'private');
  artist.emit('start');
  const original = await choices;
  assert.equal((await guestChoose).choices,null);
  const state = rooms.get(hello.code);
  const originalDeadline = state.deadline;
  const replacementEvent = event(artist,'private',value => value.choiceRevision === 1);
  guesser.emit('replaceChoices',original.turn);
  artist.emit('replaceChoices',original.turn);
  const replacement = await replacementEvent;
  assert.equal(state.deadline,originalDeadline);
  assert.equal(replacement.replaceChoices,false);
  assert.ok(replacement.choices.every(item => !original.choices.some(old => old.word === item.word)));
  artist.emit('replaceChoices',original.turn);
  artist.emit('choose',{turn:original.turn,revision:0,index:0});
  assert.equal((await request(artist,'customPacks',{remove:pack.id})).ok,undefined);
  assert.equal(state.phase,'choose');
  const draw = event(guesser,'state',value => value.phase === 'draw');
  const privateAnswer = event(artist,'private',value => !!value.word);
  artist.emit('choose',{turn:replacement.turn,revision:1,index:0});
  const publicDraw = await draw;
  const answer = (await privateAnswer).word;
  assert.equal(publicDraw.mask,undefined);
  assert.equal(publicDraw.letterCount,wordParts(answer).filter(part => /[\p{L}\p{N}]/u.test(part)).length);
  assert.equal(publicDraw.answer,undefined);
  assert.ok(!JSON.stringify(publicDraw).includes(answer));
  const sender = state.players.get(state.artist);
  const solver = [...state.players.values()].find(player => player.name === 'Guesser');
  sender.streak = 2;
  solver.streak = 6;
  state.players.get(extra.id).streak = 3;
  const reactions = [];
  guesser.on('reaction',emoji => reactions.push(emoji));
  const reaction = event(guesser,'reaction');
  artist.emit('reaction','invalid');
  artist.emit('reaction','🔥');
  artist.emit('reaction','🎉');
  assert.equal(await reaction,'🔥');
  await request(artist,'customPacks',{remove:pack.id});
  assert.ok(state.nextReaction > 0);
  assert.deepEqual(reactions,['🔥']);
  const near = event(guesser,'chat',value => value.text.startsWith('Close guess'));
  guesser.emit('guess',wordParts(answer).slice(1).join(''));
  await near;
  assert.ok(!artist.chat?.some(message => message.text.startsWith('Close guess')));
  await new Promise(resolve => setTimeout(resolve,360));
  const results = event(guesser,'state',value => value.phase === 'results');
  state.deadline = Date.now()+9000;
  state.started = state.deadline-45000;
  const hint = event(guesser,'private',value => value.hinted);
  guesser.emit('hint');
  await hint;
  const solved = event(guesser,'state',value => value.players.some(player => player.id === solver.id && player.guessed));
  guesser.emit('guess',norm(answer));
  const scored = await solved;
  assert.equal(solver.streak,7);
  assert.equal(sender.streak,2);
  assert.ok(solver.earned >= 355 && solver.earned <= 358);
  assert.equal(scored.players.find(player => player.id === solver.id).streak,7);
  other.disconnect();
  assert.equal((await results).answer,answer);
  assert.equal(state.players.get(extra.id).streak,0);
  assert.equal((await request(artist,'customPacks',{remove:pack.id})).ok,undefined);

  const keys = Object.keys(modifiers);
  const randomInt = crypto.randomInt;
  t.mock.method(crypto,'randomInt',max => max === keys.length ? keys.indexOf('speed') : randomInt(max));
  const chaosHost = await client();
  const chaosGuest = await client();
  const {hello:chaosRoom,guestData} = await room(chaosHost,chaosGuest);
  const chaos = rooms.get(chaosRoom.code);
  const chaosChoices = event(chaosHost,'private',value => value.choices?.length === 3);
  chaosHost.emit('settings',{mode:'mixed',chaosChance:100,assistance:'off'});
  chaosHost.emit('start');
  const choice = await chaosChoices;
  const chaosDraw = event(chaosGuest,'state',value => value.phase === 'draw');
  chaosHost.emit('choose',{turn:choice.turn,revision:0,index:0});
  const speed = await chaosDraw;
  assert.equal(speed.drawDuration,30);
  assert.equal(speed.modifier.name,'Speed Demon');
  assert.equal(speed.mask,undefined);

  // Exercise the same live stroke handlers against each drawing policy.
  const mark = {a:[.1,.2],b:[.1,.2],size:7,tool:'pen',color:'#171717',group:'line',turn:chaos.turn};
  async function stroke(modifier, payload) {
    chaos.modifier = modifier;
    const sent = event(chaosGuest,'stroke');
    chaosHost.emit('stroke',payload);
    return sent;
  }
  assert.equal((await stroke(modifiers.thin,mark)).size,2);
  assert.equal((await stroke(modifiers.big,mark)).size,30);
  assert.equal((await stroke(modifiers.mirror,mark)).mirror,true);
  chaos.modifier = modifiers.limited;
  chaosHost.emit('stroke',{...mark,color:'#ffee00'});
  await request(chaosHost,'customPacks',{remove:pack.id});
  assert.equal(chaos.strokes.length,3);
  chaos.modifier = modifiers.noRegrets;
  chaosHost.emit('undo',chaos.turn);
  chaosHost.emit('clear',chaos.turn);
  chaosHost.emit('stroke',{...mark,eraser:true,color:'#fefefe'});
  await request(chaosHost,'customPacks',{remove:pack.id});
  assert.equal(chaos.strokes.length,3);

  await stroke(modifiers.oneStroke,mark);
  chaosHost.emit('stroke',{...mark,group:'forged'});
  const next = {...mark,b:[.3,.4]};
  await stroke(modifiers.oneStroke,next);
  chaosHost.emit('strokeEnd',{turn:chaos.turn,group:mark.group});
  chaosHost.emit('stroke',{...mark,a:next.b,b:[.4,.5]});
  await request(chaosHost,'customPacks',{remove:pack.id});
  assert.equal(chaos.strokes.length,5);
  assert.equal(chaos.strokeClosed,true);
  const reconnected = await client();
  const replay = event(reconnected,'board');
  assert.equal((await request(reconnected,'join',{code:chaosRoom.code,token:guestData.token})).ok,true);
  assert.deepEqual(await replay,chaos.strokes);

  const revealingHost = await client();
  const revealingGuest = await client();
  await room(revealingHost,revealingGuest);
  const revealCallbacks = [];
  const setTimer = global.setTimeout;
  t.mock.method(global,'setTimeout',(callback,ms,...args) => {
    const timer = setTimer(callback,ms,...args);
    if (ms === 15000 || (ms >= 22000 && ms <= 22500)) revealCallbacks.push(() => {
      clearTimeout(timer);
      callback();
    });
    return timer;
  });
  assert.equal((await request(revealingHost,'customPacks',{upsert:pack})).ok,true);
  revealingHost.emit('settings',{mode:'chaos',progressive:true,assistance:'blanks',packs:[pack.id]});
  const revealChoices = event(revealingHost,'private',value => value.choices?.length === 3);
  revealingHost.emit('start');
  const revealChoice = await revealChoices;
  const beforeReveals = event(revealingGuest,'state',value => value.phase === 'draw');
  revealingHost.emit('choose',{turn:revealChoice.turn,revision:0,index:0});
  const before = await beforeReveals;
  assert.equal(revealCallbacks.length,1);
  const firstReveal = event(revealingGuest,'state',value => value.mask !== before.mask);
  revealCallbacks[0]();
  const first = await firstReveal;
  assert.equal(revealCallbacks.length,2);
  const secondReveal = event(revealingGuest,'state',value => value.mask !== first.mask);
  revealCallbacks[1]();
  const second = await secondReveal;
  const countBlanks = value => value.mask.match(/_/g).length;
  assert.equal(countBlanks(first),countBlanks(before)-1);
  assert.equal(countBlanks(second),countBlanks(before)-2);
  assert.ok(countBlanks(second)>0);
  assert.equal(second.answer,undefined);
});
