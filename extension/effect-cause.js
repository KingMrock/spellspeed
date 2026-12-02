/* Spellspeed, GPL-3.0-only. Infer an unannounced cause from visible English
 * prints and neutral replay-model events. board is the position BEFORE event i.
 * Later plays can corroborate an earlier cost. No duel state or chat is retained.
 * A returned group uses indices in the caller's array, including i.
 */
(root => {
  'use strict';
  const declaration = /^(?:Declare$|Apply effect$|Activate\b)/;
  const idle = /^(?:Duel message$|Good$|Stop good$|Thinking$|Stop thinking$|Stop viewing$|View |Show |Shuffle |Permission |Add watcher$|Remove watcher$)/;
  const boundary = /^(?:Start turn|End turn|Pick first|Enter |Admit defeat|Siding|Back to RPS|Begin next duel|Reset game|Quit duel|Left duel|Attack|Direct attack|Undo|Correction)/;
  const summon = /^(?:Normal Summon|Flip Summon|SS ATK|SS DEF|Special Summon|OL ATK|OL DEF)$/;
  const none = why => ({cardId:null, name:null, n:null, part:null, confidence:'none', why, plays:[]});
  const samePeriod = (a,b) => ['game','turn','phase'].every(k => a[k] == null || b[k] == null || a[k] === b[k]);
  const profileCache = new WeakMap();
  const races = /\b(beast-warrior|winged beast|sea serpent|divine-beast|spellcaster|warrior|dragon|zombie|fiend|fairy|aqua|pyro|rock|machine|fish|beast|insect|dinosaur|reptile|plant|thunder|psychic|wyrm|cyberse|illusion)\b/g;
  function profile(effect) {
    let p = profileCache.get(effect);
    if (!p) {
      const compact = s => (s || '').toLowerCase().replace(/graveyard/g,'gy').replace(/[“”]/g,'"');
      const action = compact(effect.action), cost = compact(effect.cost), condition = compact(effect.condition);
      // Ignore future restrictions and text that grants an effect to another card.
      const instructions = action.split(/\bfor the rest of\b|\byou cannot\b|\bwith the following effect/)[0];
      const stages=instructions.split(/,? (?:then |and if you do,? )/).map(instructions=>({instructions,cost}));
      p = {effect, cost, condition, instructions, stages};
      profileCache.set(effect,p);
    }
    return p;
  }
  function nearby(events,i,dir,limit) {
    const list = [];
    for (let j=i+dir; j>=0 && j<events.length && list.length<limit; j+=dir) {
      const e=events[j];
      if (!samePeriod(events[i],e) || boundary.test(e.play)) break;
      if (!idle.test(e.play)) list.push({e,j});
    }
    return list;
  }
  function actionKind(e) {
    if (e.player == null) return '';
    if (e.play === 'Detach') return 'detach';
    if (e.from === 'material' || e.to === 'material') return '';
    if (e.play === 'Draw card') return e.phase && e.phase !== 'DP' ? 'draw' : '';
    if (e.play === 'Reveal') return 'reveal';
    if (e.play === 'Target card') return 'target';
    if (e.play === 'Summon Token') return 'token';
    if (e.play === 'Life points') return 'lp';
    if (!e.from || !e.to || e.from === e.to) return '';
    if (/^(?:SS ATK|SS DEF|Special Summon)$/.test(e.play) && (e.from !== 'extra' || e.byEffect)) return 'summon';
    if (/^To hand(?: 2)?$/.test(e.play)) return 'hand';
    if (/^(?:To GY|Mill)$/.test(e.play) && !(e.fromSlot === 'st' && e.record?.card_type !== 'Monster')) return 'gy';
    if (/^Banish(?: FD)?$/.test(e.play)) return 'banish';
    if (e.play === 'To ST') return 'place';
    return '';
  }
  function selfCost(p,e,card) {
    if (e.cardId !== card.cardId) return false;
    const c=p.cost, kind=actionKind(e);
    if (kind === 'gy') return e.from === 'hand' && /discard this card|tribute this card from your hand|send this card from your hand(?: or field)? to the gy/.test(c) ||
      e.from === 'field' && /tribute this card|send this (?:face-up )?card (?:you control |from the field |from your hand or field )?to the gy/.test(c);
    if (kind === 'banish') return /banish this card/.test(c) && (
      e.from === 'hand' && /from your hand/.test(c) || e.from === 'gy' && /from your gy/.test(c) ||
      e.from === 'field' && /(?:you control|from (?:your |the )?field|from your hand or field)/.test(c));
    return kind === 'reveal' && e.from === 'hand' && /reveal this card/.test(c);
  }
  const verbs = {
    hand:/\b(?:add|return)\b[^.;]*?\bhand\b/g,
    summon:/\bspecial summon\b[^.;]*/g,
    gy:/\b(?:send|discard|destroy|tribute)\b[^.;]*/g,
    banish:/\bbanish\b[^.;]*/g, place:/\b(?:place|equip|set)\b[^.;]*/g,
    draw:/\bdraw (?:\d+|cards? equal|until)\b/g, token:/\bspecial summon\b[^.;]*?token/g,
    lp:/\b(?:pay|gain|inflict)\b[^.;]*?(?:lp|damage)/g,
    target:/\btarget\b[^.;]*/g, reveal:/\breveal\b[^.;]*/g, detach:/\bdetach\b[^.;]*/g
  };
  function evidence(p,e,card,payment=false) {
    const kind=actionKind(e), pattern=verbs[kind];
    if (!pattern) return 0;
    const text=payment ? p.cost : p.instructions;
    let best=0;
    for (const match of text.matchAll(pattern)) {
      const clause=match[0].split(/,? (?:then |and if you do|also,? |but |except )/)[0];
      if (kind === 'gy' && (/^discard/.test(clause) && e.from !== 'hand' ||
          /^(?:destroy|tribute)/.test(clause) && e.from !== 'field' ||
          /^send/.test(clause) && !/\bgy\b/.test(clause))) continue;
      const self = /^(?:special summon|banish|return|send|reveal|discard|tribute|place) (?:this card|itself)\b/.test(clause);
      if (self && e.cardId !== card.cardId) continue;
      const places=clause.match(/\bfrom (?:your |the |either )?((?:extra deck|banishment|gy|hand|deck|field)(?:(?:,? (?:and\/or |or |and )?(?:your )?)(?:extra deck|banishment|gy|hand|deck|field))*)/);
      const origin=places && places[1].replace(/extra deck/g,'extra').replace(/banishment/g,'banished').split(/[^a-z]+/);
      if (origin && !origin.includes(e.from)) continue;
      const quoted=[...clause.matchAll(/"([^"]+)"/g)].map(m=>m[1]);
      const print=e.record || {}, name=(e.name || print.name || '').toLowerCase();
      if (quoted.length && !quoted.some(q=>name.includes(q) || /mentions/.test(clause) && print.effect?.toLowerCase().includes(q))) continue;
      if ([...text.matchAll(/except "([^"]+)"/g)].some(m=>m[1]===name)) continue;
      const target = clause.split(/\bfrom\b|\bto your\b/)[0].replace(/"[^"]+"/g,'');
      if (print.type && target.includes('non-'+print.type.toLowerCase())) continue;
      const wanted=target.replace(/\bnon-[a-z-]+/g,'').match(races);
      if (wanted && print.card_type==='Monster' && print.type && !wanted.includes(print.type.toLowerCase())) continue;
      const attributes=target.match(/\b(light|dark|water|fire|earth|wind|divine)\b/g);
      if (attributes && print.attribute && !attributes.includes(print.attribute.toLowerCase())) continue;
      const level=target.match(/\blevel (\d+)( or (?:lower|higher))?/);
      if (level && print.level && (level[2]===' or lower'?print.level>+level[1]:level[2]===' or higher'?print.level<+level[1]:+print.level!==+level[1])) continue;
      const type=target.match(/\b(monster|spell|trap)\b/g) || [];
      if (type.length && print.card_type && !type.includes(print.card_type.toLowerCase())) continue;
      const specific=[print.type,print.attribute,print.monster_color].some(s=>s && target.split(/[^a-z-]/).includes(s.toLowerCase()));
      best=Math.max(best,1 + (origin ? 1 : 0) + (quoted.length ? 4 : specific ? 2 : 0) + (self ? 4 : 0));
    }
    return best;
  }
  function trigger(p,card,before) {
    const item=before[0]?.e;
    if (!item || item.cardId !== card.cardId) return false;
    const c=p.condition;
    if (item.play==='Target card' && item.player!=null && item.player!==card.controller &&
        /(?:your opponent targets this card|this card is targeted by (?:an? )?opponent)/.test(c)) return true;
    if (item.player !== card.controller) return false;
    if (summon.test(item.play)) {
      const m=c.match(/\bthis card is (normal or special |normal |special |flip |link |fusion |synchro |xyz |ritual |pendulum )?summoned/);
      if (!m || /summoned from the gy/.test(c) && item.from !== 'gy') return false;
      if (m[1] === 'normal ') return item.play === 'Normal Summon';
      if (m[1] === 'flip ') return item.play === 'Flip Summon';
      return !m[1] || m[1] === 'normal or special ' || item.play !== 'Normal Summon' && item.play !== 'Flip Summon' &&
        (m[1] === 'special ' || card.record.monster_color?.toLowerCase() === m[1].trim());
    }
    if (item.from === item.to) return false;
    if (item.from==='field' && item.to==='gy' && /this (?:face-up )?card (?:on the field )?is destroyed/.test(c)) {
      const target=before[1]?.e,link=before[2]?.e;
      return target?.play==='Target card' && target.cardId===item.cardId && link &&
        declaration.test(link.play) && link.player===target.player && /\bdestroy\b/i.test(link.record?.effect || '');
    }
    return item.to === 'gy' && /this card is sent to the gy/.test(c) && (!/from the field/.test(c) || item.from === 'field') ||
      item.to === 'gy' && item.from === 'hand' && /this card is discarded/.test(c) && item.play==='To GY' ||
      item.to === 'banished' && /this card is banished/.test(c) ||
      item.to === 'hand' && item.play !== 'Draw card' && /this card is added to your hand/.test(c);
  }
  function otherSummon(p,before) {
    const clause=p.condition.match(/^(?:if|when) (?:an? |another )(.+?) monsters?(?:\(s\))? (?:is|are) (normal or special |special |normal )?summoned/);
    if (!clause) return false;
    const methods=clause[1].match(/\b(?:xyz|synchro|link|fusion|ritual|pendulum)\b/g);
    const names=[...clause[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]);
    if (!methods && !names.length) return false;
    return before.slice(0,7).some(({e})=>summon.test(e.play) &&
      !(clause[2]==='special ' && ['Normal Summon','Flip Summon'].includes(e.play)) &&
      !(clause[2]==='normal ' && e.play!=='Normal Summon') &&
      (!methods || methods.includes(e.record?.monster_color?.toLowerCase())) &&
      (!names.length || names.some(q=>(e.name || '').toLowerCase().includes(q))));
  }
  function ongoingDraw(p,card,e,before,events,i,split) {
    if (actionKind(e)!=='draw') return false;
    const text=p.effect.text.toLowerCase();
    const rule=text.match(/each time (your opponent|you) (normal or special summons?|special summons?|normal summons?) [^.;]*?from ([^,.;]+), (?:immediately )?(your opponent draws|draw) 1 card/);
    const m=before[0]?.e;
    if (!rule || !m || m.player==null || !summon.test(m.play) ||
        (m.player===card.controller)!==(rule[1]==='you') ||
        (e.player===card.controller)!==(rule[4]==='draw')) return false;
    const sources=rule[3].replace(/extra deck/g,'extra').match(/\b(?:hand|extra|deck|gy)\b/g);
    if (!sources?.includes(m.from) || rule[2].startsWith('special') && /^(?:Normal|Flip)/.test(m.play) ||
        rule[2].startsWith('normal summon') && m.play!=='Normal Summon') return false;
    if (p.effect.kind==='continuous') return card.zone==='field' && p.effect.locations.includes('field');
    if (!/apply these effects this turn/.test(text) || card.zone!=='gy') return false;
    // Find a public activation signature in this turn. A response to that
    // payment can negate it, so an interrupted opening gives no standing cause.
    for (let j=i-1;j>=0;j--) {
      const old=events[j];
      if (old.game!==e.game || old.turn!==e.turn || /^(?:Start turn|Pick first)$/.test(old.play)) break;
      if (old.cardId!==card.cardId || old.player!==card.controller || !selfCost(p,old,card)) continue;
      if (covered(nearby(events,j,-1,4).filter(x=>x.e.cardId!==card.cardId),old,split)) return false;
      const next=nearby(events,j,1,1)[0]?.e;
      return !next || !(declaration.test(next.play) || next.from==='hand' && next.to==='gy');
    }
    return false;
  }
  function covered(before,e,split) {
    for (const {e:d} of before) {
      if (!declaration.test(d.play)) continue;
      if (d.player !== e.player) {
        if (e.from==='hand' && e.to==='gy' && /(?:your opponent|each player|both players)[^.;]{0,70}discard/i.test(d.record?.effect || '')) return true;
        if (e.play==='Draw card' && /(?:your opponent|each player|both players)[^.;]{0,40}\bdraw/i.test(d.record?.effect || '')) return true;
        const target=before[0]?.e;
        if (target?.play==='Target card' && target.player===d.player && target.cardId===e.cardId &&
            d.record && split(d.record).effects.some(f=>evidence(profile(f),e,d))) return true;
        continue;
      }
      if (d.cardId != null && d.cardId === e.cardId || !d.record) return true;
      if (split(d.record).effects.some(f=> (d.n == null || d.n === f.n) &&
          (evidence(profile(f),e,d) || evidence(profile(f),e,d,true)))) return true;
    }
    return false;
  }
  function usedParts(events,i,card,f) {
    const parts=[];
    if (!f.options?.some(o=>o.opt)) return parts;
    const now=events[i],p=profile(f);
    for (let j=i-1;j>=0;j--) {
      const d=events[j];
      if (d.game!==now.game || d.turn!==now.turn || /^(?:Start turn|Pick first|Begin next duel)$/.test(d.play)) break;
      if (d.name!==card.name || d.player!==card.controller) continue;
      if (declaration.test(d.play) && d.n===f.n && d.part) parts.push(f.n+d.part);
      else if (selfCost(p,d,{...card,cardId:d.cardId})) {
        const next=nearby(events,j,1,1)[0];
        if (!next || next.j>=i || next.e.player!==card.controller) continue;
        const part=root.SpellspeedInfer.inferPart(f,{declaration:d,after:[next.e]});
        if (part.confidence==='sure') parts.push(f.n+part.part);
      }
    }
    return parts;
  }
  // Finite printed sequences only. One incoming move consumes one clause.
  // Reconstructing from the cost also returns the original group on later clicks.
  function printedGroup(p,card,e,i,before,after) {
    const stages=p.stages;
    if (!p.cost && stages.length<2 || p.effect.optionMode || /each time|the next time|during the end phase/.test(p.instructions)) return null;
    const area=[...before.slice(0,stages.length+1).reverse(),{e,j:i},...after];
    for (let k=0;k<area.length && area[k].j<=i;k++) {
      if (area[k].e.player!==card.controller) continue;
      const pay=selfCost(p,area[k].e,card);
      if (!pay && (stages.length<2 || !trigger(p,card,[area[k]]))) continue;
      const plays=pay ? [area[k].j] : [];
      let strength=0;
      for (let n=0;n<stages.length;n++) {
        const x=area[k+n+1];
        if (!x || x.e.player!==card.controller) break;
        const match=evidence(stages[n],x.e,card);
        if (!match) break;
        strength=Math.max(strength,match); plays.push(x.j);
      }
      if (plays.length>1 && plays.includes(i)) return {plays,strength,pay};
    }
    return null;
  }
  // A printed response list describes resolution actions. Match each bullet independently
  // against one announced action, never its cost, another effect, or another response's list.
  const responseActions = [
    [/add a card from the deck to the hand/i, /\bdraw (?:\d+|a|one|two|three|cards? equal to)\b/i, 'draws'],
    [/add a card from the deck to the hand/i, /\badd\b[^;.]*\bfrom (?:your |the |their )?(?:(?:hand|gy|graveyard) (?:or|and\/or) )?(?:main )?deck\b[^;.]*\bto (?:your |the |their )?hand/i, 'adds from Deck'],
    [/special summon from the deck/i, /\bspecial summon\b[^;.]*\bfrom (?:your |the |their )?(?:(?:hand|gy|graveyard) (?:or|and\/or) )?(?:main )?deck\b/i, 'Special Summons from Deck'],
    [/send a card from the deck to the (?:gy|graveyard)/i, /\bsend\b[^;.]*\b(?:from (?:your |the |their )?(?:(?:hand|gy) (?:or|and\/or) )?deck|top [^;.]* of (?:your |the |their |either player's )?deck)\b[^;.]*\bto (?:the |your )?(?:gy|graveyard)/i, 'sends from Deck'],
    [/from the (?:gy|graveyard) to/i, /\b(?:return|add)\b[^,;.]*(?:gy|graveyard)[^,;.]*\b(?:hand|deck)/i, 'returns from GY'],
    [/special summon[^.]*from the (?:gy|graveyard)/i, /\bspecial summon\b[^,;.]*\bfrom (?:your |the |their )?(?:gy|graveyard)/i, 'Special Summons from GY'],
    [/banish[^.]*from the (?:gy|graveyard)/i, /\bbanish\b[^,;.]*\bfrom (?:your |the |their )?(?:gy|graveyard)/i, 'banishes from GY']
  ];
  // false = known different action, null = insufficient print or unsupported condition.
  function matchResponseAction(responseText, effect, part) {
    const bullets = responseText.split('●').slice(1).map(b => b.trim().split(/[.\n]/)[0]);
    if (!bullets.length || !effect?.action) return null;
    const options = effect.options;
    const chosen = part && options?.find(o => o.key === part);
    if (options?.length && !chosen && !/includes any of these effects/i.test(effect.condition)) return null;
    const action = chosen?.action || effect.action.split('●')[0];
    // Mask names before tokenizing so punctuation or verbs in a name cannot match.
    const names = [];
    const masked = action.replace(/["“][^"”]*["”]/g, name => '§' + (names.push(name) - 1) + '§');
    // Keep parenthetical noun alternatives with their verb and source. Other
    // commas separate instructions and must not lend a zone to an earlier verb.
    const grouped = masked.replace(/, or (\d+ [^,;.]+), (?=from )/gi, '~ or $1~ ')
      .replace(/(add to your hand),? or special summon, /gi, m => m.replace(/,/g, '~'));
    const instructions = grouped.split(/[,.;]|\bthen\b/i).map(a => a.replace(/~/g, ',').trim()).filter(Boolean);
    const direct = a => /^(?:you can )?(?:draw|add|special summon|send|return|banish)\b/i.test(a) &&
      !/\b(?:cannot|can't|can only|neither player can|may not|instead of|would|the next time|each time|if|when)\b/i.test(a) &&
      !/\b(?:and|to) (?:add|draw|special summon|send|return|banish)\b|\b(?:added|sent|summoned|banished|returned) from\b|\bfrom\b.*\bfrom\b/i.test(a);
    for (const [condition, verb, reason] of responseActions) {
      const clause = bullets.find(b => condition.test(b));
      const instruction = clause && instructions.find(a => {
        const command = a.replace(/^you can /i, '');
        const match = verb.exec(command);
        return direct(a) && match && (match.index === 0 || /^add to your hand,? or $/i.test(command.slice(0, match.index)));
      });
      if (instruction) return { clause, reason, sourceClause: instruction.trim().replace(/§(\d+)§/g, (_, i) => names[i]) };
    }
    if (!bullets.every(b => responseActions.some(([condition]) => condition.test(b)))) return null;
    // A failed pattern is not proof of absence. Only exclude instructions we
    // can account for in full, including a positively identified other origin.
    const deckOnly = bullets.every(b => /from the deck/i.test(b));
    const different = a => /^(?:you can )?(?:destroy|negate|shuffle|banish|change|set|place|gain|inflict|discard)\b/i.test(a) &&
      !/\b(?:draw|add|special summon|send|apply|copy)\b/i.test(a) && deckOnly ||
      deckOnly && /^(?:you can )?(?:special summon|add|send)\b/i.test(a) &&
      /\bfrom (?:your |the |their )?(?:extra deck|hand|gy|graveyard|banishment|field)\b/i.test(a) &&
      !/\b(?:or|and|draw|then)\b|(?<!extra )\bdeck\b/i.test(a) ||
      /^negate (?:that|the|its) (?:effect|activation)\.?$/i.test(a);
    return instructions.length && instructions.every(different) ? false : null;
  }
  function response(p,e,before,board,split) {
    const c=p.condition;
    if (!p.effect.quick || !['hand','field'].includes(e.from) || e.to !== 'gy') return '';
    if (/if you control no cards/.test(c)) {
      if (!board.some(x=>x.controller===e.player && (x.zone==='field'||x.zone==='pendulum'))) return 'Empty field and printed hand cost';
      return '';
    }
    if (/during your opponent.s main phase/.test(c)) {
      if (e.turnPlayer != null && e.turnPlayer!==e.player && ['M1','M2'].includes(e.phase) &&
          /target.*monster your opponent controls/.test(p.cost) &&
          board.some(x=>x.controller!=null && x.controller!==e.player && x.slot==='monster' && !x.faceDown && x.record?.is_effect!==false))
        return 'Opposing Main Phase, target and printed hand cost';
      return '';
    }
    if (/added from the main deck to your opponent.s hand/.test(c)) {
      const moves=before.slice(0,3);
      for (const {e:m} of moves) {
        if (m.player==null || m.player===e.player) break;
        if (m.from==='deck' && m.to==='hand' && e.phase && e.phase!=='DP') return 'Opposing deck add and printed hand cost';
        if (!(m.fromSlot==='st' && m.to==='gy')) break;
      }
      return '';
    }
    const link=before.slice(0,3).find(x=>declaration.test(x.e.play));
    if (!link || link.e.player==null || link.e.player===e.player || !link.e.record ||
        before.slice(0,before.indexOf(link)).some(x=>x.e.player!==link.e.player ||
          !(x.e.play==='Target card' || x.e.to==='gy' || x.e.to==='banished'))) return '';
    const d=link.e;
    if (/on the field activates its effect/.test(c) && d.play==='Declare' && d.to==='field')
      return 'Field effect announced before printed hand cost';
    if (/effect is activated in your opponent.s gy/.test(c) && d.to==='gy')
      return 'GY effect announced before printed hand cost';
    if (/activated that includes any of these effects/.test(c)) {
      const text=p.effect.text.toLowerCase();
      // Compare the announced print's possible effect to the list of responses.
      // A cost that sends from the Deck is not a resolution that sends from it.
      const fits=split(d.record).effects.some(f=>{
        if (d.n!=null && f.n!==d.n || !f.activated) return false;
        const a=f.action.toLowerCase();
        return /add a card from the deck to the hand/.test(text) && /\b(?:add|draw)\b/.test(a) && /deck|\bdraw \d/.test(a) ||
          /special summon from the deck/.test(text) && /special summon[^.;]*\bdeck\b/.test(a) ||
          /send a card from the deck to the gy/.test(text) && /send[^.;]*deck[^.;]*(?:gy|graveyard)/.test(a) ||
          /from the gy to/.test(text) && /(?:return|add)[^.;]*(?:gy|graveyard)[^.;]*(?:hand|deck)/.test(a) ||
          /from the gy/.test(text) && /(?:banish|special summon)[^.;]*(?:gy|graveyard)/.test(a);
      });
      if (fits) return 'Announced action matches the printed response and hand cost';
    }
    return '';
  }
  function used(events,i,card,p,split) {
    const opt=p.effect.opt;
    if (!opt || opt.kind === 'chain') return false;
    const now=events[i];
    let previous,stable=true;
    for (let j=i-1;j>=0;j--) {
      const e=events[j];
      if (e.game !== now.game || opt.kind !== 'duel' && (e.turn !== now.turn || /^(?:Start turn|End turn)$/.test(e.play)) ||
          /^(?:Pick first|Reset game|Begin next duel)$/.test(e.play)) break;
      if (idle.test(e.play)) continue;
      if (e.cardId===card.cardId && e.from!==e.to) stable=false;
      if (stable && p.effect.kind==='ignition' && !p.cost && e.player===card.controller &&
          evidence(p,e,card)>=5 && !covered(nearby(events,j,-1,8),e,split)) return true;
      const identity=opt.kind === 'soft' ? e.cardId === card.cardId : e.name === card.name;
      if (identity && e.player === card.controller) {
        if (declaration.test(e.play) && (e.n == null && (!e.to || p.effect.locations.includes(e.to) ||
            split(card.record).effects.some(f=>f.opt?.group===opt.group && f.locations.includes(e.to))) || e.n === p.effect.n ||
            split(card.record).effects.find(f=>f.n===e.n)?.opt?.group === opt.group)) return true;
        // Reconstruct prior uses from public signatures, including another copy
        // under a named limit. No cached predictions or future board required.
        const prior={...card,cardId:e.cardId};
        if (selfCost(p,e,prior) || previous && trigger(p,prior,[{e}]) && evidence(p,previous,prior)) return true;
      }
      previous=e;
    }
    return false;
  }
  function explain(events,i,board,split) {
    const e=events[i];
    if (!e || !actionKind(e)) return none('Play needs no supported cause');
    const before=nearby(events,i,-1,8), after=nearby(events,i,1,4);
    if (e.from==='field' && e.to==='gy') {
      if (e.phase==='BP' || after.some((x,k)=>x.e.from==='extra' && summon.test(x.e.play) &&
          after.slice(0,k).every(y=>y.e.from==='field' && y.e.to==='gy'))) return none('Battle or possible summon material');
    }
    if (covered(before,e,split)) return none('Recent announcement covers this play');
    if ([before[0],after[0]].some(x=>x && x.e.cardId != null && x.e.cardId === e.cardId &&
        x.e.from !== x.e.to && x.e.from === e.to && x.e.to === e.from)) return none('Reversed movement');
    const rows=[];
    for (const card of board || []) {
      if (!card.record || card.cardId == null || card.faceDown || card.controller == null ||
          !['field','gy','banished','pendulum','hand','extra'].includes(card.zone)) continue;
      for (const f of split(card.record).effects) {
        if (f.pendulum && card.zone !== 'pendulum' && card.slot !== 'st' ||
            card.zone === 'field' && card.slot === 'st' && card.record.card_type === 'Monster' &&
            !f.pendulum && !/spell & trap zone|equipped|continuous (?:trap|spell)/i.test(f.condition)) continue;
        const p=profile(f);
        const phase=p.condition.match(/during (your opponent's |your |the )?(main|standby|end|battle|draw) phase/);
        if (phase && !p.condition.includes('except during') && (
            !({main:['M1','M2'],standby:['SP'],end:['EP'],battle:['BP'],draw:['DP']}[phase[2]].includes(e.phase)) ||
            phase[1]==='your ' && e.turnPlayer!==card.controller ||
            phase[1]==="your opponent's " && (e.turnPlayer==null || e.turnPlayer===card.controller))) continue;
        if (ongoingDraw(p,card,e,before,events,i,split)) {
          rows.push({card,f,score:10,why:'Printed draw after this summon',plays:[i]});
          continue;
        }
        if (!f.activated) continue;
        if (/if you control no cards/.test(p.condition) &&
            board.some(c=>c.controller===card.controller && ['field','pendulum'].includes(c.zone))) continue;
        if (card.controller!==e.player) {
          const forced=actionKind(e)==='gy' && e.from==='hand' && /your opponent (?:must discard|discards)\b/.test(p.instructions) ||
            actionKind(e)==='draw' && /your opponent (?:must draw|draws)\b/.test(p.instructions);
          if (forced && trigger(p,card,before) && !used(events,i,card,p,split))
            rows.push({card,f,score:10,why:'Printed trigger makes the opposing player act',plays:[i]});
          continue;
        }
        const pay=selfCost(p,e,card), previous=before[0];
        const paid=previous && previous.e.player === e.player && selfCost(p,previous.e,card);
        const fresh=trigger(p,card,before);
        const group=printedGroup(p,card,e,i,before,after);
        const anchor=group ? events[group.plays[0]] : paid ? previous.e : e;
        const where=group?.pay || paid ? anchor.from : card.zone;
        if (!f.locations.includes(where) && !(pay || paid || fresh || group)) continue;
        const main=e.turnPlayer === e.player && (e.phase === 'M1' || e.phase === 'M2');
        if (f.kind === 'ignition' && !main || /except during the draw phase/.test(p.condition) && e.phase === 'DP') continue;
        const strength=evidence(p,e,card);
        let plays=[i];
        let score=0, why='';
        const reply=pay && response(p,e,before,board,split);
        // An opponent's activation is a positive timing requirement. Material
        // leaving the field plus some other destruction cannot establish it.
        if (/\bwhen\b.*\bactivat/.test(p.condition) && !reply) continue;
        if (reply) {
          score=13; why=reply;
        } else if (group) {
          plays=group.plays; score=group.strength>=4 ? 13 : 9;
          why=group.pay?'Own cost followed by printed action':'Fresh trigger followed by its printed sequence';
        } else if (pay && !p.condition && ['gy','hand'].includes(e.from) && e.to==='banished') {
          score=9; why='Own printed banish cost';
        } else if (paid && strength && f.optionMode==='choose') {
          plays.unshift(previous.j); score=9; why='Own cost and matching choice';
        } else if (pay && f.optionMode==='choose' && after[0]?.e.player===e.player && evidence(p,after[0].e,card)) {
          plays.push(after[0].j); score=9; why='Own cost and matching choice';
        } else if (fresh && strength && !(e.from==='field' && e.to==='gy' && strength<4)) {
          score=8+strength; why='Fresh trigger and matching action';
        } else if (fresh && actionKind(e)==='target' && evidence(p,e,card,true)>=3 &&
            (!/opponent controls/.test(p.cost) || e.controller!=null && e.controller!==e.player)) {
          score=10; why='Fresh trigger and its printed target';
        } else if (previous?.e.cardId===card.cardId && previous.e.player===e.player && previous.e.play==='To ST' &&
            previous.e.from==='hand' && card.record.card_type!=='Monster' && f.kind==='activation' && actionKind(e)==='target' &&
            /\btarget\b/.test(p.cost) && (!/opponent controls/.test(p.cost) || e.controller!=null && e.controller!==e.player) &&
            evidence(p,e,card,true)) {
          score=10; why='Placed Spell or Trap followed by its printed target';
        } else if (e.cardId === card.cardId && actionKind(e) === 'summon' &&
            /special summon this card\b/.test(p.instructions) && strength >= 5 && !p.cost) {
          if (otherSummon(p,before)) { score=13; why='Matching summon triggered this visible card to summon itself'; }
          else if (!p.condition) { score=9; why='Self-summon from printed location'; }
        } else if (main && f.kind==='ignition' && ['field','gy','pendulum'].includes(card.zone) &&
            (!p.condition || /^once per turn$/.test(p.condition))) {
          if (strength>=5 && (!p.cost || previous?.e.player===e.player && evidence(p,previous.e,card,true))) {
            score=9; why='Printed ignition action and matching card';
            if (p.cost) plays.unshift(previous.j);
          } else if (p.cost && evidence(p,e,card,true) && after[0]?.e.player===e.player && evidence(p,after[0].e,card)>=5) {
            score=9; why='Printed ignition cost and matching card'; plays.push(after[0].j);
          }
        }
        if (!score || used(events,plays[0],card,p,split) ||
            plays[0]!==i && covered(nearby(events,plays[0],-1,8),events[plays[0]],split)) continue;
        if (after.slice(0,2).some(x=>declaration.test(x.e.play) && x.e.player === card.controller && x.e.cardId === card.cardId)) continue;
        rows.push({card,f,score,why,plays});
      }
    }
    rows.sort((a,b)=>b.score-a.score);
    const [top,other]=rows;
    if (!top || other && top.score-other.score<3) return none('Insufficient or competing evidence');
    const {card,f,why,plays}=top;
    let confidence=top.score>=12 ? 'sure' : 'likely', part=null;
    if (f.optionMode === 'choose' && root.SpellspeedInfer?.inferPart) {
      const result=root.SpellspeedInfer.inferPart(f,{declaration:{...card,player:card.controller},
        after:plays.map(j=>events[j]),usedParts:usedParts(events,plays[0],card,f)});
      part=result.part;
      if (result.confidence !== 'sure') confidence='likely';
    }
    return {cardId:card.cardId,name:card.name,n:f.n,part,confidence,why,plays};
  }
  // How well one move fits an effect's own instructions (0: not at all), for a declared effect seen resolving (watch.js's Chain).
  // The effect is known there, so a Special Summon from the Extra Deck counts as the effect's (explain() leaves those to the summon).
  function fits(effect,event,card) { return evidence(profile(effect),{...event,byEffect:true},card); }
  const api={explain,matchResponseAction,fits};
  root.SpellspeedCause=api;
  if (typeof module === 'object' && module.exports) module.exports=api;
})(globalThis);
