/* DBETTER, GPL-3.0-only. Deck search uses the native catalog and draggable cards. */
(() => {
  'use strict';
  // Internal release gates; these are deliberately not user settings.
  const SUMMON_LAB_ENABLED = true;
  const SYNERGY_ENABLED = false;
  const normalize = value => String(value ?? '').normalize('NFKC').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").toLowerCase();
  const searchText = new WeakMap();
  // Called millions of times by a reverse search: the fields are compared one by one, without a new array each call.
  function indexedText(card) {
    let entry = searchText.get(card);
    const s = entry?.signature;
    if (!s || s[0] !== card.name || s[1] !== card.effect || s[2] !== card.pendulum_effect || s[3] !== card.card_type || s[4] !== card.type || s[5] !== card.monster_color) {
      const signature = [card.name, card.effect, card.pendulum_effect, card.card_type, card.type, card.monster_color];
      entry = { signature, name: [card.name, ...aliases(card)].map(normalize), effect: [card.effect, card.pendulum_effect].map(normalize) };
      searchText.set(card, entry);
    }
    return entry;
  }
  // A name used only on the field or in the GY is not that card's name in the Deck.
  function namesAt(card, place) {
    const entry = indexedText(card), cache = entry.places ||= {};
    if (cache[place]) return cache[place];
    if (!entry.identity) {
      const names = [], text = maskQuotes(quoteText(card.effect + '\n' + card.pendulum_effect), names), base = [normalize(card.name)];
      const quoted = clause => [...clause.matchAll(/"§(\d+)§"/g)].map(match => normalize(names[match[1]]));
      for (const match of text.matchAll(/this card(?:'s name)? is (?:also )?(?:always )?treated as ([^.:;\n]+)/gi)) if (!/\b(?:while|if|when|unless|as long as)\b/i.test(match[1])) base.push(...quoted(match[1]));
      // "This card's name is treated as "Elemental HERO Bubbleman" while it is face-up on the field" (Neo Bubbleman): a name there, like "becomes".
      const changes = [...text.matchAll(/this card's name (?:becomes|is (?:also )?treated as) ([^.\n]+?) while ([^.\n]+)/gi)].filter(match => !/\b(?:not|except|unless)\b/i.test(match[2])).map(match => ({ names: quoted(match[1]), scope: match[2] }));
      entry.identity = { base, changes };
    }
    const pattern = { deck: /\bin (?:your |the )?(?:Main )?Deck\b/i, extra: /\bin (?:your |the )?Extra Deck\b/i, hand: /\bin (?:your |the )?hand\b/i,
      gy: /\bin (?:your |the )?(?:GY|Graveyard)\b/i, field: /\bon the field\b/i, banished: /\bbanished\b|\bbanishment\b/i }[place];
    return cache[place] = [...new Set([...entry.identity.base, ...entry.identity.changes.filter(change => pattern?.test(change.scope)).flatMap(change => change.names)])];
  }
  function categoriesOf(card) { const entry = indexedText(card); return entry.categories ||= effectCategories(card); }
  // Effect categories for the "Effect" filter. Each test reads the normalized card text
  // one sentence fragment at a time ([^.;:] keeps a match inside one clause), so a cost in
  // one clause and an effect in another do not combine. Heuristic, not rules-complete.
  const effectCategoryLabels = [['search', 'Searcher'], ['handtrap', 'Hand trap'], ['negate', 'Negation'], ['negate-activation', 'Negate activation'],
    ['destroy', 'Removal: destroy'], ['banish', 'Removal: banish'], ['bounce', 'Removal: bounce'], ['summon-deck', 'Summon from Deck'],
    ['revive', 'Summon from GY'], ['draw', 'Draw'], ['mill', 'Mill'], ['floodgate', 'Floodgate / lock'], ['recycle', 'Recycle'],
    ['burn', 'Burn'], ['gain', 'LP gain'], ['token', 'Tokens'], ['equip', 'Equip']];
  function effectCategories(card) {
    // Normal Monster text is flavor text; only its Pendulum Effect is an effect.
    const flavor = card.card_type === 'Monster' && String(card.monster_color) === 'Normal';
    const text = normalize((flavor ? '' : card.effect) + '\n' + card.pendulum_effect).replace(/graveyard/g, 'gy');
    const found = new Set(), when = (key, test) => { if (test) found.add(key); };
    const otherThanSelf = '(?!this card\\b)';
    // Searcher: "add ... from your Deck ... to your hand" (Main Deck only, not Extra Deck).
    when('search', /\badd\b[^.;:]*?\bfrom (?:your |the )?(?:main )?deck\b[^.;:]*?\bto (?:your|the|their) hand/.test(text));
    // Hand trap: a monster discarded/banished/revealed/sent from the hand at the opponent's
    // timing (Quick Effect, either player's / opponent's turn, "when your opponent ..."),
    // or a Trap that may be activated from the hand.
    const handUse = /\b(?:discard|reveal) this card\b|\b(?:send|banish) this card(?: and [^.;:]*?)? from (?:your|the) hand\b|special summon (?:both )?this card \(?from your hand/;
    const fromHand = handUse.test(text);
    const opponentTimingRe = /quick effect|either player's turn|(?:during )?your opponent's (?:turn|main phase|battle phase|standby phase|end phase|draw phase)|\bwhen (?:your opponent|a card or effect is activated|an? (?:monster|spell|trap|card)\b[^.;:]*?activat)|\bif your opponent (?:special summons|activates|adds|draws)/, opponentTiming = opponentTimingRe.test(text);
    // Battle tricks (Kuriboh-style damage-step discards) are not hand traps: drop cards whose
    // every hand-activation sentence is about attacks or damage calculation.
    // A hand effect goes on in its bullets ("apply these effects this turn. ●Each time your opponent …", Mulcharmy) and in
    // "If Summoned this way, …" after it (Retaliating "C").
    const fragments = text.split(/[.\n]/).filter(part => part.trim());
    const handSentences = fragments.flatMap((part, i) => {
      if (!handUse.test(part)) return [];
      let whole = part;
      for (let j = i + 1; j < fragments.length && /^\s*(?:●|if summoned this way\b)/.test(fragments[j]); j++) whole += '. ' + fragments[j];
      return [whole];
    });
    const battleOnly = handSentences.length > 0 && handSentences.every(part => /damage calculation|damage step|battle damage|\battacks?\b|attack declaration|battle phase|\bbattles\b/.test(part));
    // It must also get in the opponent's way (0.9.4, playtest F6: "hand trap" listed 200 cards, Apprentice Illusion Magician and
    // Aleister the Invoker among them, which only pump your own monster): negate, destroy, banish, bounce, Tribute, take control,
    // stop a player ("neither player can"), or draw off their play (Maxx "C"). The card's own cost is not it.
    const interferes = part => /\b(?:negate|destroy|banish|return|shuffle|tribute|take control|gain control|draw|change (?:it|that monster|its battle position|the battle position)|neither player can|your opponent cannot|(?:your opponent|they) (?:must )?discard|banished instead|each time your opponent|send [^.;]*?(?:your opponent controls|on the field|opponent's)[^.;]*? to the (?:gy|graveyard))/.test(part.replace(handUse, ' ').replace(/\b(?:discard|reveal|send|banish|tribute) this card\b[^;:]*/g, ' '));
    // The hand activation and the opponent/quick timing must be in the same effect (one sentence),
    // so cards that merely discard or reveal themselves for their own-turn effects do not count.
    const handTiming = handSentences.some(part => opponentTimingRe.test(part) && interferes(part)) && !battleOnly;
    when('handtrap', card.card_type === 'Monster' && fromHand && handTiming || card.card_type === 'Trap' && /activate this card from your hand/.test(text));
    // Negation: negate an activation, effect or Summon (attack negation is a battle trick).
    when('negate', /\bnegate\b(?! (?:an |the |that |its |this )?attacks?\b)/.test(text));
    // Counter-Trap style: "negate the activation" (any card), plus every Counter Trap.
    when('negate-activation', /\bnegate (?:the |that |its |their )?activations?\b/.test(text) || card.card_type === 'Trap' && card.type === 'Counter');
    // Removal: "destroy <something other than this card>"; "destroyed" is a condition, not removal.
    when('destroy', new RegExp('\\bdestroy ' + otherThanSelf).test(text));
    // Removal: banish cards on the field / of the opponent, or a target ("banish it").
    when('banish', /\bbanish (?!this card\b)(?:it\b|them\b|that (?:card|monster|target)|those (?:cards|monsters|targets)|[^.;:]*?(?:on the field|your opponent controls|your opponent's|from their (?:hand|field|gy)|face-down))/.test(text));
    // Removal: return cards (not this card) to the hand.
    when('bounce', /\breturn (?!this card\b)[^.;:]*?\bto (?:the |its |their )?(?:owner's |owners' )?hands?\b/.test(text));
    // Special Summon from the Main Deck (also "from your hand or Deck"), not from the Extra Deck.
    when('summon-deck', /special summon\b[^.;:]*?\bfrom (?:your |the )?(?:(?:hand|gy)(?:,| or| and) )*(?:or )?deck\b/.test(text));
    // Revival: Special Summon from the GY, or target a monster in a GY then Special Summon it.
    when('revive', /special summon\b[^.;:]*?\b(?:from|in) (?:your |either player's |either |your opponent's |the |their )?(?:(?:hand|deck)(?:,| or| and) )*(?:or )?gys?\b/.test(text) ||
      /\btarget\b[^.;]*?\bin (?:your|either|either player's|your opponent's) gys?\b[^.]*?;[^.]*?special summon (?:it|that (?:target|monster)|them)\b/.test(text));
    // Draw: "draw 1 card", "draw 2 cards", "draws 1 card".
    when('draw', /\bdraws? (?:up to )?(?:\d+|a|one|two|three|four|five|six|cards?)\b/.test(text));
    // Mill: send from the Deck (or its top cards) to the GY.
    when('mill', /\bsend\b[^.;:]*?\bfrom (?:your |the |their |either player's |your opponent's )?(?:main )?deck to the gy/.test(text) ||
      /\bsend the top\b[^.;:]*?\bdeck to the gy/.test(text));
    // Floodgate / lock: restrictions on the opponent or both players, or replacement of the GY.
    when('floodgate', !!describeFloodgate(text));
    // Recycle: add from the GY / banishment to the hand, or shuffle/return them into the Deck.
    when('recycle', /\badd\b[^.;:]*?(?:\bfrom (?:your |the |either )?(?:deck or )?(?:gy|banishment)|\bbanished\b)[^.;:]*?\bto (?:your|the|their) hand/.test(text) ||
      /\b(?:shuffle|return)\b[^.;:]*?(?:\bin (?:your|the|their|either) gy|\bfrom (?:your |the |their )?gy|\bbanished\b)[^.;:]*?\binto (?:the|your|their) (?:main )?deck/.test(text));
    // Burn: inflict a fixed amount or "damage equal to" (not battle damage).
    when('burn', /\binflicts? (?:\d+ damage|damage (?:to (?:your opponent|each player|both players) )?equal to)|\byour opponent (?:takes|loses) \d+ (?:damage|lp|life points)/.test(text));
    // Life Point gain.
    when('gain', /\bgains? (?:\d+ )?(?:lp|life points)\b/.test(text));
    // Tokens: Special Summon a Token.
    when('token', /special summon\b[^.;:]*?\btokens?\b/.test(text));
    // Equip: Equip Spells and effects that equip a card.
    when('equip', card.card_type === 'Spell' && card.type === 'Equip' || /\bequip (?:this card|it|that|those|them|\d+|up to|one|a|an)\b/.test(text));
    return found;
  }
  // ATK/DEF relations for Monsters. '?' / negative / missing stats never match; Links have no DEF.
  function statValue(raw) { if (raw == null || String(raw).trim() === '' || raw === '?' || !Number.isFinite(Number(raw)) || Number(raw) < 0) return null; return Number(raw); }
  const statExpressions = { sum: (a, d) => a + d, diff: (a, d) => a - d, rdiff: (a, d) => d - a };
  function statMatch(card, q) {
    const relation = q.statRelation || '', expression = statExpressions[q.statExpr] && String(q.statValue ?? '').trim() !== '' && Number.isFinite(Number(q.statValue)) ? q.statExpr : '';
    if (!relation && !expression) return true;
    if (card.card_type !== 'Monster' || String(card.monster_color).includes('Link')) return false;
    const atk = statValue(card.atk), def = statValue(card.def);
    if (atk === null || def === null) return false;
    if (relation === 'eq' && atk !== def || relation === 'gt' && atk <= def || relation === 'lt' && atk >= def) return false;
    if (!expression) return true;
    const value = statExpressions[expression](atk, def), target = Number(q.statValue);
    return q.statCompare === 'ge' ? value >= target : q.statCompare === 'le' ? value <= target : value === target;
  }
  function terms(query, mode) { const text = normalize(query).trim(); return mode === 'all' ? text.split('*').map(s => s.trim()).filter(Boolean) : [text]; }
  function indexedMatch(texts, terms, mode) { return terms.every(term => mode === 'all' && term.startsWith('-') && term.length > 1 ? !texts.some(s => s.includes(term.slice(1))) : texts.some(s => s.includes(term))); }
  function aliases(card) {
    const text = normalize(card.effect) + '\n' + normalize(card.pendulum_effect), result = [];
    const quoted = clause => { for (const name of clause.matchAll(/"([^"]+)"/g)) if (!result.includes(name[1])) result.push(name[1]); };
    // Printed identity clauses about this card only: "this card('s name) is (also) (always)
    // treated as "A" (and "B")". Quoted names may contain periods; other effect text is ignored, and so is a
    // name in a condition ("treated as a Toon monster while "Toon World" is on the field", "treated as a Continuous
    // Trap: you can Tribute 1 "HERO" monster"); "while face-up on the field" only says where the name holds.
    for (const clause of text.matchAll(/this card(?:'s name)? is (?:also )?(?:always )?treated as ((?:[^".):;\n]|"[^"\n]*")+)/g)) {
      const rest = clause[1].replace(/\s*while (?:it is |this card is )?(?:face-up )?(?:on the field|in the (?:gy|graveyard))\s*$/, '');
      if (!/\b(?:while|if|when|unless|during|as long as)\b/.test(rest.replace(/"[^"\n]*"/g, ' '))) quoted(rest);
    }
    // "This card's name becomes "X" while on the field or in the GY" is a location-wide rename;
    // conditional renames such as "While face-up, this card's name becomes ..." stay excluded.
    for (const clause of text.matchAll(/this card's name becomes ("[^"\n]+"(?:(?:,| and| or|, and|, or) "[^"\n]+")*) while (?:it is |this card is )?(?:face-up )?(?:on the field|in the (?:gy|graveyard))/g)) quoted(clause[1]);
    return result;
  }
  function textMatch(texts, query, mode) {
    const haystacks = texts.map(normalize), value = normalize(query).trim();
    const terms = mode === 'all' ? value.split('*').map(s => s.trim()).filter(Boolean) : [value];
    return terms.every(term => mode === 'all' && term.startsWith('-') && term.length > 1
      ? !haystacks.some(s => s.includes(term.slice(1))) : haystacks.some(s => s.includes(term)));
  }
  const quoteText = value => String(value ?? '').normalize('NFKC').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  let nestedNames = null;
  function quoteMatches(text) {
    if (!text.includes('"')) return [];
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (nestedNames?.cards !== cards || nestedNames.size !== cards.length) {
      const names = [...new Set(cards.filter(card => card?.name?.includes('"') && !card.rush).map(card => card.name))].sort((a, b) => b.length - a.length);
      nestedNames = { cards, size: cards.length, names, middle: names.filter(name => !name.startsWith('"') && !name.endsWith('"')) };
    }
    const nested = [];
    for (const name of text.includes('""') ? nestedNames.names : nestedNames.middle) for (let at = text.indexOf('"' + name + '"'); at >= 0; at = text.indexOf('"' + name + '"', at + name.length + 2)) {
      const match = ['"' + name + '"', name]; match.index = at; nested.push(match);
    }
    return [...nested, ...[...text.matchAll(/"([^"\n]{1,80})"/g)].filter(match => !nested.some(other => match.index < other.index + other[0].length && match.index + match[0].length > other.index))].sort((a, b) => a.index - b.index);
  }
  function maskQuotes(text, names) {
    let masked = '', cursor = 0;
    for (const match of quoteMatches(text)) { masked += text.slice(cursor, match.index) + `"§${names.push(match[1]) - 1}§"`; cursor = match.index + match[0].length; }
    return masked + text.slice(cursor);
  }
  const wordy = /[\p{L}\p{N}]/u;
  // These English archetypes also occur inside a word (Epurrely, Daigusto, Saqlifice).
  // Other words still need a boundary: "Rose" must not include "Primrose".
  // The second line (user, 2026-11-11, after "Mementotlan" cards were not "Memento" monsters): archetypes whose members
  // carry the name inside a longer word (YGOPRODeck's archetype tags over catalog 787), kept only where every catalog name
  // containing the word is a member; "cyber" (Cyberse), "rose" (Primrose), "synchro", "fusion", "xyz", "heart", "scrap",
  // "hole", "saber", "phantasm", "pendulum" (Pendulumgraph) and "goblin" catch other names and stay out.
  const EMBEDDED_ARCHETYPES = new Set(['roid', 'lswarm', 'tellarknight', 'purrely', 'rokket', 'qli', 'gusto', 'invoked', 'mathmech', 'lightsworn', 'number c', 'magnet warrior', 'noble knight', 'noble arms', 'ritual beast', 'ritual beast tamer',
    'memento', 'watt', 'bujin', 'super quant', 'borrel', 'aroma', 'gagaga', 'code talker', 'geargia', 'x-saber', 'solfachord', 'shaddoll', 'metalfoes', 'predap', 'psy-frame', 'kuriboh', 'gishki', 'orcust', 'magical musket', 'laval',
    'destruction sword', 'dogmatika', 'thunder dragon', 'despia', 'ashtra', 'vendread', 'kozmo', 'zenet', 'plunder patroll', 'diabell', 'vaalmonica', 'junk', 'dododo', 'ojama', 'yummy', 'evil eye', 'yosenju', 'sangen', 'synchron',
    'photon', 'magistus', 'metaphys', 'tenyi', 'duston', 'tistina', 'djinn', 'cyberdark', 'dominus', 'kashtira', 'madolche', 'zefra', 'nemeses', 'zubaba']);
  // "hero" is in "elemental hero neos" and "gem-" in "gem-knight pearl", but "rose" is not in "primrose". A plural
  // counts: "sacred beast" is in "calamity of the sacred beasts - hamon", "hero" in "heroes".
  function namePart(name, part) {
    if (EMBEDDED_ARCHETYPES.has(part)) return name.includes(part);
    for (let i = name.indexOf(part); i >= 0; i = name.indexOf(part, i + 1)) {
      let end = i + part.length;
      if (wordy.test(part.at(-1))) {
        if (name.startsWith('es', end) && !wordy.test(name[end + 2] || '')) end += 2;
        else if (name[end] === 's' && !wordy.test(name[end + 1] || '')) end += 1;
      }
      const before = name[i - 1], after = name[end];
      if ((!before || !wordy.test(before) || !wordy.test(part[0])) && (!after || !wordy.test(after) || !wordy.test(part.at(-1)))) return true;
    }
    return false;
  }
  let catalogIds = null;
  function catalogCard(id, name) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (catalogIds?.cards !== cards || catalogIds.size !== cards.length) catalogIds = { cards, size: cards.length, map: new Map(cards.map(c => [String(c.id), c])) };
    const byId = catalogIds.map.get(String(id));
    return byId && (!name || byId.name === name) ? byId : name ? cards.find(c => c.name === name) || null : null;
  }
  // Archetypes. DuelingBook's catalog has no archetype field, so they are inferred: a quoted name that
  // card texts use as one ('"Artmage" monster', '"Mitsurugi" Ritual Spell', '"HERO" cards') and that
  // at least two card names (or "treated as" names) contain.
  const kindModifiers = '(?:(?:normal|effect|ritual|fusion|synchro|xyz|link|pendulum|tuner|flip|gemini|spirit|toon|union|quick-play|continuous|field|equip|counter)\\s+)*';
  // Monster abilities besides Tuner: "Level 5 or higher Flip monster", "1 Gemini monster".
  const ABILITIES = ['Flip', 'Gemini', 'Spirit', 'Toon', 'Union'];
  // '"Scrap" Tuner' is a "Scrap" Tuner monster.
  const kindWords = '(?:cards?|monsters?|spells?\\/traps?|spells?|traps?|tuners?)';
  const archetypeUse = new RegExp(`"([^"\\n]{2,40})"\\s+${kindModifiers}${kindWords}\\b`, 'gi');
  let archetypeIndex = null;
  // The catalog's indexes are built on first use, or ahead in a search's slices (fetchRanksTask).
  function* archetypeIndexTask(cards) {
    if (archetypeIndex?.cards === cards && archetypeIndex.size === cards.length) return;
    const used = new Map();
    for (const other of cards) {
      yield* fetchCheckpoint();
      for (const match of quoteText(other.effect + '\n' + other.pendulum_effect).matchAll(archetypeUse)) {
        const key = normalize(match[1]); if (!used.has(key)) used.set(key, match[1]);
      }
    }
    archetypeIndex = { cards, size: cards.length, used, members: new Map() };
  }
  function archetypesOf(card) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (!card?.name || !cards.length) return [];
    if (archetypeIndex?.cards !== cards || archetypeIndex.size !== cards.length) labDrain(archetypeIndexTask(cards));
    const own = indexedText(card).name, found = [];
    for (const [key, label] of archetypeIndex.used) {
      if (!own.some(name => namePart(name, key))) continue;
      if (!archetypeIndex.members.has(key)) {
        let count = 0;
        for (const other of cards) if (!other.rush && indexedText(other).name.some(name => namePart(name, key)) && ++count >= 2) break;
        archetypeIndex.members.set(key, count);
      }
      if (archetypeIndex.members.get(key) >= 2) found.push(label);
    }
    return found.sort((a, b) => b.length - a.length).slice(0, 4);
  }
  // Reverse search: the clauses of a card's text that add a card to the hand, Summon it, Set or place
  // it, or send it from the Deck or Extra Deck to the GY, and what that card has to be. Heuristic,
  // like the Effect categories: one clause at a time, read from the verb on. A card kind is enough
  // for a Deck action (Foolish Burial sends any monster); an unqualified "add 1 card" lists nothing.
  const fetchVerb = /\b(?:banish(?:es)?\s+(?:up to\s+)?(?:\d+|a|an|one|two|three)\b(?=[^]*?\bfrom (?:your|the|their) (?:main |extra )?deck\b)|adds?\b(?=[^]*?\bto (?:your|the|their|its owner's) hand)|(?:special|ritual|fusion|synchro|xyz|link|normal|tribute) summons?\b|(?:sets?|places?)\s+(?:up to\s+)?(?:\d+|a|an|one|two|three)\b(?=[^]*?\bfrom\b)|destroy\s+(?:up to\s+)?(?:\d+|a|an|one|two|three)\b(?=(?:(?!\b(?:take|add|send|summon|set|banish)\b)[^.;])*?\b(?:in|from) your (?:(?:hand|field|face-up field)\s*,?\s*(?:or |and |and\/or )?)*Deck\b)|sends?\s+to (?:the )?(?:gy|graveyard)(?=[^]*?\bfrom (?:your|the|their) (?:main |extra )?deck\b)|sends?\s+(?:up to\s+)?(?:\d+|a|an|one|two|three)\b(?=[^]*?\bfrom (?:your|the|their) (?:main |extra )?deck\b[^]*?\b(?:gy|graveyard)\b))/i;
  // Where a fetched card comes from: "from your hand or Deck" and "the top 3 cards of your Deck" are the
  // Main Deck; "from your Extra Deck" (and every Fusion, Synchro, Xyz and Link Summon) the Extra Deck.
  const mainDeckSource = /\bfrom (?:your |the |their |either player's )?(?:(?:hand|gy|graveyard|field|banishment|extra deck)\s*,?\s*(?:or |and |and\/or )?)*(?:main )?(?<!extra )deck\b|\b(?:top|bottom)\s+(?:\w+\s+)?cards?\s+of\s+(?:your|the|their)\s+deck\b|\bexcavate\b/i;
  const destroyDeckSource = /\b(?:in|from) your (?:(?:hand|field|face-up field)\s*,?\s*(?:or |and |and\/or )?)*Deck\b/i;
  const extraDeckSource = /\bfrom (?:your |the |their )?(?:(?:hand|gy|graveyard|field|banishment|main deck|deck)\s*,?\s*(?:or |and |and\/or )?)*(?:face-up )?extra deck\b/i;
  const ATTRIBUTES = ['LIGHT', 'DARK', 'EARTH', 'WATER', 'FIRE', 'WIND', 'DIVINE'];
  const fetchVerbs = new RegExp(fetchVerb.source, 'gi');
  const FRAMES = ['Normal', 'Effect', 'Ritual', 'Fusion', 'Synchro', 'Xyz', 'Link', 'Pendulum'];
  // An Effect Monster: DuelingBook's Effect frame, or its effect flag on a Ritual, Fusion, Synchro, Xyz or Link Monster.
  // The flag alone is not enough: DuelingBook sets it on some Normal Monsters (97 in catalog 787, Blue-Eyes White Dragon
  // and Dark Magician among them), which listed Normal Monsters for "2 Effect Monsters" (user, 2026-10-29).
  const effectMonster = card => card.card_type === 'Monster' && String(card.monster_color) !== 'Normal' &&
    (String(card.monster_color).includes('Effect') || Number(card.is_effect) === 1);
  const PROPERTIES = { Spell: ['Normal', 'Continuous', 'Equip', 'Quick-Play', 'Field', 'Ritual'], Trap: ['Normal', 'Continuous', 'Counter'] };
  let typePattern = null;
  function monsterTypes() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (typePattern?.cards !== cards || typePattern.size !== cards.length) {
      const types = [...new Set(cards.filter(c => c.card_type === 'Monster' && c.type && c.type !== 'Proxy').map(c => c.type))].sort((a, b) => b.length - a.length);
      const escaped = types.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      // Capitalised Type words anywhere in the phrase: "Dragon monster", "Pyro or Aqua", "Warrior-Type". Names are quoted, so masked.
      // Words that narrow one noun, joined by "or": '"Toon" Field or Continuous Spell', '"X" Warrior or Spellcaster monster'.
      const narrow = `(?:${[...new Set([...PROPERTIES.Spell, 'Counter', ...FRAMES, ...ABILITIES, 'FLIP', ...ATTRIBUTES])].join('|')}${escaped ? '|' + escaped : ''})(?:-Type)?`;
      typePattern = { cards, size: cards.length, names: types, regex: escaped ? new RegExp(`\\b(${escaped})(?:-Type)?\\b`, 'g') : null,
        non: new RegExp(`\\bnon-(${escaped ? escaped + '|' : ''}[A-Za-z][\\w-]*)`, 'g'),
        narrowedName: new RegExp(`"§\\d+§"(?:,?\\s+${narrow})+,?$`),
        narrowedNoun: new RegExp(`^${narrow}(?:(?:,\\s*(?:and\\/or\\s+|or\\s+|and\\s+)?|\\s+(?:and\\/or|or|and)\\s+|\\s+)${narrow})*\\s+(?:monsters?|Monsters?|Tuners?|Spell\\/Traps?|Spells?|Traps?|cards?)\\b`) };
    }
    return typePattern;
  }
  function kindsOf(word, modifiers = '') {
    const kind = word.toLowerCase().replace(/s(?=\/|$)/g, ''), mods = modifiers.trim().split(/[\s,]+/).filter(word => word && !/^(?:or|and|and\/or)$/i.test(word)).map(m => m.replace(/(^|-)([a-z])/g, (x, dash, c) => dash + c.toUpperCase()));
    const kinds = kind === 'monster' || kind === 'tuner' ? ['Monster'] : kind === 'spell' ? ['Spell'] : kind === 'trap' ? ['Trap'] : kind === 'spell/trap' ? ['Spell', 'Trap'] : null;
    const result = { kinds, frames: [], properties: [], tuner: mods.includes('Tuner') || kind === 'tuner', abilities: [] };
    for (const mod of mods) {
      if (kinds?.includes('Monster') && ABILITIES.includes(mod)) result.abilities.push(mod);
      else if (kinds?.includes('Monster') && FRAMES.includes(mod)) result.frames.push(mod);
      else if (kinds) for (const type of kinds) if (PROPERTIES[type]?.includes(mod)) result.properties.push(`${type}:${mod}`);
    }
    return result;
  }
  // A Fusion, Synchro, Xyz, Link or Ritual Summon brings out only a monster of that frame:
  // "Fusion Summon 1 Dragon or Spellcaster monster" is a Fusion Monster.
  const summonFrame = verb => ({ fusion: 'Fusion', synchro: 'Synchro', xyz: 'Xyz', link: 'Link', ritual: 'Ritual' })[String(verb).toLowerCase().split(/\s+/)[0]] || '';
  // Different descriptions joined by "or" are alternatives, not an intersection:
  // '"Gravekeeper's" or EARTH Fairy monster', 'Dinosaur Tuner or Dinosaur Normal Monster'.
  function splitDescriptions(text) {
    if (!/\s(?:or|and\/or)\s/i.test(text)) return [{ start: 0, end: text.length, text }];
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++; else if (text[i] === ')') depth--;
      if (depth || text[i] !== ' ') continue;
      const join = text.slice(i).match(/^ (?:or|and\/or) /i);
      if (!join) continue;
      const before = text.slice(0, i), after = text.slice(i + join[0].length), noun = after.match(/\b(monsters?|Monsters?|Tuners?|Spells?|Traps?|cards?)\b/);
      if (!objectNoun.test(before) || !noun) continue;
      // Alternatives of a source, number, or comparison still describe the same card.
      if (/^(?:(?:your |the )?(?:hand|Deck|GY|Graveyard|banishment|Extra Deck)\b|face-up Extra Deck\b|(?:less|lower|more|higher|equal|ATK|DEF)\b)/i.test(after) || /\b(?:less|greater|lower|higher) than\s*$/i.test(before)) continue;
      if (/"§\d+§",?\s*$/.test(before) && /^"§\d+§"/.test(after)) continue;
      // Spell / Trap alternatives already share their properties and "mentions" clause.
      if (/\b(?:Spell|Trap)s?\s*$/i.test(before) && /^\s*(?:Spell|Trap)s?\b/i.test(after)) continue;
      // '"Toon" Field or Continuous Spell' is a "Toon" Field Spell or a "Toon" Continuous Spell, not any Continuous Spell.
      if (monsterTypes().narrowedName.test(before) && monsterTypes().narrowedNoun.test(after)) continue;
      const shared = /\b(?:monsters?|tuners?|spells?|traps?|cards?)\b/i.test(before) ? '' : ' ' + noun[0];
      const scale = before.match(/\b(?:Level|Rank|Link Rating) \d+(?: or (?:lower|higher|less|more))?\b/)?.[0];
      return [{ start: 0, end: i, text: before + shared }, ...splitDescriptions(after).map(part => ({ ...part, text: scale && /monster|tuner/i.test(noun[0]) && !/\b(?:Level|Rank|Link Rating)\b/.test(part.text) ? scale + ' ' + part.text : part.text, start: part.start + i + join[0].length, end: part.end + i + join[0].length }))];
    }
    return [{ start: 0, end: text.length, text }];
  }
  const refKind = new RegExp(`^\\s+(${kindModifiers})(${kindWords})\\b`, 'i'), sharedKind = new RegExp(`^(?:(?:\\s*,\\s*(?:(?:and\\/or|or|and)\\s+)?|\\s+(?:and\\/or|or|and)\\s+)"§\\d+§")+\\s+(${kindModifiers})(${kindWords})\\b`, 'i');
  const frameWord = '(?:Normal|Effect|Ritual|Fusion|Synchro|Xyz|Link|Pendulum)';
  const framePattern = new RegExp(`\\b(${frameWord}(?:(?:,\\s*(?:and\\/or\\s+|or\\s+|and\\s+)?|\\s+(?:and\\/or|or|and)\\s+)${frameWord})*)\\s+(?:Tuner\\s+)?Monsters?\\b`, 'g');
  const propertyWord = '(?:Quick-Play|Continuous|Equip|Field|Ritual|Normal|Counter)';
  const propertyPattern = new RegExp(`\\b(${propertyWord}(?:(?:,\\s*(?:and\\/or\\s+|or\\s+|and\\s+)?|\\s+(?:and\\/or|or|and)\\s+)${propertyWord})*)\\s+(Spell\\/Traps?|Spells?|Traps?)\\b`, 'g');
  const bracketFrames = new RegExp(`\\bmonsters? \\((${frameWord}(?:/${frameWord})+)\\)`, 'g');
  const quotedKind = new RegExp(`"§\\d+§"(?:\\s+${kindModifiers}${kindWords}\\b)?`, 'gi');
  const scalePatterns = [['level', 'Levels?'], ['rank', 'Ranks?'], ['link', 'Link(?:-| Rating (?:of )?)']].map(([key, word]) => ({
    key, bound: new RegExp(`\\b${word} ?(\\d+) or (lower|higher|less|more)\\b`, 'i'),
    list: new RegExp(`\\b${word} (\\d+(?:,\\s*(?:(?:or|and)\\s+)?\\d+){2,}|\\d+(?: or \\d+){2,})\\b`, 'i'),
    choices: new RegExp(`\\b${word} (?:from )?(\\d+) (or|and|to) (\\d+)\\b`, 'i'), exact: new RegExp(`\\b${word} ?(\\d+)\\b`, 'i')
  }));
  let referenceWords = null;
  function knownArchetype(name) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (referenceWords?.cards !== cards || referenceWords.size !== cards.length) {
      const names = new Map(cards.filter(card => card?.name && !card.rush).map(card => [normalize(card.name), card.name])), exact = new Set(names.keys()), used = new Set();
      for (const card of cards) if (!card.rush) for (const match of quoteText(card.effect + '\n' + card.pendulum_effect).matchAll(archetypeUse)) used.add(normalize(match[1]));
      referenceWords = { cards, size: cards.length, exact, used, names };
    }
    return !referenceWords.exact.has(name) && referenceWords.used.has(name);
  }
  function fetchPhrase(text, names, frame = '', allowGeneric = false, descriptions = true) {
    const phrase = { refs: [], kinds: null, frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], stats: {}, not: [] };
    text = text.replace(bracketFrames, (match, frames) => frames.replace(/\//g, ' or ') + ' Monsters');
    const choices = descriptions ? splitDescriptions(text) : [{ text }];
    if (choices.length > 1) {
      phrase.alternatives = choices.map(part => fetchPhrase(part.text, names, frame, allowGeneric)).filter(Boolean);
      return phrase.alternatives.length ? phrase : null;
    }
    // How the card is placed or treated is not what it is: "as a face-up Continuous Spell", "as an Effect Monster".
    text = text.replace(/\b(?:(?:is |be )?treated )?as (?:(?:a|an)\s+|face-up\s+|face-down\s+)[^,;]*/gi, ' ');
    text = text.replace(/\(1 Tuner and 1 non-Tuner(?: monster)?\)/gi, ' ');
    text = text.replace(/\b(?:has|have) (?=\d+ (?:ATK|DEF)\b)/gi, 'with ');
    // "that specifically lists the card "Dark Magician" in its text" mentions it, like "that mentions "Dark Magician"".
    text = text.replace(/\b(mentions?|lists?) the card (?="§\d+§")/gi, '$1 ');
    text = text.replace(/\bwith (\d+|\?) ATK (?:and|&) DEF\b/gi, 'with $1 ATK and $1 DEF');
    text = text.replace(/\bnon-"§(\d+)§"/gi, (m, n) => { (phrase.excluded ||= []).push({ name: normalize(names[n]), label: names[n], mode: 'archetype' }); return ' '; });
    // A card mentioned as the reference for a name is not another fetched card, but a condition: "1 Ritual Monster whose
    // name is mentioned on that Ritual Spell" (Pre-Preparation of Rites) is one that a Ritual Spell quotes. "that card"
    // is read from the clause before (readClause).
    text = text.replace(/\bwhose name is (?:specifically )?(?:mentioned|listed) on (?:that|the) (Ritual (?:Spell|Monster)|card)\b/gi, (m, on) => {
      if (/^card$/i.test(on)) phrase.mentionedOn = 'card'; else phrase.mentionedOn = fetchPhrase(on, names) || undefined;
      return ' ';
    });
    // "a Spell/Trap that mentions an "Elemental HERO" monster's card name": it quotes the name of a monster of that archetype.
    text = text.replace(/\bmentions? (?:an? )?"§(\d+)§" (monster|card|Spell|Trap)'s (?:card )?names?\b/gi, (m, n, noun) => {
      phrase.refs.push({ name: normalize(names[n]), mode: 'member', ...kindsOf(noun), label: names[n], index: Number(n) });
      return ' ';
    });
    text = text.replace(/\bnumber between "§(\d+)§" and "§(\d+)§" in (?:its|their|the) names?\b/gi, (m, a, b) => {
      if (!/^\d+$/.test(names[a]) || !/^\d+$/.test(names[b])) return m;
      phrase.numberRange = { low: Number(names[a]), high: Number(names[b]), prefix: '' }; return ' ';
    });
    text = text.replace(/\bwith (\d+|\?) ATK\s*(?:&|and|\/)\s*(\d+|\?) DEF,? or (\d+|\?) ATK\s*(?:&|and|\/)\s*(\d+|\?) DEF\b/gi, (m, a, d, b, e) => {
      phrase.statAlternatives = [{ atk: [a, a], def: [d, d] }, { atk: [b, b], def: [e, e] }]; return ' ';
    });
    const namedRange = text.match(/"§(\d+)§" (?:through|to) "§(\d+)§" in (?:its|their|the) names?\b/i);
    const first = namedRange && names[namedRange[1]]?.match(/^(.*?)(\d+)$/), last = namedRange && names[namedRange[2]]?.match(/^(.*?)(\d+)$/);
    if (first && last && first[1] === last[1]) phrase.numberRange = { low: Number(first[2]), high: Number(last[2]), prefix: first[1].trim() };
    for (const match of text.matchAll(/"§(\d+)§"/g)) {
      const name = normalize(names[Number(match[1])]), before = text.slice(0, match.index), after = text.slice(match.index + match[0].length);
      // '"X" monster' is an archetype, 'that mentions "X"' a mention, a bare "X" that card; '"A" or "B" monster' share the kind.
      const kind = after.match(refKind) || after.match(sharedKind) || after.match(/^\s+((?:(?:[A-Z][\w-]*|or|and|and\/or)[ ,]+)+)(monsters?|Spells?|Traps?)\b/);
      const preceding = before.match(/\b(monsters?|cards?|spells?|traps?)(?:\(s\))?\s*$/i) || before.match(/\b(monsters?)\b[^.;]*\(\s*(?:"§\d+§"\s*,\s*)*$/i);
      const mentioned = /\b(?:mentions?|lists?)\s+(?:an?\s+)?$|\bmentions?\s*$/i.test(before) || phrase.refs.at(-1)?.mode === 'mention' && /\b(?:mentions?|lists?)\s+"§\d+§",?\s+(?:or|and|and\/or)\s+$/i.test(before);
      const ref = mentioned ? { name, mode: 'mention' } : kind ? { name, mode: 'archetype', ...kindsOf(kind[2], kind[1]) } : preceding ? { name, mode: 'archetype', ...kindsOf(preceding[1]) } : /^\s+(?:in (?:its|their|the) (?:original )?names?|names?|Tributes?)\b/i.test(after) ? { name, mode: 'archetype', ...kindsOf('monster') } : knownArchetype(name) ? { name, mode: 'archetype', ...kindsOf('card') } : { name, mode: 'exact' };
      if (/\bin (?:its|their|the) (?:original )?names?\b/i.test(text) && /\b(?:has|have|with)\b/i.test(before)) Object.assign(ref, { mode: 'archetype', nameMatch: 'includes' });
      if (phrase.numberRange?.prefix && [namedRange[1], namedRange[2]].includes(match[1])) Object.assign(ref, { name: normalize(phrase.numberRange.prefix), mode: 'archetype', ...kindsOf('monster') });
      phrase.refs.push(Object.assign(ref, { label: names[Number(match[1])], index: Number(match[1]) }));
      if (ref.mode === 'exact' && /s$/.test(name) && !referenceWords?.exact.has(name)) {
        const singular = [name.replace(/s$/, ''), name.replace(/es$/, '')].find(word => referenceWords?.exact.has(word));
        if (singular) Object.assign(ref, { name: singular, label: referenceWords.names.get(singular) });
      }
      if (phrase.numberRange?.prefix && [namedRange[1], namedRange[2]].includes(match[1])) ref.label = phrase.numberRange.prefix;
    }
    // Conditions outside the quoted names; zone names are not card kinds.
    // "non-Effect", "non-Tuner", "non-DARK": what the card must not be.
    const nonWord = monsterTypes().non;
    phrase.not = [...text.matchAll(nonWord)].map(m => m[1].toLowerCase().replace(/^(tuner|token)s$/, '$1'));
    const plain = text.replace(quotedKind, ' ').replace(nonWord, ' ')
      .replace(/\bLevel\/Rank\/Link (\d+)\b/gi, 'Level $1 or Rank $1 or Link Rating $1')
      .replace(/\b(?:with|has|have) (?:an? )?(ATK|DEF) of (\d+)(?: points)?(?: or (less|lower|more|higher))?\b/gi, (m, stat, n, bound) => `with ${n}${bound ? ' or ' + bound : ''} ${stat}`)
      .replace(/\b(?:main |extra )?monster zones?\b|\bspell (?:&|and) trap zones?\b|\bfield zone\b|\bpendulum zones?\b|\b(?:spell|trap) counters?\b/gi, ' ')
      .replace(/\b(?:that|which) (?:cannot|can) be (?:Normal|Special) Summoned(?:\/Set)?\b/gi, ' ');
    // "a monster that cannot be Normal Summoned/Set" (and "that can be ..."): a summoning condition of the card.
    phrase.normal = /\bthat cannot be Normal Summoned\b/i.test(text) ? 'no' : /\bthat can be Normal Summoned\b/i.test(text) ? 'yes' : '';
    // "1 Level 7 or lower monster that has a coin tossing effect": what the card's own text does.
    const counter = text.match(/\bthat (?:you )?can (?:place|have) (?:an? )?([A-Za-z-]+) Counters? on\b/i);
    // "whose ATK equals its own DEF", "with the same ATK and DEF": a relation between the card's own stats.
    phrase.relation = /\bATK (?:equals?|is equal to|is the same as) (?:its|their) (?:own )?DEF\b|\b(?:with|has|have) (?:the same|equal) ATK and DEF\b|\bwhose ATK and DEF are (?:the same|equal)\b/i.test(text) ? 'eq'
      : /\bATK (?:does not|doesn't) equal (?:its|their) (?:own )?DEF\b/i.test(text) ? 'ne' : '';
    phrase.textHas = [/\bcoin[- ]toss(?:ing)? effect/i.test(text) && 'coin', /\b(?:dice|die)[- ]roll(?:ing)? effect/i.test(text) && 'die', counter && 'counter:' + counter[1].toLowerCase()].filter(Boolean);
    const kinds = new Set();
    for (const match of plain.matchAll(/\b(monster|spell\/trap|spell|trap)s?\b/gi)) for (const kind of kindsOf(match[1]).kinds) kinds.add(kind);
    if (kinds.size && !/\bcards?\b/i.test(plain.replace(/\b(?:this|that|these|those) cards?\b/gi, ' '))) phrase.kinds = [...kinds];
    // "Fusion Monster", and lists: "Fusion or Synchro Monster", "Fusion, Synchro, or Xyz Monster".
    for (const match of plain.matchAll(framePattern))
      phrase.frames.push(...match[1].split(/,\s*(?:and\/or\s+|or\s+|and\s+)?|\s+(?:and\/or|or|and)\s+/));
    // "Continuous Spell", and lists: "Field or Continuous Spell", "Normal, Quick-Play, or Ritual Spell".
    for (const match of plain.matchAll(propertyPattern)) for (const type of kindsOf(match[2]).kinds) for (const word of match[1].split(/,\s*(?:and\/or\s+|or\s+|and\s+)?|\s+(?:and\/or|or|and)\s+/)) if (PROPERTIES[type].includes(word)) phrase.properties.push(`${type}:${word}`);
    phrase.tuner = /\bTuners?\b/.test(plain);
    phrase.abilities = [...new Set([...plain.matchAll(/\b(FLIP|Flip|Gemini|Spirit|Toon|Union)\s+(?:(?:Effect|Normal|Tuner|Pendulum)\s+)?[Mm]onsters?\b/g)].map(match => match[1] === 'FLIP' ? 'Flip' : match[1]))];
    phrase.attributes = [...new Set(plain.match(/\b(?:LIGHT|DARK|EARTH|WATER|FIRE|WIND|DIVINE)\b/g) || [])];
    const types = monsterTypes().regex;
    if (types) phrase.types = [...new Set([...plain.matchAll(types)].map(match => match[1]))];
    const bound = (value, word) => /more|higher/i.test(word) ? [value, ''] : ['', value];
    let match;
    if ((match = plain.match(/\bwith (\d+|\?) ATK\s*(?:\/|and|&)\s*(\d+|\?) DEF\b/i))) Object.assign(phrase.stats, { atk: [match[1], match[1]], def: [match[2], match[2]] });
    for (const stat of plain.matchAll(/\b(?:with )?(\d+) or (more|less|higher|lower) (ATK|DEF)\b/gi)) phrase.stats[stat[3].toLowerCase()] = bound(stat[1], stat[2]);
    for (const stat of plain.matchAll(/\bwith (\d+|\?) (ATK|DEF)\b(?!\s*(?:\/|and|&)\s*(?:\d+|\?) DEF)/gi)) phrase.stats[stat[2].toLowerCase()] ||= [stat[1], stat[1]];
    // "with 2400 or more ATK and 1000 DEF": the second stat of a pair.
    for (const stat of plain.matchAll(/\b(?:ATK|DEF)\s*(?:\/|and|&)\s*(\d+|\?) (ATK|DEF)\b/gi)) phrase.stats[stat[2].toLowerCase()] ||= [stat[1], stat[1]];
    // Level, Rank and Link Rating are kept apart: DuelingBook stores all three in "level", but a Level
    // belongs to neither Xyz nor Link Monsters. A bare "Level" ("the same original Type and Level")
    // still needs a monster that has one.
    for (const { key, bound: rangePattern, list: listPattern, choices: choicesPattern, exact: exactPattern } of scalePatterns) {
      if ((match = plain.match(listPattern))) { const values = match[1].match(/\d+/g); phrase.stats[key] = [String(Math.min(...values)), String(Math.max(...values))]; (phrase.values ||= {})[key] = values; }
      else if ((match = plain.match(rangePattern))) phrase.stats[key] = bound(match[1], match[2]);
      else if ((match = plain.match(choicesPattern))) {
        phrase.stats[key] = [String(Math.min(match[1], match[3])), String(Math.max(match[1], match[3]))];
        if (match[2].toLowerCase() !== 'to' && Math.abs(Number(match[1]) - Number(match[3])) > 1) (phrase.values ||= {})[key] = [match[1], match[3]];
      }
      else if ((match = plain.match(exactPattern))) phrase.stats[key] = [match[1], match[1]];
    }
    const level = /\bLevels?\b/i.test(plain), rank = /\bRanks?\b/i.test(plain), link = /\bLink(?:-\d| Ratings?\b)/i.test(plain);
    phrase.needs = level && !rank && !link ? 'level' : rank && !level ? 'rank' : link && !level ? 'link' : '';
    const scales = Object.keys(phrase.stats).filter(key => ['level', 'rank', 'link'].includes(key));
    if (scales.length > 1 && /\bor\b/i.test(plain)) {
      phrase.scaleAlternatives = Object.fromEntries(scales.map(key => [key, phrase.stats[key]]));
      for (const key of scales) delete phrase.stats[key];
      phrase.needs = '';
    }
    if (frame && !phrase.refs.some(ref => ref.kinds?.length && !ref.kinds.includes('Monster'))) { phrase.frames = [frame]; phrase.kinds = ['Monster']; }
    if (/\b(?:odd|even) Pendulum Scale\b/i.test(text)) {
      const odd = /\bodd\b/i.test(text), even = /\beven\b/i.test(text);
      phrase.scaleParity = odd && even ? 'any' : odd ? 'odd' : 'even';
      phrase.frames = ['Pendulum']; phrase.kinds = ['Monster'];
    }
    // In "Machine 'roid' or 'Elemental HERO' monster", Machine belongs to the first name.
    const firstName = text.match(/"§\d+§"/);
    if (phrase.refs.length > 1 && firstName && /"§\d+§"\s+or\s+"§\d+§"/.test(text) && monsterTypes().names.some(type => text.slice(0, firstName.index).endsWith(type + ' '))) {
      phrase.refs[0].types = phrase.types; phrase.types = [];
    }
    const conditions = phrase.refs.length + (phrase.excluded?.length || 0) + phrase.frames.length + phrase.properties.length + phrase.attributes.length + phrase.types.length + Object.keys(phrase.stats).length + phrase.tuner + phrase.abilities.length + !!phrase.normal + !!phrase.relation + !!phrase.numberRange + !!phrase.statAlternatives + phrase.textHas.length + phrase.not.length + !!phrase.mentionedOn;
    const generic = allowGeneric && phrase.kinds?.length && !/\b(?:with|whose|that|same|different|following|these|those|such|one of|any of|listed|mentioned|based on)\b/i.test(text);
    // "Banish 1 card from your Deck, face-up" (Gold Sarcophagus), "send 1 card from your Deck to the GY": any card at all,
    // the broadest generic (user, 2026-11-09: with Banish ticked, Access for Artmage Power Patron listed nothing). Ranked
    // after the kinds (ANY_RANK).
    const any = allowGeneric && !conditions && !phrase.kinds && /^\s*(?:(?:add|send|banish|place|set|take|Special Summon)\s+)?(?:up to\s+)?(?:1|a|an|one|2|two)\s+(?:face-(?:up|down)\s+)?cards?\b/i.test(text) &&
      !/\b(?:monsters?|spells?|traps?|with|whose|that|same|different|following|these|those|such|one of|any of|listed|mentioned|based on|named|declared|top|bottom)\b/i.test(text);
    if (any) phrase.any = true;
    return conditions || generic || any ? phrase : null;
  }
  // "add 1 "Dark Magician", or 1 non-Ritual Monster that mentions it": "it" is the last name quoted before.
  function resolveMentions(text, before = '') {
    return text.replace(/\bmentions? (?:it|them|that card|that monster)(?:'s name)?\b/gi, (match, index) => {
      const last = [...(before + text.slice(0, index)).matchAll(/"§(\d+)§"/g)].pop();
      return last ? `mentions "§${last[1]}§"` : match;
    });
  }
  // One phrase per object ("1 "X" monster and 1 "Y" Spell"), as { text, start, end } (offsets in object).
  // These stay one phrase: "Level 7 or 8", brackets ("(1 Normal Monster and 1 Effect Monster)"), and a stat
  // after "and" ("with 1200 ATK and 1000 or less DEF"). An object without its own noun shares the next
  // one's: "1 Level 4 or lower and 1 Level 5 or higher EARTH Machine monsters" is two EARTH Machines.
  const objectNoun = /"§\d+§"|\b(?:monsters?|cards?|spells?|traps?|spell\/traps?|tuners?)\b/i;
  function splitObjects(object) {
    const parts = [];
    let from = 0;
    for (const match of object.matchAll(/(?<!\b(?:levels?|ranks?) \d+),?\s+(?:and|or|and\/or)\s+(?=(?:up to\s+)?(?:\d+|a|an|one|two)\s)/gi)) {
      const before = object.slice(0, match.index);
      if (/\b(?:Levels?|Ranks?) \d+(?:(?:,\s*(?:(?:or|and)\s+)?| or )\d+)*,?$/.test(before) && (/\bor\b/i.test(match[0]) || /,/.test(before))) continue;
      parts.push({ start: from, end: match.index }); from = match.index + match[0].length;
    }
    parts.push({ start: from, end: object.length });
    const merged = [];
    for (const part of parts) {
      const previous = merged.at(-1), before = previous ? object.slice(previous.start, previous.end) : '';
      const open = (before.match(/\(/g) || []).length - (before.match(/\)/g) || []).length;
      if (previous && (open > 0 || /^\s*\d+\s+(?:or (?:more|less|higher|lower)\s+)?(?:ATK|DEF)\b/i.test(object.slice(part.start, part.end)))) previous.end = part.end;
      else merged.push({ ...part });
    }
    return merged.map((part, i) => {
      let text = object.slice(part.start, part.end);
      const next = merged[i + 1];
      if (next && !objectNoun.test(text)) text += ' ' + object.slice(next.start, next.end).replace(/^\s*(?:up to\s+)?(?:\d+|a|an|one|two)\s+/i, '')
        .replace(/\b(?:Level|Rank)s? \d+(?: (?:or|and|to) (?:\d+|lower|higher|less|more))?\b|\b(?:with )?\d+ or (?:more|less|higher|lower) (?:ATK|DEF)\b|\bwith \d+ (?:ATK|DEF)\b/gi, ' ');
      return { ...part, text };
    });
  }
  // How a card can be Summoned, from its own text: "Cannot be Special Summoned.", "Must be Special Summoned
  // with "X"", "... with the effect of a "X" card", "by its own effect", "Must be Fusion Summoned",
  // "Cannot be Special Summoned from the Deck", "Must first be Special Summoned ...", "Cannot be Normal Summoned".
  function summonRule(card) {
    const entry = indexedText(card);
    if (entry.rule) return entry.rule;
    const text = quoteText(card.effect), rule = { never: false, only: '', byName: [], byArchetype: [], notFrom: [], first: false,
      noNormal: card.card_type === 'Monster' && /Ritual|Fusion|Synchro|Xyz|Link/.test(String(card.monster_color)) };
    for (const rawSentence of text.split(/(?<=\.)\s+|\n/)) {
      const sentence = rawSentence.replace(/\bcan only be Special Summoned (?=(?:by|with|from|\())/i, 'Must be Special Summoned ');
      if (/\bcannot be Normal Summoned\b(?![^.]*\b(?:unless|except|if)\b)/i.test(sentence) || /\bMust (?:first )?be (?:Special|Ritual|Fusion|Synchro|Xyz|Link) Summoned\b/i.test(sentence)) rule.noNormal = true;
      if (/^\s*(?:(?:This card|This monster) )?cannot be Special Summoned\s*\.?\s*$/i.test(sentence) || /\b(?:Must be Special Summoned|cannot be Special Summoned except) by its own effect\b/i.test(sentence)) rule.never = true;
      const from = sentence.match(/\bcannot be Special Summoned from (?:the |your )?(Deck|GY|Graveyard|Extra Deck)\b/i);
      if (from) rule.notFrom.push(/^gy|grave/i.test(from[1]) ? 'gy' : from[1].toLowerCase());
      const archetype = sentence.match(/\b(?:Must be Special Summoned (?:with|by) the effect of|cannot be Special Summoned except (?:with|by) the effect of) (?:a|an) "([^"]+)"/i);
      const named = !archetype && sentence.match(/\b(?:Must be Special Summoned (?:only )?(?:with|by)|cannot be Special Summoned except (?:with|by)) "([^"]+)"/i);
      if (archetype) rule.byArchetype.push(normalize(archetype[1])); else if (named) rule.byName.push(normalize(named[1]));
      const procedure = sentence.match(/\bMust (?:first )?be (Ritual|Fusion|Synchro|Xyz|Link) Summoned\b/i);
      if (procedure) rule.only = procedure[1].toLowerCase();
      // "Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) by banishing ...": no other effect
      // Special Summons it (its other procedure is not an effect).
      const either = sentence.match(/\bMust be either (Ritual|Fusion|Synchro|Xyz|Link) Summoned\b/i);
      if (either) rule.only ||= either[1].toLowerCase();
      if (!/\bby (?:a )?card effects?\b/i.test(sentence) && (/\bMust first be Special Summoned\b|\bMust be Special Summoned \(from your hand\)/i.test(sentence) ||
          !archetype && !named && /\b(?:Must be Special Summoned|cannot be Special Summoned except)\b/i.test(sentence))) rule.first = true;
    }
    // A Ritual Monster comes out of the Deck or hand only by a Ritual Summon (it can be revived afterwards).
    if (!rule.only && !rule.never && String(card.monster_color).includes('Ritual')) rule.ritual = true;
    return entry.rule = rule;
  }
  // Can fetcher's phrase bring this card out under its Summoning conditions? Access is from the Deck, where
  // a card that must first be Summoned by its own procedure cannot come out by another effect.
  function summonAllowed(card, phrase, fetcher, mode) {
    const rule = summonRule(card);
    if (mode !== 'synergy' && extraDeckMonster(card) && phrase.extraFaceUp && !card.pendulum) return false;
    if (phrase.normal === 'no' && !rule.noNormal || phrase.normal === 'yes' && (rule.noNormal || extraDeckMonster(card))) return false;
    if (phrase.action !== 'summon') return true;
    if (['normal', 'tribute'].includes(phrase.summon)) return mode === 'synergy' && !rule.noNormal;
    if (phrase.ignores) return true;
    if (rule.never) return false;
    if (rule.only) return phrase.summon === rule.only;
    if (rule.ritual && mode !== 'synergy' && phrase.summon !== 'ritual') return false;
    const names = fetcher ? indexedText(fetcher).name : [];
    if (rule.byName.length && !rule.byName.some(name => names.includes(name))) return false;
    if (rule.byArchetype.length && !rule.byArchetype.some(part => names.some(name => namePart(name, part)))) return false;
    if (rule.notFrom.includes('deck') && phrase.fromMain && mode !== 'synergy') return false;
    if (rule.notFrom.includes('extra deck') && phrase.fromExtra && mode !== 'synergy') return false;
    return !(rule.first && mode !== 'synergy');
  }
  // A card's text as clauses, with quoted names masked (§n§). Normal Monster text is flavor text; only its Pendulum
  // Effect is an effect. Restrictions ("..., but you cannot ...") are clauses of their own. Each clause keeps its
  // effect: the sentence, with the condition before its colon, joined to the header of a bullet list or to the
  // sentence an "If you do" sentence continues.
  function cardClauses(card) {
    const entry = indexedText(card);
    if (entry.clauses) return entry.clauses;
    const flavor = card.card_type === 'Monster' && String(card.monster_color) === 'Normal', names = [];
    const own = maskQuotes(quoteText(flavor ? '' : card.effect), names), pendulum = maskQuotes(quoteText(card.pendulum_effect), names);
    const clauses = [], effects = [];
    for (const [part, isPendulum] of [[own, false], [pendulum, true]]) {
      let header = null, previous = null;
      for (const raw of part.split(/[.\n]+/)) {
        // Older texts have no colon: "When this card is destroyed by battle and sent to the Graveyard, you can ...".
        const line = raw.trim(), bullet = line.startsWith('●'), body = line.replace(/^●\s*/, ''), condition = body.match(/^([^;]*?):/)?.[1] || body.match(/^((?:When|If|During|Once per turn, during)\b[^,;:]*?),\s*(?:you can|you may)\b/i)?.[1] || '';
        if (!line) continue;
        // A FLIP effect goes on until the next effect (Morphing Jar #2: three sentences).
        const continued = !bullet && previous && (/^(?:if you do|then|also|after that|otherwise|in addition)\b/i.test(body) || /^\s*FLIP\b/i.test(previous.condition) && !condition && !/^(?:you can|if|when|once|during|while)\b/i.test(body));
        // "(This is treated as a Fusion Summon.)" belongs to the sentence before (Instant Fusion).
        const treated = !bullet && previous && /^\(?\s*this is treated as an? \w+ Summon\b/i.test(body);
        if (treated) previous.text += ` ${body}`;
        const effect = treated ? previous : bullet && header ? { condition: `${header.condition} ${condition}`, text: `${header.text} ${body}`, own: body, pendulum: isPendulum }
          : continued ? { condition: previous.condition, text: `${previous.text} ${body}`, pendulum: isPendulum } : { condition, text: body, pendulum: isPendulum };
        // "You can remove 3 Spell Counters from this card; apply 1 of these effects. You can only use this effect of ... once
        // per turn. ●Add 1 Spell ..." (Thelematech Clatis): the once-per-turn note between them keeps the header.
        if (!bullet && !continued && !(header && /^You can only (?:use|activate)\b/i.test(body))) header = /\b(?:of )?(?:these|the following) effects?\b|\bgains? this effect\b/i.test(body) ? effect : null;
        previous = effect;
        for (const clause of line.split(/[;:●]+|,\s*(?:and\s+)?(?:if you do|then)\b|\bthen\b|,\s*but\b|,\s*also\b|,\s*(?:and\s+)?(?=(?:(?:you|your opponent) can )?(?:add|Special Summon|Set|send|banish)\b)|,\s*(?=(?:you|your opponent|neither player) (?:can only|cannot|can't)\b)|\s+or,\s+(?=if\b)/i).map(s => s.trim()).filter(Boolean)) {
          clauses.push(clause); effects.push(effect);
        }
      }
    }
    return entry.clauses = { names, clauses, effects };
  }
  // An effect's own Synchro, Xyz or Link Summon (user, 2026-11-11): "Xyz Summon 1 Xyz Monster using monsters you control"
  // (Wonder Xyz, I:P Masquerena, Urgent Tuning) only changes when the game's own Summon happens, so it is no Access to
  // the monster. It counts only when the effect brings the materials ("Target 2 "Heraldic Beast" monsters in your GY;
  // Special Summon both those targets, then ... Xyz Summon 1 Xyz Monster using those 2 monsters only": Advanced Heraldry
  // Art) and they can make it (procedureFits: the Rank is a Level they have, the Level a sum of theirs). A Fusion Summon
  // needs its card, so it stays Access. { brought, material: the materials' phrase, own: this card's Level when it is
  // one of them, count: how many materials }.
  const PROCEDURE_KINDS = ['synchro', 'xyz', 'link'];
  const BROUGHT_MATERIALS = /\busing (?:only )?(?:both )?(?:those|these|all the Summoned) (?:\d+ )?(?:monsters|targets)\b|\busing (?:only )?(?:that monster|the Summoned monster|that target|the targeted monster) and this card\b|\busing only this card(?: you control)? and (?:that|the (?:targeted|Summoned)) (?:monster|target)\b/i;
  // "... Special Summon them, but negate their effects. Immediately after this effect resolves, Xyz Summon ..." (Gazer
  // Shark): the sentence before brings the materials.
  function procedureOf(card, effect, names, previous) {
    const text = /^Immediately after this (?:effect|card) resolves\b/i.test(effect.text) && previous ? `${previous.text}. ${effect.text}` : effect.text, at = text.search(/\b(?:Synchro|Xyz|Link) Summon(?! Monster)/i), using = at < 0 ? null : text.slice(at).match(BROUGHT_MATERIALS);
    if (!using) return { brought: false };
    const own = /\bthis card\b/i.test(using[0]) && card.card_type === 'Monster' ? Number(card.level) : null;
    // The monsters the effect Summons first, from the GY, hand, Deck or banishment, not from the field.
    const before = text.slice(0, at), sources = [...before.matchAll(/\b(?:target|Special Summon)\s+((?:up to\s+)?(?:\d+(?: or more)?|a|an|one|two|three|any number of)\s+[^;]+?)\s+(?:in|from)\s+(?:your|either player's|either|the)\s+(?:hand, Deck,? (?:and\/or|or) GY|hand or GY|GY or banishment|hand or Deck|Deck or GY|hand|Deck|GY|Graveyard|banishment|Pendulum Zones?)\b/gi)];
    const source = sources.at(-1), material = source && !/\byou control\b/i.test(source[1]) ? fetchPhrase(source[1].replace(/\bthat (?:are|is) [^,;]*$/i, ''), names, '', true) : null;
    if (!material && own === null) return { brought: false };
    const number = source?.[1].match(/^(?:up to\s+)?(\d+)/), count = (number ? Number(number[1]) : /any number of|or more/i.test(source?.[1] || '') ? 5 : 1) + (own !== null ? 1 : 0);
    return { brought: true, material, own, count };
  }
  function procedureFits(target, phrase) {
    const p = phrase.procedure;
    if (!p) return true;
    if (!p.brought) return false;
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (p.levelsOf !== cards) {
      p.levelsOf = cards; p.levels = new Set();
      if (p.material) for (const card of cards) if (card.name && !card.rush && card.card_type === 'Monster' && !extraDeckMonster(card) && Number(card.level) > 0 && fetchRank(card, p.material, true) < Infinity) p.levels.add(Number(card.level));
    }
    const value = Number(target.level), levels = [...p.levels], others = p.count - (p.own !== null ? 1 : 0);
    if (phrase.summon === 'xyz') return p.own !== null ? value === p.own && (!others || !p.material || p.levels.has(p.own)) : p.levels.has(value);
    if (phrase.summon === 'link') return value <= p.count && (p.own !== null || levels.length > 0);
    // Synchro: the Levels add up, this card's with 1 or 2 of theirs, or 2 or 3 of theirs.
    let sums = new Set(p.own !== null ? [p.own] : [0]);
    for (let n = 0; n < Math.min(Math.max(others, 1), 3); n++) { const next = new Set(sums); for (const sum of sums) for (const level of levels) next.add(sum + level); sums = next; }
    return sums.has(value) && (p.own !== null || levels.length > 0);
  }
  // A kind-only fetch that needs 2 or more counters on the card ("You can remove 3 Spell Counters from this card; ... Add 1
  // Spell": Thelematech Clatis, whose counters come from the opponent's activations; "send this card with 6 or more Spell
  // Counters to the GY": Mythical Bestiamorph) is too situational to count as a way to the card (user, 2026-11-11). One
  // by name or archetype stays (an archetype's own counter engine), as does Endymion's one Spell Counter.
  function gatingCounters(effect) {
    const text = `${effect.condition} ${effect.text}`, match = text.match(/\bremove (\d+) [\w-]+ Counters? from this card\b|\bthis card with (\d+)(?: or more)? (?:[\w-]+ )?Counters?\b/i);
    const count = match ? Number(match[1] || match[2]) : 0;
    return count >= 2 ? count : 0;
  }
  const counterGated = (target, phrase) => phrase.counters >= 2 && fetchRank(target, phrase) >= 3;
  // What Access, Starters and Ideas take of a phrase beyond its Summoning rules.
  const accessUsable = (target, phrase) => procedureFits(target, phrase) && !counterGated(target, phrase);
  function fetchClauses(card) {
    const { names, clauses, effects } = cardClauses(card), phrases = [];
    clauses.forEach((clause, i) => {
      const start = phrases.length;
      readClause(clause, i);
      // "if you activated this effect while this card was revealed": the clause needs another of the card's effects first.
      const dependent = /\bif you activated this effect while\b|\bwhile this card (?:is|was) revealed\b/i.test(clause);
      // "..., or if you control a "Regenesis" monster, you can add ...": an alternative with a condition of its own, in the
      // clause before. Starters check it (effectUse). Not "then if ..." (Awakening of Veidos: its own placing may meet it).
      const own = i > 0 && effects[i - 1] === effects[i] && !effects[i].condition.includes(clauses[i - 1].trim()) && clauses[i - 1].match(effects[i].text.includes(`or, ${clauses[i - 1].trim()}`) ? /^\s*if\b([^;:]*)$/i : /\bor,?\s+if\b([^;:]*)$/i);
      for (const phrase of phrases.slice(start)) if (own) phrase.when = own[1].trim();
      for (const phrase of phrases.slice(start)) Object.assign(phrase, { effect: effects[i], dependent });
      for (const phrase of phrases.slice(start)) {
        if (phrase.action === 'summon' && PROCEDURE_KINDS.includes(phrase.summon)) phrase.procedure = procedureOf(card, effects[i], names, effects.slice(0, i).reverse().find(effect => effect !== effects[i]));
        const counters = gatingCounters(effects[i]);
        if (counters) phrase.counters = counters;
      }
      // "When a card or effect is activated that includes any of these effects ... ●Add a card from the Deck to the hand"
      // (Ash Blossom & Joyous Spring): what it negates, not what it does.
      if (/\bincludes any of these effects\b/i.test(effects[i].text)) for (let at = phrases.length - 1; at >= start; at--) if (phrases[at].any) phrases.splice(at, 1);
    });
    return phrases;
    function readClause(clause, i) {
      if (/\bcannot\b|\bcan't\b|\bcan only\b|\bneither player can\b|\bnegate\b/i.test(clause.replace(/\b(?:that|which) (?:cannot|can) be (?:Normal|Special) Summoned\b/gi, ' '))) return;
      // Copying a Ritual Spell's activation can fetch from the Deck only when that Spell does.
      if (/\b(?:apply that card's activation effect that|this effect becomes that card's effect that) Ritual Summons?\b/i.test(clause)) {
        const by = fetchPhrase(clauses[i - 1] || '', names);
        if (by && (by.properties.includes('Spell:Ritual') || by.refs.some(ref => ref.properties?.includes('Spell:Ritual')))) phrases.push({
          ...fetchPhrase('Ritual Monster', names), action: 'summon', summon: 'ritual', fromMain: true, fromExtra: false, copiedRitual: by,
        });
        return;
      }
      // The first verb that is an action, not a noun ("this card's Xyz Summon", "the Link Summon of").
      let verb = null;
      // Also in a list ("used as material for a Fusion, Synchro, or Link Summon": Capshell) or after "that" ("used as
      // material for that Link Summon": Stack Reviver); before, those were read as Link and Synchro Summons by the card.
      for (const match of clause.matchAll(fetchVerbs)) if (!/(?:'s|\b(?:a|an|the|its|their|for|of|that|this|each))\s+(?:(?:Fusion|Synchro|Xyz|Link|Ritual|Pendulum),?\s+(?:(?:or|and)\s+)?)*$/i.test(clause.slice(0, match.index))) { verb = match; break; }
      if (!verb) return;
      // A trigger condition is not an effect: "If your opponent Special Summons a monster ...", "If you Link
      // Summon ...". "When this card is Normal Summoned, add 1 ..." keeps its effect after the comma.
      if (/\b(?:if|when|while|whenever|each time|any time|every time|unless)\b[^,]*$/i.test(clause.slice(0, verb.index))) return;
      // "Special Summon this card", "add this card to your hand": the card fetches itself.
      if (/^\s*this card\b/i.test(clause.slice(verb.index + verb[0].length))) return;
      // "place 1 "Volcanic" monster from your Deck on top of your Deck" (Soul Servant, Infernity Pawn): it stays in the Deck.
      if (/^place/i.test(verb[0]) && /\bon (?:the )?(?:top|bottom) of (?:the |your |their |its owner's )?(?:Main )?Deck\b/i.test(clause.slice(verb.index))) return;
      const tail = clause.slice(verb.index);
      if (/^\s*(?:a maximum of|only|no more than)\b/i.test(tail.slice(verb[0].length))) return;
      const opponent = /\byour opponent\s+(?:can |may )?$/i.test(clause.slice(0, verb.index)) && /\bfrom (?:their|your opponent's)\b/i.test(tail);
      let object = tail;
      // "Special Summon 1 "Artorigus" monster, or add to your hand 1 "Noble Arms" card, from your Deck or GY" (Camelot,
      // Realm of Noble Knights and Noble Arms), "either Special Summon 1 "Materiactor" monster from your Deck, or add 1
      // "Materiactor" Spell/Trap from your Deck to your hand" (Materiactor Exagard): two actions, read apart, each with the
      // source they share. Before, the second card was read as Special Summoned.
      const orAdd = !/^add/i.test(verb[0]) && object.match(/,?\s+or\s+add(?:\s+to\s+(?:your|the)\s+hand)?\s+(?=(?:up to\s+)?(?:\d+|a|an|one)\b)/i);
      if (orAdd) {
        const first = object.slice(0, orAdd.index), second = object.slice(orAdd.index + orAdd[0].length);
        const shared = !/\bfrom\b/i.test(first) && second.match(/,?\s*\bfrom\b[^,;]*$/i)?.[0] || '';
        const head = clause.slice(0, verb.index);
        readClause(`${head}${first}${shared}`, i);
        readClause(`${head}add ${second}${/\bhand\b/i.test(second) ? '' : ' to your hand'}`, i);
        return;
      }
      // "Special Summon it": what "it" is comes earlier, in the same clause ("reveal 1 "X" ..., and add it")
      // or in the previous one ("Target 1 ... in your GY; Special Summon it").
      if (/^\s*(?:it|them|that (?:target|card|monster)s?|those (?:targets|cards|monsters))\b/i.test(object.replace(/^\S+(?:\s+summons?)?/i, ''))) {
        const head = clause.slice(0, verb.index);
        if (/"§\d+§"|\bmonsters?\b|\bspells?\b|\btraps?\b/i.test(head)) object = head;
        else if (/\b(?:target(?:ing|s)?|reveal|select|choose)\s+(?:up to\s+)?(?:\d+|a|an|one|two|three)\b/i.test(clauses[i - 1] || '')) object = clauses[i - 1];
        else return; // "this card", as in "you can Normal Summon it to have it be treated as an Effect Monster"
      }
      object = resolveMentions(object, clause.slice(0, verb.index));
      // 'except "Y"' and 'non-"Z"' exclude those cards; names of cards on the field are conditions, not targets.
      const excluded = [], ref = /"§(\d+)§"/g;
      object = object.replace(/\b(?:except(?: for)?|other than)\s+(?:"§\d+§"(?:\s*,?\s*(?:or|and)?\s*)?)+/gi, part => { for (const m of part.matchAll(ref)) excluded.push({ name: normalize(names[m[1]]), mode: 'exact' }); return ' '; })
        .replace(/\bnon-"§(\d+)§"/gi, (part, n) => { excluded.push({ name: normalize(names[n]), label: names[n], mode: 'archetype' }); return ' '; })
        .replace(/\bexcept\b[^]*$/i, ' ') // "Special Summon monsters, except FIRE monsters": a restriction
        // A condition after the card is not the card: "Set 1 Normal Spell/Trap from your Deck, or if your opponent controls a monster, ...".
        .replace(/,?\s+(?:or\s+|and\s+)?(?:if|when|while|unless)\b[^]*$/i, ' ')
        // Materials and costs are not the fetched card: ", by banishing Fusion Materials ... that are all Link Monsters", "using ...".
        .replace(/,?\s+(?:by (?:banishing|sending|tributing|shuffling|detaching|returning|using|revealing|placing|destroying)|using|as (?:fusion |synchro |xyz |link )?materials?)\b[^]*$/i, ' ')
        .replace(/\b(?:the same|a (?:higher|lower|different))\s+(?:original\s+)?(?:level|rank|type|attribute|name|atk|def)s?\s+(?:as|than)\b[^,;]*/gi, ' ')
        .replace(/(?:\b(?:a|an|\d+)\s+)?(?:face-up\s+)?"§\d+§"\s+(?:[\w-]+\s+){0,2}?(?:cards?|monsters?)\s+(?:you control|your opponent controls|on the field)\b/gi, ' ');
      // Destroying a card in the Deck sends it to the GY ("Destroy 1 "DoomZ" card in your hand, Deck, or face-up field").
      const destroy = /^destroy/i.test(verb[0]), deckSource = text => destroy ? destroyDeckSource.test(text) : mainDeckSource.test(text);
      const action = /^add/i.test(verb[0]) ? 'add' : /^(?:set|place)/i.test(verb[0]) ? 'set' : /^(?:send|destroy)/i.test(verb[0]) ? 'send' : /^banish/i.test(verb[0]) ? 'banish' : 'summon';
      const summon = action === 'summon' ? verb[0].toLowerCase().split(/\s+/)[0] : '';
      // A later action has its own source. Normal and Tribute Summons always use the hand.
      const selected = /\b(?:excavated|selected|revealed|chosen)\b/i.test(object) && /\b(?:excavate|select|reveal|choose)\b/i.test(clauses[i - 1] || '') && mainDeckSource.test(clauses[i - 1]) ||
        /\bamong (?:them|those cards)\b/i.test(object) && /\bexcavate\b/i.test(clauses[i - 2] || '') && mainDeckSource.test(clauses[i - 2]);
      const fromMain = !opponent && !['normal', 'tribute'].includes(summon) && (deckSource(tail) || deckSource(object) || selected);
      const fromExtra = !opponent && (/^(?:fusion|synchro|xyz|link) summon/i.test(verb[0]) || extraDeckSource.test(tail) || extraDeckSource.test(object));
      // "Reveal 1 Fusion Monster in your Extra Deck and Special Summon, from your hand or Deck, 1 of the Fusion Materials
      // whose name is mentioned on that monster": any monster an Extra Deck monster names as material. The revealed
      // monster may be narrowed ('reveal 1 "HERO" Fusion Monster'); "Synchro Materials" are named by Synchro Monsters.
      // Synchro Overtake names it before the verb: "choose 1 of the Synchro Materials mentioned on it, and add to your hand ... that monster".
      const listedPattern = /\b(?:(Fusion|Synchro|Xyz|Link) )?materials?\b(?:\s+[\w,]+){0,6}?\s+(?:specifically )?(?:listed|mentioned) on (?:it|that (?:card|monster|revealed monster)|the (?:card|monster) you revealed)\b/i;
      const listed = !summonFrame(summon) && (object.match(listedPattern) || /\b(?:that monster|it|them)\b/i.test(tail) &&
        (clause.slice(0, verb.index).match(listedPattern) || /\b(?:choose|reveal)\b/i.test(clauses[i - 1] || '') && clauses[i - 1].match(listedPattern)));
      if (listed) {
        const reveal = `${clauses[i - 1] || ''} ${clause}`.match(/\b(?:reveal|show)\s+((?:1|a|an)\s+.*?\b(?:Fusion|Synchro|Xyz|Link) Monster)\b/i), by = reveal ? fetchPhrase(reveal[1], names) : null;
        const word = listed[1] || by?.frames[0] || 'Fusion', frame = word[0].toUpperCase() + word.slice(1).toLowerCase();
        const base = { refs: [], kinds: ['Monster'], frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], stats: {}, not: [], textHas: [], excluded, action, summon, fromMain, fromExtra, listed: { frame, by } };
        phrases.push(base);
        // Synchro Overtake: "add to your hand or Special Summon that monster".
        if (action === 'add' && /\bSpecial Summon\b/i.test(tail)) phrases.push({ ...base, action: 'summon', summon: 'special' });
        return;
      }
      // One phrase per object ("1 "X" monster and 1 "Y" Spell"), but "Level 7 or 8" stays together.
      const parts = splitObjects(object), sharedMain = fromMain, sharedExtra = fromExtra;
      for (const part of parts) {
        const phrase = fetchPhrase(part.text, names, summonFrame(summon), action !== 'set' || /^set/i.test(verb[0]));
        if (phrase && action === 'summon' && !phrase.kinds && !phrase.refs.some(ref => ref.kinds?.some(kind => kind !== 'Monster')) && !/\bas (?:an? )?(?:Normal|Effect) Monsters?\b/i.test(part.text)) phrase.kinds = ['Monster'];
        // Objects with their own source do not borrow another object's Deck.
        const ownSource = /\bfrom\b|\bin (?:your |the |either |your opponent's )?(?:GY|Graveyard|hand|banishment|(?:Main |Extra )?Monster Zone)\b|\byou control\b/i.test(part.text);
        const fromMain = !opponent && !['normal', 'tribute'].includes(summon) && (ownSource ? deckSource(part.text) : sharedMain);
        const fromExtra = !opponent && (/^(?:fusion|synchro|xyz|link)$/.test(summon) || (ownSource ? extraDeckSource.test(part.text) : sharedExtra));
        // Two monsters with positive Levels totaling N must each be below N.
        const total = object.match(/\b(?:total|combined) Levels (?:exactly )?equal (\d+)\b/i);
        if (phrase && total && parts.length === 2) phrase.stats.level = ['1', String(Number(total[1]) - 1)];
        if (phrase && /\bface-up Extra Deck\b/i.test(part.text)) phrase.extraFaceUp = true;
        if (phrase && /\bignoring (?:its|their|the) Summoning conditions\b/i.test(tail)) phrase.ignores = true;
        // "whose name is mentioned on that card": the card revealed or sent before ("reveal 1 Ritual Spell in your hand, add
        // 1 Ritual Monster ...": Transonic Bird; "send 1 Ritual Spell ... to the GY; add ...": Skull Archfiend of Chaos).
        if (phrase?.mentionedOn === 'card') {
          const that = `${clauses[i - 1] || ''} ${clause.slice(0, verb.index)}`.match(/\b(?:reveal|send|banish|discard|target|choose|select|Tribute)\w*\s+(?:1|a|an|one)\s+(.+?)\s+(?:in|from|on|to|you control)\b(?![^]*\b(?:reveal|send|banish|discard|target|choose|select|Tribute)\w*\s+(?:1|a|an|one)\s)/i);
          phrase.mentionedOn = that && fetchPhrase(that[1], names) || undefined;
        }
        // describeWhere: the object and the rest of the clause, for its source (Describe search: "from your GY"); clause: the masked clause.
        if (phrase) phrases.push(Object.assign(phrase, { excluded, action, summon, fromMain, fromExtra, describeWhere: `${part.text} ${tail}`, clause }, destroy && { destroy }));
        // "take 1 Equip Spell from your Deck and either add it to your hand or send it to the GY": both.
        if (phrase && action === 'add' && /\badd (?:it|them) to your hand or send (?:it|them) to the (?:GY|Graveyard)\b/i.test(clause)) phrases.push({ ...phrase, action: 'send' });
        // "add to your hand, or Special Summon, 1 "Power Patron" monster from your Deck" (Medius the Pure) and "add 1 ... to
        // your hand or Special Summon it": both, so Access and Starters set to Special Summon only still list it (user, 2026-11-04).
        if (phrase && action === 'add' && /\badd to your hand,? or Special Summon\b|\bto your hand,? or Special Summon (?:it|them)\b/i.test(clause)) phrases.push({ ...phrase, action: 'summon', summon: 'special', kinds: phrase.kinds || ['Monster'] });
      }
    }
  }
  // Frames only limit monsters, and a Spell/Trap property only its own card type ("Quick-Play Spell or Trap").
  function fitsKind(card, { kinds = null, frames = [], properties = [], tuner = false, abilities = [], types = [] }) {
    if (kinds && !kinds.includes(card.card_type)) return false;
    if (types.length && (card.card_type !== 'Monster' || !types.includes(card.type))) return false;
    const monster = card.card_type === 'Monster';
    if (frames.length && (monster ? !frames.some(frame => frame === 'Pendulum' ? !!card.pendulum : frame === 'Effect' ? effectMonster(card) : frame === 'Normal' ? String(card.monster_color) === 'Normal' : String(card.monster_color).includes(frame)) : !kinds?.some(kind => kind !== 'Monster'))) return false;
    const own = properties.filter(property => property.startsWith(card.card_type + ':'));
    if (own.length ? !own.includes(`${card.card_type}:${card.type}`) : properties.length && !kinds?.includes(card.card_type)) return false;
    if (abilities.length && !(monster && abilities.every(ability => ability === 'Flip' ? !!Number(card.flip) || String(card.ability).includes('Flip') : String(card.ability).includes(ability)))) return false;
    return !tuner || monster && String(card.ability).includes('Tuner');
  }
  // How directly a phrase fetches the card: 0 names it, 1 by its archetype, 2 as a card that mentions a
  // name, 3 by Type, Attribute, frame or stats only; Infinity when it does not fit.
  let ritualDeckIndex = null;
  function* ritualDeckTask(cards) {
    if (ritualDeckIndex?.cards === cards && ritualDeckIndex.size === cards.length) return;
    const list = [];
    for (const card of cards) {
      yield* fetchCheckpoint();
      if (!card.rush && card.card_type === 'Spell' && card.type === 'Ritual')
        for (const phrase of fetchClauses(card)) if (phrase.action === 'summon' && phrase.summon === 'ritual' && phrase.fromMain && !phrase.copiedRitual) list.push({ card, phrase });
    }
    ritualDeckIndex = { cards, size: cards.length, list };
  }
  function ritualDeckEffects() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (ritualDeckIndex?.cards !== cards || ritualDeckIndex.size !== cards.length) labDrain(ritualDeckTask(cards));
    return ritualDeckIndex.list;
  }
  const ANY_RANK = 3.5;
  function fetchRank(card, phrase, anySource = false) {
    // Printed case distinguishes embedded archetypes: "roid" / "LV", but "HERO" is not "Heroic".
    // A Summon Lab "Any …" stand-in (labAny) is an unnamed monster: it has the properties it was picked for, but
    // no name or text of its own, so only its slot's archetype can meet a name-based requirement (user, 2026-11-07,
    // after Any DARK + Any Effect listed Fusions that need "Fallen of Albaz").
    const unnamed = card.labAny;
    if (unnamed && (phrase.listed || phrase.mentionedOn?.refs || phrase.numberRange || phrase.textHas?.length || phrase.copiedRitual)) return Infinity;
    const text = indexedText(card), named = ref => {
      if (unnamed) return labAnyArchetype(unnamed, ref);
      const identities = anySource ? text.name : phrase.fromMain ? namesAt(card, 'deck') : phrase.fromExtra ? namesAt(card, 'extra') : phrase.places?.length ? [...new Set(phrase.places.flatMap(place => namesAt(card, place)))] : text.name;
      if (ref.mode === 'exact') return identities.includes(ref.name);
      if (ref.nameMatch === 'includes' || EMBEDDED_ARCHETYPES.has(ref.name)) return identities.some(name => name.includes(ref.name));
      const printed = !!ref.label && String(card.name).includes(ref.label);
      if (ref.label && /[A-Z]/.test(ref.label) && !/[a-z]/.test(ref.label)) return printed || identities.slice(1).some(name => namePart(name, ref.name));
      return printed || identities.some(name => namePart(name, ref.name));
    };
    if (phrase.excluded?.some(named)) return Infinity;
    if (phrase.copiedRitual) return ritualDeckEffects().some(entry => fetchRank(entry.card, phrase.copiedRitual) < Infinity && summonAllowed(card, entry.phrase, entry.card, 'access') && fetchRank(card, entry.phrase) < Infinity) ? 2 : Infinity;
    if (phrase.alternatives) return Math.min(Infinity, ...phrase.alternatives.map(part => fetchRank(card, part, anySource)));
    if (phrase.listed) return listedBy(card).some(other => String(other.monster_color).includes(phrase.listed.frame) && (!phrase.listed.by || fetchRank(other, phrase.listed.by) < Infinity)) ? 2 : Infinity;
    let rank = phrase.any ? ANY_RANK : 3;
    if (phrase.refs.length) {
      rank = Math.min(...phrase.refs.map(ref => ref.mode === 'exact' ? (named(ref) ? 0 : Infinity) :
        unnamed && (ref.mode === 'mention' || ref.mode === 'member') ? Infinity : ref.mode === 'mention' ? (text.effect.some(s => s.includes(`"${ref.name}"`)) ? 2 : Infinity) : ref.mode === 'member' ? (quotesMember(card, ref) ? 2 : Infinity) : named(ref) && fitsKind(card, ref) ? 1 : Infinity));
      if (rank === Infinity) return Infinity;
    }
    if (!fitsKind(card, phrase)) return Infinity;
    if (phrase.mentionedOn?.refs) {
      if (!quotedBy(card, phrase.fromMain ? namesAt(card, 'deck') : text.name).some(other => fetchRank(other, phrase.mentionedOn, true) < Infinity)) return Infinity;
      rank = Math.min(rank, 2);
    }
    if (phrase.scaleParity && phrase.scaleParity !== 'any' && Number(card.scale) % 2 !== (phrase.scaleParity === 'odd' ? 1 : 0)) return Infinity;
    if (phrase.deck === 'main' && extraDeckMonster(card) || phrase.deck === 'extra' && !extraDeckMonster(card) && !card.pendulum || phrase.deck === 'face-up extra' && !card.pendulum) return Infinity;
    if (phrase.normal && (phrase.normal === 'no') !== summonRule(card).noNormal) return Infinity;
    const monster = card.card_type === 'Monster';
    if (phrase.attributes.length && !(monster && phrase.attributes.includes(card.attribute))) return Infinity;
    if (phrase.types.length && !(monster && phrase.types.includes(card.type))) return Infinity;
    const color = String(card.monster_color), xyz = monster && color.includes('Xyz'), link = monster && color.includes('Link');
    if (phrase.needs === 'level' && (!monster || xyz || link) || phrase.needs === 'rank' && !xyz || phrase.needs === 'link' && !link) return Infinity;
    if (phrase.scaleAlternatives) {
      const bounds = phrase.scaleAlternatives[link ? 'link' : xyz ? 'rank' : 'level'];
      if (!monster || !bounds || !inRange(card.level, ...bounds)) return Infinity;
    }
    if (phrase.numberRange) {
      const { low, high, prefix } = phrase.numberRange, own = normalize(card.name), at = prefix ? own.indexOf(normalize(prefix)) : 0;
      const number = at < 0 ? null : own.slice(at + prefix.length).match(/\d+/);
      if (!number || Number(number[0]) < low || Number(number[0]) > high) return Infinity;
    }
    if (phrase.statAlternatives && (!monster || link || !phrase.statAlternatives.some(stats => Object.entries(stats).every(([key, bounds]) => inRange(card[key], ...bounds))))) return Infinity;
    for (const [key, [low, high]] of Object.entries(phrase.stats)) {
      if (!monster || key === 'level' && (xyz || link) || key === 'rank' && !xyz || key === 'link' && !link || key === 'def' && link) return Infinity;
      if (!inRange(card[key === 'rank' || key === 'link' ? 'level' : key], low, high)) return Infinity;
    }
    for (const [key, values] of Object.entries(phrase.values || {})) if (!values.includes(String(card[key === 'rank' || key === 'link' ? 'level' : key]))) return Infinity;
    if (phrase.relation) {
      const atk = statValue(card.atk), def = statValue(card.def);
      if (!monster || link || atk === null || def === null || (phrase.relation === 'eq') !== (atk === def)) return Infinity;
    }
    if (phrase.textHas?.includes('coin') && !text.effect.some(s => /\btoss(?:es)? a coin|\bcoin toss/.test(s))) return Infinity;
    if (phrase.textHas?.includes('die') && !text.effect.some(s => /\broll(?:s)? a (?:six-sided )?die|\bdie roll|\bdice\b/.test(s))) return Infinity;
    for (const need of phrase.textHas || []) if (need.startsWith('counter:') && !text.effect.some(s => s.includes(need.slice(8) + ' counter'))) return Infinity;
    if (phrase.not?.length) {
      const kinds = phrase.kinds || phrase.refs.flatMap(ref => ref.kinds || []);
      if (!monster && !kinds.some(kind => kind !== 'Monster')) return Infinity;
      const own = [card.attribute, card.type, card.monster_color, ...FRAMES.filter(frame => fitsKind(card, { kinds: null, frames: [frame], properties: [], tuner: false })), ...['Tuner', ...ABILITIES].filter(ability => String(card.ability).includes(ability) || ability === 'Flip' && Number(card.flip))];
      if (own.some(word => word && (phrase.not.includes(String(word).toLowerCase()) || phrase.not.includes(String(word).toLowerCase() + 's')))) return Infinity;
    }
    return rank;
  }
  // Reverse search. "access": cards that add it from its Deck to the hand, or Special Summon or Set it
  // from there: the Extra Deck for Fusion, Synchro, Xyz and Link Monsters (Pendulum ones too), the Main
  // Deck for every other card, Normal and Effect Pendulums included. "synergy": the access cards, every
  // add, Summon, Set or send from anywhere, the cards that name it or its archetype, and the cards it
  // names or fetches itself. Same ranks; the card's own copies are left out of the extra synergy parts.
  const extraDeckMonster = card => card.card_type === 'Monster' && /Fusion|Synchro|Xyz|Link/.test(String(card.monster_color));
  // What Access counts (⚙ in the search panel, remembered in this browser): from the card's Deck, adding it
  // to the hand, Special Summoning it, Setting it, sending it to the GY and, if chosen, banishing it.
  // Within a tier, searches and summons come before sends to the GY, and those before banishes.
  // Extra Deck monsters have their own choice: they cannot be searched, and Special Summoning one from the
  // Extra Deck depends on the game, so by default their Access is Setting / placing, sending and banishing.
  const ACCESS_ACTIONS = [['add', 'Search'], ['summon', 'Special Summon'], ['set', 'Set / place'], ['send', 'Send to GY'], ['banish', 'Banish']];
  const ACCESS_DEFAULT = { main: ['add', 'summon', 'set', 'send'], extra: ['set', 'send', 'banish'] };
  const ACCESS_KEY = { main: 'dbetter-access-actions', extra: 'dbetter-access-actions-extra' }, ACTION_WEIGHT = { send: 0.2, banish: 0.4 };
  const accessAction = action => ACCESS_ACTIONS.some(([key]) => key === action);
  const accessActions = {};
  for (const deck of ['main', 'extra']) {
    accessActions[deck] = new Set(ACCESS_DEFAULT[deck]);
    try { const saved = JSON.parse(localStorage.getItem(ACCESS_KEY[deck]) || 'null'); if (Array.isArray(saved)) accessActions[deck] = new Set(saved.filter(accessAction)); } catch {}
  }
  function setAccessActions(list, deck = 'main') {
    accessActions[deck] = new Set(list.filter(accessAction));
    try { localStorage.setItem(ACCESS_KEY[deck], JSON.stringify([...accessActions[deck]])); } catch {}
  }
  const actionRank = (rank, phrase) => rank + (ACTION_WEIGHT[phrase.action] || 0);
  function relatedRank(card, target, mode = 'access', actions = null) {
    if (!target) return Infinity;
    const synergy = mode === 'synergy', extra = extraDeckMonster(target);
    actions ||= accessActions[extra ? 'extra' : 'main'];
    const phrases = (indexedText(card).fetch ||= fetchClauses(card)).filter(phrase => synergy || actions.has(phrase.action) && (extra ? phrase.fromExtra : phrase.fromMain));
    let rank = Math.min(Infinity, ...phrases.filter(phrase => summonAllowed(target, phrase, card, mode) && (synergy || accessUsable(target, phrase))).map(phrase => actionRank(fetchRank(target, phrase, synergy), phrase)));
    if (synergy && rank > 0 && card.name !== target.name)
      rank = Math.min(rank, referenceRank(card, target), ...(indexedText(target).fetch ||= fetchClauses(target)).filter(phrase => summonAllowed(card, phrase, target, mode)).map(phrase => actionRank(fetchRank(card, phrase, true), phrase)));
    return rank;
  }
  // Names quoted in a card's text, without its own name and "treated as" names.
  const quotedNames = card => { const own = indexedText(card).name; return [...quoteText(card.effect + '\n' + card.pendulum_effect).matchAll(/"([^"\n]{2,80})"/g)].map(m => normalize(m[1])).filter(name => !own.includes(name)); };
  // 0: the card names it, or it names the card; 1: the card names its archetype or a name it is treated as.
  function referenceRank(card, target) {
    const own = indexedText(card), other = indexedText(target);
    const quoted = own.quoted ||= quotedNames(card), named = other.quoted ||= quotedNames(target);
    if (quoted.includes(other.name[0]) || named.includes(own.name[0])) return 0;
    const archetypes = other.archetypes ||= [...archetypesOf(target).map(normalize), ...other.name.slice(1)];
    return quoted.some(name => archetypes.includes(name)) ? 1 : Infinity;
  }
  const fetches = (card, target, mode = 'access') => relatedRank(card, target, mode) < Infinity;
  // Only an archetype the "Any" slot itself names guarantees a name: "Springans" meets 1 "Springans" monster, never "Fallen of Albaz".
  const labAnyArchetype = (spec, ref) => ref.mode !== 'exact' && !!spec.archetype && namePart(normalize(spec.archetype), ref.name);
  const fitsPhrase = (card, phrase) => fetchRank(card, phrase) < Infinity;
  // Describe search (user, 2026-10-31): a search in plain words, read into what the card is and what its effects do:
  // "revive fire monster", "level 4 tuner", "spellcasters that can search", "hand traps", "negate spell", "-fire".
  // Words after an effect verb say what the effect acts on ("revive fire monster": it revives a FIRE monster); the
  // other words say what the card is ("fire monster that revives"). Each part read is a chip; each result keeps the
  // clause that matched, for the card overview. An effect whose object is not narrowed ("Special Summon 1 monster from
  // your GY") fits too, after the ones that name it. Read from the card texts, like Access; not rules-complete.
  // action: an add / Special Summon / Set that Access's reader takes (fetchClauses); verb: read here (describeActions);
  // category: an Effect filter category; test: a pattern on the card text. intransitive: the words after it are the card.
  const removalVerbs = ['destroy', 'banish', 'return', 'send', 'tribute'];
  const reflectTest = kind => {
    const K = kind === 'battle' ? 'battle ' : kind === 'effect' ? '(?:effect )' : '(?:(?:battle|effect) )?', k = kind === 'effect' ? '(?:effect )?' : K;
    return new RegExp([
      `\\byour opponent (?:also )?takes (?:any |all |twice |double )?(?:the |that )?${K}damage(?: [^.;]*?)? you would (?:have taken|take)\\b`,
      `\\byour opponent takes the ${kind === 'battle' ? 'battle ' : 'effect '}damage from that card\\b`, `\\b${K}damage you took from this battle is also inflicted\\b`,
      `\\binstead of you, your opponent takes (?:the |any )?${K}damage\\b`,
      `\\b(?:any|all|the(?: next)?) ${K}damage you (?:would take|take|would have taken)[^.;]*?(?:is |are )?(?:also )?inflict(?:s|ed)?\\b[^.;]*\\byour opponent\\b`,
      `\\b${K}damage you take [^.;]*\\bequal effect damage to your opponent\\b`,
      `\\bif you take ${K}damage [^.]*\\byour opponent takes\\b`,
      ...(kind === 'battle' ? [] : [`\\binflict(?:s)? damage to you[^.]*: your opponent takes (?:the|that) damage\\b`, `\\btake damage from [^.:]*effect[^.]*\\binflict (?:the same amount of|damage) [^.]*opponent`, `\\beffect: inflict double the damage you took\\b`, `effect damage: inflict damage to your opponent equal to the damage you took`]),
      // "If you take battle damage …: Inflict damage to your opponent equal to …", "the same amount of damage".
      `\\b(?:if|when|each time) you (?:take|took) (?:battle or effect |${kind ? k : '(?:battle |effect )?'})damage\\b[^.]*\\binflict (?:(?:the same amount of|double the) )?damage (?:to your opponent )?(?:equal to the (?:amount of )?(?:(?:battle|effect) )?damage you took|to your opponent|equal to the amount)`,
    ].join('|'));
  };
  const REFLECT_BOTH = reflectTest(''), REFLECT_BATTLE = reflectTest('battle'), REFLECT_EFFECT = reflectTest('effect');
  const REFLECT_WORDS = what => [...new Set(['reflect', 'reflects', 'reflecting', 'redirect', 'redirects', 'send back', 'sends back', 'return', 'returns', 'deflect', 'deflects'].flatMap(v => ['', 'the ', 'any ', 'all ', 'all the ', 'your '].flatMap(w => [`${v} ${w}${what}`, `${v} ${w}${what}s`])).concat(
    [`${what} reflection`, `${what} reflect`, `${what} reflector`, `${what} redirect`, `${what} redirection`, `reflected ${what}`, `opponent takes ${what} instead`, `opponent takes the ${what} instead`, `opponent takes your ${what}`, `opponent takes the ${what}`, `opponent takes my ${what}`, `opponent takes ${what} instead of you`, `opponent takes the ${what} instead of you`, `opponent takes ${what} instead of me`, `your opponent takes the ${what} instead of you`, `your opponent takes ${what} instead`, `your opponent takes the ${what} instead`, `inflict ${what} you would take to your opponent`, `inflict ${what} taken to your opponent`],
    what === 'damage' ? ['reflect', 'reflects', 'reflector', 'reflect dmg', 'reflects dmg', 'damages reflection', 'opponent takes it instead', 'opponent takes them instead', 'opponent takes it instead of you', 'opponent takes them instead of you', 'opponent takes battle or effect damage instead'] : []))];
  const DESCRIBE_CONCEPTS = [
    { key: 'search', label: 'Searches', words: ['search', 'searcher', 'tutor', 'add from deck'], action: 'add', from: 'deck' },
    { key: 'recycle', label: 'Adds back', words: ['recycle', 'recursion', 'salvage', 'add from gy'], action: 'add', from: 'gy' },
    { key: 'add', label: 'Adds to the hand', words: ['add', 'add to hand'], action: 'add' },
    { key: 'revive', label: 'Revives', words: ['revive', 'reborn', 'reanimate', 'resurrect', 'revival', 'reanimation', 'summon from gy', 'special summon from gy'], action: 'summon', from: 'gy' },
    { key: 'summon', label: 'Special Summons', words: ['special summon', 'summon', 'ss'], action: 'summon' },
    { key: 'set', label: 'Sets', words: ['set'], action: 'set' },
    { key: 'mill', label: 'Mills', words: ['mill', 'dump', 'foolish'], verb: 'send', from: 'deck' },
    { key: 'send', label: 'Sends to the GY', words: ['send', 'send to gy', 'send to graveyard'], verb: 'send' },
    { key: 'banish', label: 'Banishes', words: ['banish', 'remove', 'exile'], verb: 'banish' },
    { key: 'destroy', label: 'Destroys', words: ['destroy', 'pop', 'destruction'], verb: 'destroy' },
    // Tributing (user, 2026-11-11): the opponent's monsters (Kaiju, Lava Golem) or your own as a cost; whose it is decides.
    { key: 'tribute', label: 'Tributes', words: ['tribute', 'tributing', 'sacrifice', 'sac', 'tribute off'], verb: 'tribute' },
    // Removal and board wipes (players' words): any way off the opponent's field (destroy, banish, bounce, spin, send, Tribute);
    // a board wipe takes all cards of a kind, from either field unless the query says whose.
    { key: 'removal', label: 'Removes the opponent’s cards', words: ['removal', 'remover', 'board removal', 'field removal'], verbs: removalVerbs, owner: 'opponent', field: true },
    // Players' words (user, 2026-11-18). Count, kind and means refer to the removed object of one action.
    { key: 'spot', label: 'Removes one opponent card', words: ['spot removal', 'spot remover', 'single removal', 'single target removal', '1 for 1 removal', 'one for one removal'], verbs: removalVerbs, field: true, owner: 'opponent' },
    { key: 'backrow', label: 'Removes the opponent’s Spells/Traps', words: ['backrow removal', 'backrow remover', 'backrow hate', 'backrow destruction', 'spell trap removal', 'spells traps removal', 's/t removal'], verbs: removalVerbs, field: true, owner: 'opponent' },
    { key: 'nondestroy', label: 'Removes without destroying', words: ['non destruction removal', 'nondestruction removal', 'non destructive removal', 'nondestructive removal', "removal that doesn't destroy", 'removal that does not destroy', 'removal that doesnt destroy'], verbs: ['banish', 'return', 'send', 'tribute', 'control'], field: true, owner: 'opponent' },
    { key: 'monsternegate', label: 'Negates monster effects', words: ['monster negate', 'monster negation', 'monster negater', 'monster negator', 'monster effect negate', 'monster effect negation', 'imperm'], verbs: ['negate', 'negateMonster'], intransitive: true },
    { key: 'summonnegate', label: 'Negates a Summon', words: ['summon negate', 'summon negation', 'summon negater', 'summon negator', 'negate summon', 'negates summon', 'solemn'], verb: 'negateSummon', intransitive: true },
    { key: 'gyhate', label: 'GY hate', words: ['gy hate', 'graveyard hate', 'grave hate', 'gy disruption', 'graveyard disruption', 'anti gy', 'gy removal', 'graveyard removal'], verbs: ['banish', 'gyReturn', 'return', 'gyNegate', 'gyReplacement'], owner: 'opponent', intransitive: true },
    { key: 'wipe', label: 'Clears the field', words: ['board wipe', 'boardwipe', 'board wiper', 'field wipe', 'wipe', 'nuke', 'board nuke', 'mass removal', 'sweeper', 'board clear', 'clear the board', 'clear the field', 'field clear'], verbs: ['destroy', 'banish', 'return', 'send'], all: true, field: true, owner: 'opponent' },
    // Players' words (user, 2026-11-18). A "kaiju" is any monster whose own Summon Tributes the opponent's monster(s): the Kaiju
    // cards, Lava Golem, Volcanic Queen, The Great Gallant Bandit, Thestalos the Shadowfire Monarch (describeKaiju); the word
    // stays the "Kaiju" archetype after a verb, beside other words of the card or with a minus ("search kaiju", "kaiju spell").
    // A board breaker dismantles the opponent's board with no set-up of its own, one card or all (user: Raigeki, Dark Hole, Evenly
    // Matched, Lightning Storm, Cosmic Cyclone, Gordian Slicer, Ultimate Slayer, kaijus); read in conceptHit.
    { key: 'kaiju', label: 'Kaiju: Tributes the opponent’s monster to Summon itself', words: ['kaiju', 'kaiju like', 'kaiju style'], archetypeWord: 'kaiju', intransitive: true },
    { key: 'breaker', label: 'Board breaker', words: ['board breaker', 'boardbreaker', 'board break', 'board breaking', 'break the board', 'break boards', 'break a board', 'field breaker'], intransitive: true },
    { key: 'omni', label: 'Negates any card or effect', words: ['omni negate', 'omninegate', 'omni negation', 'omni', 'omni negater'], verb: 'negate', any: true, intransitive: true },
    { key: 'negate', label: 'Negates', words: ['negate', 'negation', 'negater', 'negator'], verb: 'negate' },
    { key: 'bounce', label: 'Returns to the hand', words: ['bounce', 'return to hand'], verb: 'return', to: 'hand' },
    // "return" on its own (user, 2026-11-12: "return cards on the whole field to hand"): where to is said later ("to hand", "to the deck").
    { key: 'return', label: 'Returns', words: ['return', 'send back', 'put back'], verb: 'return' },
    { key: 'spin', label: 'Shuffles into the Deck', words: ['spin', 'shuffle', 'return to deck', 'shuffle into deck'], verb: 'return', to: 'deck' },
    { key: 'handrip', label: 'Discards the opponent’s hand', words: ['hand rip', 'handrip', 'hand destruction', 'hand disruption'], verb: 'discard', owner: 'opponent' },
    { key: 'discard', label: 'Discards', words: ['discard'], verb: 'discard' },
    { key: 'control', label: 'Takes control', words: ['steal', 'take control', 'control change', 'change control', 'gain control'], verb: 'control' },
    { key: 'draw', label: 'Draws', words: ['draw', 'draw power'], verb: 'draw', intransitive: true, owner: 'own' },
    { key: 'handtrap', label: 'Hand trap', words: ['hand trap', 'handtrap'], category: 'handtrap', mark: /\b(?:discard|reveal|banish|send) this card\b|\bspecial summon this card \(?from your hand|\bactivate this card from your hand/, intransitive: true },
    { key: 'floodgate', label: 'Floodgate', words: ['floodgate', 'lock', 'stun'], category: 'floodgate', mark: /\bcannot\b|\bcan't\b|\bcan only\b|\bmust (?:first )?set\b|\bneither player can\b|\bnegat|\bbanished instead\b/, intransitive: true },
    { key: 'burn', label: 'Burn', words: ['burn', 'burn damage', 'inflict damage', 'effect damage'], category: 'burn', mark: /\binflicts?\b|\b(?:takes|loses) \d+/, intransitive: true },
    // Damage sent back (user, 2026-11-25: "a monster that reflects the damages", "your opponent takes them instead of you"): the
    // opponent takes what you would have taken, or as much as you took. Not damage of the card's own making (Ring of Destruction).
    { key: 'reflect', label: 'Reflects damage', words: REFLECT_WORDS('damage'), test: REFLECT_BOTH, intransitive: true },
    { key: 'reflectbattle', label: 'Reflects battle damage', words: REFLECT_WORDS('battle damage'), test: REFLECT_BATTLE, intransitive: true },
    { key: 'reflecteffect', label: 'Reflects effect damage', words: REFLECT_WORDS('effect damage'), test: REFLECT_EFFECT, intransitive: true },
    { key: 'gain', label: 'Gains LP', words: ['lp gain', 'gain lp', 'heal', 'life gain', 'lifegain', 'gain life points', 'recover lp'], category: 'gain', mark: /\bgains?\b/, intransitive: true },
    { key: 'token', label: 'Makes Tokens', words: ['token', 'token maker'], category: 'token', mark: /\btokens?\b/, intransitive: true },
    { key: 'equip', label: 'Equips', words: ['equip', 'equips'], category: 'equip', mark: /\bequip/, intransitive: true },
    { key: 'quick', label: 'Quick Effect', words: ['quick effect', 'quick'], test: /\bquick effect\b/, intransitive: true },
    { key: 'protect', label: 'Protection', words: ['protection', 'protect', 'indestructible', 'unaffected', 'untargetable', 'cannot be destroyed', 'cannot be targeted', 'immune', "can't be destroyed", 'cant be destroyed', "can't be targeted", 'cant be targeted', 'not targetable'], test: /\bcannot be (?:destroyed|targeted)\b|\bunaffected by\b|\bcannot target (?:this card|it)\b/, intransitive: true },
    { key: 'extender', label: 'Special Summons itself', words: ['extender', 'summons itself', 'self summon', 'special summons itself', 'summon itself', 'special summon itself', 'special summon itself from hand', 'special summons itself from hand', 'summons itself from hand'], test: /\bspecial summon this card\b(?:[^.;:]*?\bfrom (?:your |the )?hand\b| \(from your hand\))|\bspecial summon this card\b[^.;:]*?\bin (?:your )?hand\b/, intransitive: true },
    { key: 'selfrevive', label: 'Revives itself', words: ['revives itself', 'self revive', 'self revival', 'revive itself', 'comes back', 'recursive'], test: /\bspecial summon this card\b[^.;:]*?\bfrom (?:your |the )?(?:hand or )?gy\b|\bthis card is in (?:your |the )?gy\b[^.]*?\bspecial summon this card\b/, intransitive: true },
    { key: 'piercing', label: 'Piercing damage', words: ['piercing', 'pierce', 'piercing damage'], test: /\bpiercing (?:battle )?damage\b/, intransitive: true },
    { key: 'direct', label: 'Attacks directly', words: ['direct attack', 'attack directly', 'direct attacker', 'attacks directly'], test: /\bcan attack (?:your opponent )?directly\b/, intransitive: true },
    { key: 'multiattack', label: 'Attacks more than once', words: ['attack twice', 'attacks twice', 'second attack', 'double attack', 'extra attack', 'extra attacks', 'multiple attacks', 'attack multiple times', 'multi attack', 'multiattack', 'attack all', 'attacks all', 'attack all monsters', 'attack three times', 'attack 3 times'], test: /\b(?:can|to) attack (?:twice|three times|up to (?:2|3|two|three) times|all monsters your opponent controls)\b|\bmake (?:a second|a third|up to (?:2|3|two|three)) attacks?\b|\bcan make (?:2|3|two|three) attacks\b/, intransitive: true },
  ];
  // Ongoing locks, not protection or a response window (Anti-Spell Fragrance, Skill Drain).
  function describeFloodgate(text) {
    return text.split(/[.\n]+/).find((line, i, lines) => {
      if (/(?:cannot|neither player can) activate[^.;]*when[^.;]*summon/.test(line) || /^\s*these effects last until the end of the damage step/.test(lines[i + 1] || '')) return false;
      if (/in response|damage step|damage calculation|during that battle phase|neither player can activate (?:its|their) (?:pendulum )?effects|those summoned monsters|cannot activate[^.;]*when[^.;]*summon|when [^:;]*(?:is (?:ritual|fusion|pendulum) summoned|declare[^:;]*attacks?)|that summoned monster|special summon\b[^.;]*(?:effects are negated|have their effects negated)|effects of[^.;]*destroyed by|you (?:currently )?control[^.;]*(?:unaffected|cannot be destroyed)[^.;]*effects are negated|unaffected[^.;]*their effects are negated/.test(line)) return false;
      return /\b(?:neither player can|(?:your opponent|each player|players|both players) cannot|monsters (?:your opponent controls|on the field) cannot) (?:special summon|normal summon|summon|activate|add|set|declare|conduct|attack|draw|tribute|be used)\b|\b(?:each player|neither player|your opponent|players) can only (?:control|activate|summon|special summon|attack)\b|\b(?:players|each player|both players|your opponent) must (?:first )?set\b|\b(?:(?:any|all|each) (?:cards?|monsters?)|(?:spells? and traps?|cards?|monsters?) sent)[^.;]*\b(?:is|are) banished instead\b|\bnegate (?:the )?effects of all\b|\b(?:effects of (?:all |face-up )?[^.;:]*|(?:all |face-up )?(?:monsters|spells|traps)[^.;:]*) (?:are|have their effects) negated\b/.test(line);
    }) || '';
  }
  // A monster's own Summon procedure that Tributes the opponent's monster(s) ("Special Summon this card … to your opponent's field
  // … by Tributing 1 monster they control", "You can Tribute 1 … monster on your opponent's side of the field to Special Summon this
  // card", "Tribute Summon this card face-up by Tributing monsters in your hand and/or your opponent's field", Ra's "3 Tributes from
  // either side of the field"). Not an effect that Tributes after the Summon (Witchcrafter Marka) or lets other monsters do it.
  const KAIJU_OPPONENT = /\b(?:they control|your opponent (?:currently )?controls|your opponent's (?:field|side|monster)|opponent's monsters?|either (?:side|field))\b/;
  function describeKaiju(card) {
    if (card.card_type !== 'Monster') return '';
    const text = normalize(card.effect || '');
    for (const sentence of text.split(/(?<=[.])\s+|\n+/)) {
      const own = /\b(?:special|tribute|normal) summon this card\b|\bmust (?:first )?be (?:either fusion summoned, or )?(?:special )?summoned\b|\bcannot be special summoned except\b|\bto normal summon\b/.test(sentence);
      const by = sentence.match(/\bby tributing\b(?! this card)([^.;:,]{0,90})/), to = sentence.match(/\btribute\b([^.;:,]{0,90}?)\bto (?:special |tribute |normal )?summon this card\b/);
      if (own && (by && KAIJU_OPPONENT.test(by[1]) || to && KAIJU_OPPONENT.test(to[1])) || /\brequires \d+ tributes from either side of the field\b/.test(sentence)) return sentence.trim();
    }
    return '';
  }
  // Board breakers besides kaijus and board wipes: mass negation, several of the opponent's cards at once, the opponent made to
  // remove their own (Evenly Matched), Tributing every monster (Nibiru), the opponent's monsters as material (Super Polymerization).
  const DESCRIBE_BREAKS = [
    /\bnegate the effects of (?:all )?(?:face-up )?(?:cards|monsters)\b[^.;:]*?\b(?:your opponent (?:currently )?controls|on the field)\b/,
    /\b(?:cards?|monsters?) your opponent (?:currently )?controls\b[^.;]*?\btheir effects are negated\b/,
    /\b(?:up to (?:2|3|4|5|two|three|four|five)|any number of) (?:face-up |face-down |set |other )?(?:cards?|monsters?|spells?(?:\/traps?| and traps?)?|traps?)\b(?!\s+counters?)(?: [^.;:]{0,40}?)? (?:your opponent controls|they control|on the field|on your opponent's field)\b[^.;]{0,40};\s*(?:and )?(?:destroy|banish|return|shuffle|send|tribute)\b/,
    /\b(?:make )?your opponent (?:must )?(?:banish|send|shuffle|return|destroy|tribute)\b[^.;]*?\b(?:from their field|cards they control|monsters they control)\b/,
    /\btribute (?:all|as many)\b[^.;]*?\bmonsters? (?:on the field|your opponent controls)\b/,
    // Targets on the field removed later in the sentence (Gordian Slicer: "…, then return those targeted cards to the hand").
    /\btarget (?:up to \d+ |any number of |\d+ )(?:face-up |face-down |set )?(?:cards?|monsters?|spells?(?:\/traps?)?)\b[^.;:]{0,40}?\b(?:on the field|your opponent controls)\b[^.]{0,160}?\b(?:destroy|banish|return|shuffle) (?:those|them|that|it)\b/,
    /\b(?:fusion|synchro|xyz|link) summon\b[^.]*?\busing (?:monsters?|cards?) (?:from either field|on either field|you and your opponent control|your opponent controls)\b|\buse (?:1 |a |up to \d+ )?monsters? your opponent controls as (?:fusion |synchro |xyz |link )?materials?\b/,
  ];
  // Where this action's object comes from; top-of-Deck wording belongs only to Describe (Card Trooper).
  const DESCRIBE_SOURCES = {
    deck: text => mainDeckSource.test(text) || /\bin (?:your|the|their) (?:main )?deck\b|\bfrom (?:the )?top of (?:your|the|their|your opponent's) deck\b|\b(?:top|bottom)\s+(?:\w+\s+)?cards?\s+of\s+your opponent's\s+deck\b/i.test(text),
    extra: text => extraDeckSource.test(text),
    gy: text => /\b(?:from|in) (?:your |the |their |either player's |either |your opponent's |its owner's )?(?:(?:hand|deck|field|banishment|main deck)\s*,?\s*(?:or |and |and\/or )?)*(?:gy|graveyard)s?\b/i.test(text),
    hand: text => /\bfrom (?:your |the |their |either player's |your opponent's )?(?:(?:deck|gy|graveyard|field)\s*,?\s*(?:or |and |and\/or )?)*hand\b|\bin (?:your|their|the|your opponent's|the opponent's) hand\b/i.test(text),
    banished: text => /\bbanished\b|\bbanishment\b/i.test(text),
    field: text => /\bon (?:the|your|their) field\b|\byou control\b|\byour opponent controls\b|\bface-up\b|\bset (?:spell|trap|card)|\b(?:spell [&/] trap|monster|pendulum) zone/i.test(text),
  };
  const DESCRIBE_SOURCE_LABELS = { deck: 'from the Deck', extra: 'from the Extra Deck', gy: 'from the GY', hand: 'from the hand', banished: 'banished', field: 'on the field' };
  // "Tribute" but not "Tribute Summon"; the -ing forms only after "by" (a procedure or cost: "by Tributing 1 monster they control").
  const DESCRIBE_VERBS = /\b(special summon|ritual summon|fusion summon|synchro summon|xyz summon|link summon|send|banish|destroy|negate|return|shuffle|place|discard|take control|gain control|switch(?:es)? control|draw|add|set|tribute(?!\s+summon)|tributing|banishing|sending|discarding|returning|shuffling)(?:s|es)?\b/gi;
  const DESCRIBE_ING = { tributing: 'tribute', banishing: 'banish', sending: 'send', discarding: 'discard', returning: 'return', shuffling: 'shuffle' };
  // Whose card an action acts on: 'own', 'opponent' or 'either' (both fields, either GY, "1 monster" with no side), from its object
  // and who does it ("your opponent discards", "make your opponent Tribute"). Tributes and adds are yours unless said; control is theirs.
  function describeOwner(verb, object, before, clause) {
    const text = ` ${object} `.replace(/\b(?:to|into|on (?:the )?(?:top|bottom) of)\s+(?:the |its |their |your )?(?:owners?'?s?'? )?(?:hand|main deck|extra deck|deck|gy|graveyard|field|side of the field)s?\b[^]*$/i, ' ')
      .replace(/\b(?:even though )?you do not control (?:it|them)\b/gi, ' ')
      // A time is not a side: "during your opponent's next End Phase", "until the end of your opponent's turn".
      .replace(/\b(?:during|until|at the (?:start|end) of)\s+(?:the |your |your opponent's |each |either player's )?(?:next )?(?:turn|end phase|standby phase|main phase|battle phase|draw phase|damage step)\b/gi, ' ')
      .replace(/\byour opponent's (?:next )?(?:turn|end phase|standby phase|main phase|battle phase)\b/gi, ' ');
    if (verb === 'control') return 'opponent';
    // Who draws: you, unless the opponent or each player does ("Your opponent draws 2 cards").
    if (verb === 'draw') { const who = before.match(/\b(your opponent|they|he\/she|the turn player|each player|both players)\s+(?:can |may |must |each |then |also )*$/i)?.[1]?.toLowerCase(); return !who ? 'own' : /each|both|turn/.test(who) ? 'either' : 'opponent'; }
    const opponent = /\byour opponent(?:'s|s'| (?:currently )?controls?)\b|\bopponent's\b|\bthey (?:currently )?control\b|\b(?:in|from|on) their (?:hand|field|gy|graveyard|deck|side|extra deck)\b|\btheir (?:field|side|gy|graveyard|hand|main deck|deck)\b/i.test(text);
    const own = /\byou (?:currently )?control\b|\byour (?!opponent)(?:\w+ )?(?:field|side|hand|gy|graveyards?|deck|extra deck|main deck|pendulum zones?|monster zones?|spell & trap zones?|spell\/trap zones?)\b|\b(?:from|in) your (?!opponent)|^\s*(?:this card|itself)\b|\byour banished\b|\byour (?!opponent)(?:[\w-]+ )?(?:monsters?|cards?|spells?|traps?)\b/i.test(text);
    const either = /\bon the field\b|\beither (?:player'?s? )?(?:gy|graveyard|field|side|hand)\b|\beither gys?\b|\bboth (?:players|fields|gys)\b|\beach player\b|\bin (?:a|the) (?:gy|graveyard)\b/i.test(text);
    const subject = before.match(/\b(your opponent|they|each player|both players|neither player)\s+(?:must |can |may |then |also |each )*$/i)?.[1]?.toLowerCase();
    if (subject && !own && !opponent) return /each|both/.test(subject) ? 'either' : 'opponent';
    if (verb === 'discard' && (/\b(?:from|in) (?:your opponent's|their) hand\b/i.test(object) || /\b(?:your opponent's|their) hand\b/i.test(before))) return 'opponent';
    // Said whose it is, it is theirs or yours ("all cards your opponent controls on the field"); else either side.
    if (opponent && own) return 'either';
    if (opponent) return 'opponent';
    if (own) return 'own';
    if (either) return 'either';
    return ['tribute', 'add', 'summon', 'set', 'discard'].includes(verb) ? 'own' : 'either';
  }
  // Who activates what a reaction negates: "When your opponent activates …" or anyone ("When a card or effect is activated").
  const describeEventOwner = event => /\b(?:your opponent|opponent's|they)\b/i.test(event || '') ? 'opponent' : /\byou activate\b/i.test(event || '') ? 'own' : 'either';
  // The source of the affected card, before qualifications on that card ("with the same Type as a monster in my GY").
  // Read the possessive of the zone itself: "from your hand, field, or GY" still names only your GY.
  function describeGyOwner(object) {
    const source = object.split(/\b(?:with the same|with a different|equal to|except|for each|or up to|up to the number)\b/i)[0];
    const place = source.match(/\b(?:in|from) (?:(your opponent's|their|your|either player's|either|the|a|any|both) )?(?:(?:hand|deck|field|banishment|extra deck),? (?:or |and |and\/or )?){0,4}(?:gy|graveyard)s?\b/i);
    if (!place) return '';
    const whose = (place[1] || '').toLowerCase();
    return whose === 'your' ? 'own' : whose === 'their' || whose === "your opponent's" ? 'opponent' : 'either';
  }
  // Keep known objects; an unresolved "it" or an unknown qualified object is not "any card".
  function describeObject(text, names) {
    const excluded = [];
    text = text.replace(/\b(?:except(?: for)?|other than)\s+(?:"§\d+§"(?:\s*,?\s*(?:or|and)?\s*)?)+/gi, part => { for (const m of part.matchAll(/"§(\d+)§"/g)) excluded.push({ name: normalize(names[m[1]]), mode: 'exact' }); return ' '; });
    text = text.replace(/^(\s*(?:target )?)(?:the same number of|that many|any number of|the top \d+|top \d+)\s+/i, '$1');
    const except = text.match(/\bexcept (?:an? )?((?:Continuous|Field|Ritual|Normal|Quick-Play|Equip|Counter) (?:Spell|Trap))/i);
    if (except) text = text.slice(0, except.index);
    const phrase = fetchPhrase(resolveMentions(text), names, '', true);
    if (phrase) { if (except) phrase.except = fetchPhrase(except[1], names, '', true); for (const ref of phrase.refs) { if (ref.index != null && new RegExp('\"?' + ref.index + '?\"\\s+Pendulum', 'i').test(text)) ref.frames = ['Pendulum']; } phrase.excluded = [...(phrase.excluded || []), ...excluded]; return phrase; }
    if (/^\s*(?:(?:target|choose|select|up to|all|other|face-up|face-down|set|the|a|an|one|two|three|\d+)\s+)*(?:cards?|monsters?|spell\/traps?|spells?|traps?)\b/i.test(text) && !/\b(?:with|whose|that|same|different|following|listed|mentioned)\b/i.test(text))
      return { refs: [], kinds: /\bmonsters?\b/i.test(text) ? ['Monster'] : /\bspell\/trap\b/i.test(text) ? ['Spell', 'Trap'] : /\bspells?\b/i.test(text) ? ['Spell'] : /\btraps?\b/i.test(text) ? ['Trap'] : null, frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], stats: {}, not: [], excluded };
    return null;
  }
  function describeActions(card) {
    const entry = indexedText(card);
    if (entry.actions) return entry.actions;
    const { names, clauses, effects } = cardClauses(card), list = [];
    clauses.forEach((clause, i) => {
      const matches = [...clause.matchAll(DESCRIBE_VERBS)], effect = effects[i];
      const previous = i > 0 && effects[i - 1] === effect ? clauses[i - 1] : '';
      for (let j = 0; j < matches.length; j++) {
        const match = matches[j], before = clause.slice(0, match.index), ing = DESCRIBE_ING[match[1].toLowerCase()], word = ing || match[1].toLowerCase();
        let verb = /control/.test(word) ? 'control' : /summon/.test(word) ? 'summon' : /^(?:shuffle|place)$/.test(word) ? 'return' : word;
        // "by Tributing 1 monster they control", "by banishing 1 LIGHT and 1 DARK monster from your GY": a procedure or cost.
        const byWay = /\bby\s+$/i.test(before);
        if (ing && !byWay) continue;
        if (/\b(?:if|when|while|whenever|each time|unless|after|once|before)\b[^,;:]*$/i.test(before) || /\b(?:cannot|can't|can only|do not|does not|neither player can|would)\s+(?:\w+\s+)?$/i.test(before) || !ing && /(?:'s|\b(?:a|an|the|its|their|for|of|be|is|are|was|were|by))\s+$/i.test(before) || /\b(?:effect that|effects that)\s*$/i.test(before)) continue;
        let tail = clause.slice(match.index + match[0].length, matches[j + 1]?.index).replace(/,?\s+(?:by (?:banishing|sending|tributing|shuffling|detaching|returning|using|revealing|placing|destroying)|using|as (?:fusion |synchro |xyz |link )?materials?)\b[^]*$/i, '').replace(/\s+to (?:target|select|choose)\b[^]*$/i, '').replace(/,?\s+(?:and |or )?(?:if|when|while|unless)\b[^]*$/i, '').replace(/,?\s*\b(?:and|or|also|to)\s*$/i, '').replace(/\b(?:the same|a (?:higher|lower|different))\s+(?:original\s+)?(?:level|rank|type|attribute|name|atk|def)s?\s+(?:as|than)\b[^]*$/i, '');
        if (verb === 'add' && /^\s*to your hand\s*$/i.test(tail) && /^set$/i.test(matches[j + 1]?.[1] || '')) tail = clause.slice(matches[j + 1].index + matches[j + 1][0].length) + ' to your hand';
        if (verb === 'control') tail = tail.replace(/^\s*of\s+/i, ' ').replace(/\s+with each other\s*$/i, '');
        const self = /^\s*(?:this card|itself|this (?:face-up |face-down )?(?:card|monster))\b/i.test(tail), pronoun = /^\s*(?:it|them|that (?:opponent's )?(?:target|card|monster)s?|those (?:targets|cards|monsters))\b/i.test(tail);
        let antecedent = '';
        if (pronoun || verb === 'negate' || verb === 'control') {
          const heads = [before, previous];
          // "that monster" is never the card itself: a cost on this card ("banish this card from your GY; destroy that monster
          // you control", Achichi @Ignister) is not what it refers to (coordinator, 2026-11-12).
          // Past it, the next verb may name it ("banish this card … to target 1 Set card your opponent controls", Laval Lakeside Lady).
          const named = head => { for (let text = head, k = 0; k < 4; k++) { const found = text.match(/\b(?:target(?:ing)?|chooses?|select|reveal|destroy|banish|send|shuffle|return)\s+(.+)/i)?.[1]; if (!found) return ''; if (!/^\s*(?:this card|itself)\b/i.test(found)) return found; text = found; } return ''; };
          antecedent = heads.map(named).find(Boolean) || '';
        }
        if (verb === 'control') { tail = tail.replace(/^\s*of\s+/i, ' '); antecedent ||= previous.match(/\btarget\s+(.+)/i)?.[1] || ''; }
        let object = (pronoun || verb === 'control' && /^\s*(?:that|those)/i.test(tail)) ? antecedent ? `${antecedent} ${tail.replace(/^\s*(?:it|them|that (?:opponent's )?(?:target|card|monster)s?|those (?:targets|cards|monsters))\b/i, '').replace(/\s+(?:and|but|then)\b[^]*$/i, '')}` : '' : tail;
        // "Those targeted cards" can reach past an intervening cost (Gordian Slicer). Use the target of this effect.
        if (/^\s*(?:those|the) targeted (?:cards|monsters)\b/i.test(tail)) {
          const target = effect.text.slice(0, effect.text.indexOf(clause)).match(/\btarget\s+([^;:.]{1,160});/i);
          if (target) object = target[1] + tail;
        }
        if (verb === 'send' && !/\bto (?:the |their |its owner's |your )?(?:gy|graveyard)\b/i.test(tail)) continue;
        // A drawback on what the effect brought out ("destroy it during the End Phase", "banish it when it leaves the field").
        if (/\bwhen it leaves the field\b/i.test(tail) || /^\s*(?:it|them|that monster|those monsters)\s+(?:during|at the end of)\b[^,;]*\bend phase\b/i.test(tail) || verb === 'discard' && /\byour opponent (?:can|may)\s+$/i.test(before)) continue;
        // An opponent's draw is kept with its owner: "draw" asks for yours (the concept's owner), "opponent draw" for theirs.
        if (verb === 'draw' && !/^\s*(?:up to )?(?:\d+|a card|one|two|three|four|five|six|cards?\b|that many|the same number|a number)/i.test(tail)) continue;
        // Santa Claws' "Summoned this way" draw belongs to the opponent who received it.
        if (verb === 'draw' && /\bif summoned this way\b/i.test(effect.condition) && /special summon this card[^.]*to your opponent's field/i.test(card.effect)) continue;
        const to = verb === 'return' ? /\bto (?:the |its |their |your )?(?:owner's |owners' )?hands?\b/i.test(tail) ? 'hand' : /\b(?:into|to|on) (?:the |its |their |your )?(?:(?:top|bottom) of (?:the |your |their )?)?(?:owner's |owners' )?(?:main |extra )?deck\b/i.test(tail) ? 'deck' : '' : '';
        let phrase = null, any = false, owner = '';
        if (verb === 'negate') {
          // One resolution can negate either a Summon or an activation. Keep both objects for the respective queries.
          if (/^\s*(?:the |that |its )?(?:normal |flip |special )?summon\b/i.test(clause.slice(match.index + match[0].length)))
            list.push({ verb: 'negateSummon', where: '', clause, effect, owner: describeEventOwner(effect.condition) });
          const gyEvent = effect.condition.match(/\bactivat(?:es?|ed)\b[^;:,]{0,60}\b(?:in|from) [^;:]{0,60}/i)?.[0];
          const gyObject = /\beffects?\b[^;:.]{0,75}\b(?:activat(?:es?|ed)|move)\b/i.test(tail) ? tail : /\b(?:activation|effect)\b/i.test(tail) && gyEvent;
          const gyOwner = gyObject && describeGyOwner(gyObject);
          if (gyOwner) list.push({ verb: 'gyNegate', where: gyObject, clause, effect, owner: gyOwner, targets: false });
          if (/^\s*(?:(?:the|that|an?|this|its)\s+)?attacks?\b/i.test(tail)) continue;
          // The activation event precedes costs; Spell Card or effect stays typed (Herald of Green Light).
          const event = [...effect.text.slice(0, effect.text.indexOf(clause) + match.index).matchAll(/\b(?:when|if)\s+([^:;]*?\bactivat(?:e[sd]?|ion)\b[^:;]*)/gi)].at(-1)?.[1] || '';
          if (!/\b(?:activation|effects?)\b/i.test(tail)) continue;
          const reactive = /\b(?:activation|effect)\b/i.test(tail) && !/\beffects? of (?:all|\d+|an?|the face-up|that monster)/i.test(tail) && !!event;
          let what = reactive ? event.replace(/\b(?:that|which|while|and you|if you)\b[^]*$/i, '').replace(/\b(?:is|was) activated\b[^]*$/i, 'is activated').replace(/\beffects? to [^]*$/i, '').replace(/^.*?\bOR\s+/,'') : /\b(?:monsters?|spells?|traps?|cards?)\b/i.test(tail) ? tail : antecedent;
          what = what.replace(/,?\s+(?:up to|equal to)\b[^]*$/i, '').replace(/\b(?:that|which)\s+(?:activates?|is|are|targets?|destroys?|has|have)\b[^]*$/i, '').replace(/\b(?:spell (?:&|and) trap|monster) zones?\b/gi, '').replace(/\b(?:that|which)\s+(?:has|have|destroys?|targets?)\b[^]*$/i, '');
          // A just-Summoned friendly body with negated effects is a drawback (Junk Synchron).
          if (!reactive && /\b(?:special|ritual) summon\b/i.test(previous + ' ' + before) && /^\s*(?:its|their|that monster's|the summoned monster's) effects?/i.test(tail)) continue;
          const kinds = [];
          if (/\bspells?\b/i.test(what)) kinds.push('Spell');
          if (/\btraps?\b/i.test(what)) kinds.push('Trap');
          if (/\bmonsters?\b/i.test(what)) kinds.push('Monster');
          any = reactive && (kinds.length === 3 || !kinds.length && /\bcards?\s*,?\s*(?:or|\/)\s*(?:the )?effects?\b/i.test(what));
          // "When a card effect is activated" includes monster effects even when limited to a location (Skull Meister).
          if (reactive && !kinds.length && /\bcard effect\b/i.test(what))
            list.push({ verb: 'negateMonster', where: event, clause, effect, owner: describeEventOwner(event) });
          if (!kinds.length && !any && !/\b(?:(?:all|each|every|(?:up to )?\d+) (?:face-up )?|face-up )cards?\b/i.test(what)) continue;
          phrase = { refs: [], kinds: any || !kinds.length ? null : kinds, frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], stats: {}, not: [] };
          // A reaction negates what the activating player plays; else whose card the negated effects are on.
          owner = reactive ? describeEventOwner(event) : describeOwner('negate', `${tail} ${antecedent}`, before, clause);
        } else if (verb !== 'draw') phrase = self ? { ...describeObject('monster', names), refs: [{ mode: 'exact', name: normalize(card.name), label: card.name }] } : describeObject(object, names);
        // A destination stays in (an unresolved "the cards to the Deck" is not a card on the field); "that opponent's card" is one.
        const returnSource = object.replace(/^\s*up to\s+/i, '').replace(/\b(?:equal to|up to|so the number|for each)\b[^]*$/i, '');
        if (verb === 'return' && (!to || self || !object || /\b(?:fusion materials?|the above cards|excavat|remaining|rest of|end phase|end of (?:this|the) turn)\b/i.test(object + ' ' + effect.condition) || !((DESCRIBE_SOURCES.field(returnSource) || /your opponent's (?:attack|defense) position monsters/i.test(returnSource) || /^\s*that opponent's (?:card|monster)\b/i.test(returnSource) || !/\b(?:gy|graveyard|banish\w*|hand|deck)\b/i.test(returnSource) && /\b(?:monsters?|cards?|spells?|traps?|targets?)\b/i.test(returnSource)) && (!DESCRIBE_SOURCES.gy(returnSource) || /controls (?:and|or)[^]*\b(?:in|from) (?:their|your|the) (?:gy|graveyard)/i.test(returnSource)) && !DESCRIBE_SOURCES.banished(returnSource) && (!DESCRIBE_SOURCES.extra(returnSource) || /pendulum zone|you control|your field/i.test(returnSource)) || to === 'deck' && /\b(?:your opponent's|their) hand\b/i.test(object)))) {
          // A GY return excluded from field bounce/spin is still an action for GY hate.
          if (!to || self || !describeGyOwner(returnSource)) continue;
          verb = 'gyReturn';
        }
        if (verb === 'summon' && !/^special|^ritual/.test(word)) continue;
        // A self-revival takes its source from its own condition (Zephyros), not a later material cost.
        const sourceObject = object.replace(/\bwith (?:a different|the same) name\b[^]*$/i, '');
        // A source of its own wins: Deep-Eyes White Dragon's "Special Summon this card from your hand" after a GY trigger.
        const where = self && verb === 'summon' && !/\b(?:from|in) (?:your|the|their) (?:hand|gy|graveyard|deck|banish)/i.test(sourceObject) ? `${sourceObject} ${effect.condition}` : sourceObject;
        if (phrase) Object.assign(phrase, { fromMain: DESCRIBE_SOURCES.deck(where), fromExtra: DESCRIBE_SOURCES.extra(where), deck: DESCRIBE_SOURCES.deck(where) ? 'main' : undefined });
        // Targets: the object says so ("destroy that target") or refers back to what this effect targeted ("Target 1 card; destroy it").
        // Cost: before the effect's semicolon, or a "by Tributing …" procedure. All: the whole kind ("Destroy all monsters …").
        const body = effect.own?.includes(clause) ? effect.own : effect.text, at = body.indexOf(clause), lead = at < 0 ? before : body.slice(body.lastIndexOf(':', at) + 1, at) + before;
        const refers = pronoun || /^\s*(?:it|them|that|those|both|each of them|the targeted|its|their)\b/i.test(tail) || /\b(?:that|those|the targeted) (?:face-up |face-down )?(?:targets?|cards?|monsters?)\b|\b(?:it|them)\b/i.test(tail);
        // Not targeting immunity ("1 monster that cannot be targeted by card effects").
        const untargetable = /\b(?:cannot|can't|could not) be targeted\b|\b(?:cannot|can't) target\b|\bunaffected by\b[^,;]*/gi;
        const targets = /\btarget/i.test(tail.replace(untargetable, ' ')) || refers && /\btarget/i.test(lead.replace(untargetable, ' '));
        const cost = byWay || at >= 0 && !lead.includes(';') && body.indexOf(';', at) > -1;
        const all = /^\s*(?:all|every|each)\b|\bas many\b[^;]*\bas possible\b/i.test(object);
        // Unknown: "it" with nothing before to say what it is, or "banish it instead" (a card replacing its own removal).
        const unknown = pronoun && !antecedent || /^\s*it instead\b/i.test(tail);
        // An unknown "it" still has the side its own words say ("destroy that monster you control").
        if (!owner && (!unknown || /\b(?:you|they|your opponent) (?:currently )?controls?\b|\bopponent's\b/i.test(tail))) owner = describeOwner(verb, self ? 'this card' : object || tail, before, clause);
        const position = effect.text.indexOf(clause) + match.index;
        list.push({ verb, self, phrase, any, to, where, clause, index: i, position, effect, object, owner, targets, cost, all, unknown });
      }
      // GY hate (user, 2026-11-18) includes an ongoing replacement of a trip to the GY with banishment.
      if (/\b(?:cards?|monsters?) (?:that (?:is|are|would be) )?sent to the (?:gy|graveyard) (?:is|are|will be) banished instead\b/i.test(clause))
        list.push({ verb: 'gyReplacement', where: clause, clause, effect, owner: describeOwner('banish', clause, '', clause) });
      if (/\bactivat(?:es?|ed) (?:in|from)\b[^;:.]{0,60}\b(?:is|are) negated\b/i.test(clause)) {
        const owner = describeGyOwner(clause);
        if (owner) list.push({ verb: 'gyNegate', where: clause, clause, effect, owner });
      }
      // Passive activation negation (Light and Darkness Dragon) reads the same event as the active wording.
      if (/\b(?:activation|effects?) (?:is|are) negated\b/i.test(clause)) {
        // "Its/their effects are negated" refers back to the monster chosen by this effect (Called by, Forbidden Droplet).
        if (/\b(?:its|their) effects are negated\b/i.test(clause) && !/\b(?:special|ritual) summon\b/i.test(effect.text)) {
          const target = effect.text.match(/\b(target|choose) ([^;:.]{1,110}?\bmonsters?\b[^;:,.]{0,70})/i);
          if (target) list.push({ verb: 'negateMonster', where: target[2], clause, effect, owner: describeOwner('negate', target[2], '', clause), targets: /^target$/i.test(target[1]) });
        }
        const passive = clause.match(/\b(?:that|the|its) activation is negated\b/i);
        const event = effect.text.match(/\bwhen ([^:;]*?activat[^:;]*)/i)?.[1];
        const kinds = event && ['Spell', 'Trap', 'Monster'].filter(kind => new RegExp('\\b' + kind + 's?\\b', 'i').test(event));
        if (passive && kinds?.length) list.push({ verb: 'negate', phrase: { ...describeObject('monster', names), kinds }, any: kinds.length === 3, where: '', clause, effect, index: i, owner: describeEventOwner(event), targets: false });
        else if (/\b(?:effects of|trap cards?[^.]*effects|effects of[^.]*trap cards?)\b/i.test(clause) && !/\bsummon/i.test(clause)) {
          const phrase = describeObject(clause, names); if (phrase) list.push({ verb: 'negate', phrase, any: false, where: clause, clause, effect, index: i, owner: describeOwner('negate', clause, '', clause), targets: /\btarget/i.test(effect.text) });
        }
      }
    });
    return entry.actions = list;
  }
  const describeKey = text => normalize(text).replace(/[-/]/g, ' ').replace(/[^\p{L}\p{N}§'+ ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  let describeVocab = null;
  // The words a description understands: the concepts, card kinds, Attributes, Types, frames, Spell/Trap properties,
  // sources, and the catalog's archetypes and card names.
  // Built once per catalog; ahead in a description's slices (describeTask), else in one go.
  const describeWords = () => labDrain(describeWordsTask());
  function* describeWordsTask() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (describeVocab?.cards === cards && describeVocab.size === cards.length) return describeVocab;
    yield* archetypeIndexTask(cards);
    const map = new Map(), add = (words, entry) => { for (const word of [].concat(words)) { const key = describeKey(word); if (key && !map.has(key)) map.set(key, entry); } };
    for (const concept of DESCRIBE_CONCEPTS) add(concept.words, { kind: 'concept', concept, label: concept.label });
    add(['monster', 'mon', 'mons'], { kind: 'kind', value: ['Monster'], label: 'Monster' });
    add(['spell', 'spell card', 'magic'], { kind: 'kind', value: ['Spell'], label: 'Spell' });
    add(['spell activation', 'spell card activation', 'activation of a spell', 'activation of a spell card'], { kind: 'kind', value: ['Spell'], label: 'Spell activation' });
    add(['trap', 'trap card'], { kind: 'kind', value: ['Trap'], label: 'Trap' });
    add(['spell/trap', 'spell trap', 'spells traps', 'spell or trap', 's/t', 'backrow'], { kind: 'kind', value: ['Spell', 'Trap'], label: 'Spell/Trap' });
    for (const attribute of ATTRIBUTES) add(attribute, { kind: 'attributes', value: attribute, label: attribute });
    for (const type of monsterTypes().names) add(type, { kind: 'types', value: type, label: type });
    add(['beast warrior', 'beastwarrior'], { kind: 'types', value: 'Beast-Warrior', label: 'Beast-Warrior' });
    for (const frame of ['Fusion', 'Synchro', 'Xyz', 'Link', 'Pendulum']) add(frame, { kind: 'frames', value: frame, label: frame });
    // A bare "effect" is a word of the query ("negate monster effect"), not the Effect frame.
    add(['effect monster', 'effect monsters'], { kind: 'frames', value: 'Effect', label: 'Effect Monster' });
    add(['tuner'], { kind: 'tuner', label: 'Tuner' });
    for (const ability of ABILITIES) add(ability, { kind: 'abilities', value: ability, label: ability });
    // Ritual and Normal are frames or Spell/Trap properties; the kind beside them decides (describeSpec).
    add('ritual', { kind: 'either', value: 'Ritual', label: 'Ritual' }); add('normal', { kind: 'either', value: 'Normal', label: 'Normal' });
    add(['quick play', 'quickplay', 'quick play spell', 'qp'], { kind: 'properties', value: ['Spell:Quick-Play'], label: 'Quick-Play Spell' });
    add(['field', 'field spell'], { kind: 'properties', value: ['Spell:Field'], label: 'Field Spell' });
    add(['equip spell', 'equip card'], { kind: 'properties', value: ['Spell:Equip'], label: 'Equip Spell' });
    add(['continuous'], { kind: 'properties', value: ['Spell:Continuous', 'Trap:Continuous'], label: 'Continuous' });
    add(['continuous spell'], { kind: 'properties', value: ['Spell:Continuous'], label: 'Continuous Spell' });
    add(['continuous trap'], { kind: 'properties', value: ['Trap:Continuous'], label: 'Continuous Trap' });
    add(['counter trap', 'counter'], { kind: 'properties', value: ['Trap:Counter'], label: 'Counter Trap' });
    const source = (place, words) => add(words, { kind: 'source', value: place, label: DESCRIBE_SOURCE_LABELS[place] });
    source('deck', ['from deck', 'from main deck', 'from the deck', 'from your deck', 'in deck']);
    source('extra', ['from extra deck', 'from extra', 'from the extra deck', 'from ed']);
    source('gy', ['gy', 'graveyard', 'grave', 'gys', 'from gy', 'from graveyard', 'from grave', 'from the gy', 'from your gy', 'in gy', 'in graveyard', 'in the gy', 'from the graveyard']);
    source('hand', ['from hand', 'from the hand', 'from your hand', 'in hand']);
    source('banished', ['from banished', 'from banishment', 'banished', 'from the banishment']);
    // "the field" is where; "field" alone stays the Field Spell ("search field").
    // Phrases like "on the field" become §field§ first (describeLocations), which keeps "the field spell" the Field Spell.
    source('field', ['from field', 'on field', 'from the field', '§field§']);
    // The placeholders of describeLocations.
    add('§both§', { kind: 'owner', value: 'both', label: 'both sides' }); add('§either§', { kind: 'owner', value: 'either', label: 'either player’s' });
    add('§own§', { kind: 'owner', value: 'own', label: 'yours' }); add('§opponent§', { kind: 'owner', value: 'opponent', label: 'the opponent’s' });
    // Whose card an effect acts on, how it picks it, and whether it is a cost (user, 2026-11-11): "tributes opponent's
    // monster", "pops your own card non target", "banish from your gy as cost". Read per action (describeActions).
    const owner = (value, label, words) => add(words, { kind: 'owner', value, label });
    owner('opponent', 'the opponent’s', ['opponent', 'opponents', "opponent's", 'opponent s', "opponents'", 'opp', "opp's", 'opps', 'enemy', 'enemies', "enemy's", 'opposing',
      'your opponent', "your opponent's", 'your opponents', 'your opponent s', "opponent's field", 'opponent s field', 'opponents field', 'opponent field', "opponent's board", 'opponent s board', 'opponents board',
      'opponent board', "opponent's side", 'opponent s side', 'their field', 'their board', 'their side', 'they control', 'opponent controls', 'your opponent controls', 'on their field', 'on their side']);
    owner('own', 'yours', ['own', 'your own', 'my own', 'self', 'yourself', 'myself', 'you control', 'i control', 'your field', 'your board', 'your side', 'my field', 'my board', 'my side', 'friendly', 'on your field', 'on your side']);
    owner('either', 'either player’s', ['either player', "either player's", 'either players', 'either side', 'either side of the field', 'each player', 'any player', 'any side']);
    // Both sides at once (user, 2026-11-11: "pops cards on both side of the field"): Dark Hole first, "1 card on the field" after.
    owner('both', 'both sides', ['both sides', 'both side', 'both players', "both players'", 'both fields', 'both side of the field', 'both sides of the field', 'each side', 'each side of the field',
      'whole field', 'the whole field', 'entire field', 'the entire field', 'everything on the field', 'both sides of field', 'both side of field']);
    add(['target', 'targetting', 'targeted', 'targetted', 'targeter', 'targeters'], { kind: 'targets', value: true });
    add(['untargeted', 'untargeting', 'nontarget', 'nontargeting', 'nontargetting', 'target free'], { kind: 'targets', value: false });
    add(['cost', 'as cost', 'as a cost', 'for cost', 'for a cost', 'as the cost', 'as its cost', 'paid as cost'], { kind: 'cost' });
    add(['itself', 'this card', 'themselves', 'its own self'], { kind: 'itself' });
    add(['all', 'every', 'each', 'everything', 'mass', 'whole'], { kind: 'all' });
    add(['then', 'and then', 'if you do', 'and if you do', 'after that', 'followed by', 'to then'], { kind: 'then' });
    add(['not', 'non', 'no', 'without', 'except', 'but not', "doesn't", 'doesnt', 'does not', "don't", 'dont', 'do not', "isn't", 'isnt'], { kind: 'not' });
    add(['that', 'which', 'who', 'whose', 'with an effect that', 'can', 'able to'], { kind: 'that' });
    // Everyday words around a description ("a card that lets me draw", "something that searches").
    add(['a', 'an', 'the', 'card', 'cards', 'your', 'my', 'their', 'with', 'to', 'of', 'its', 'it', 'is', 'are', 'be', 'i', 'me', 'find', 'show', 'want', 'need',
      'any', 'some', 'and', 'also', 'effect', 'effects', 'by', 'for', 'on', 'in', 'from', 'turn', 'one', 'what', 'does', 'do', 'them', 'they', 'thing', 'things',
      'synergy', 'support', 'type', 'attribute', 'archetype', 'deck', 'during', 'their turn', 'opponents turn', 'opponent turn', "opponent's turn", 'opponent s turn', "your opponent's turn", 'your opponent s turn',
      'either', 'player', 'up', 'up to', 'could', 'like', 'lets', 'let', 'allows', 'allow', 'gives', 'give', 'grants', 'grant', 'something', 'anything', 'stuff', 'makes', 'make', 'will', 'would', 'should',
      'please', 'looking for', 'board', 'side', 'hand', 'hands', 'as', 'if', 'when', 'whenever', 'once', 'after', 'everything', 'anything else', 'at', 'into', 'onto', 'just', 'way', 'ways', 'get', 'gets', 'stuff that', 'good', 'best',
      'to gy', 'to the gy', 'to graveyard', 'to the graveyard', 'into the gy', 'into gy', 'into the graveyard', 'to grave'], { kind: 'filler' });
    // Where a returned card goes ("return … to hand"); after other effects ("add … to hand") it says nothing more.
    add(['to hand', 'to the hand', 'to your hand', 'to my hand', 'into hand', 'to their hand', 'to the owner s hand', "to the owner's hand", "to its owner's hand", 'back to hand', 'back to the hand'], { kind: 'to', value: 'hand', label: 'to the hand' });
    add(['to deck', 'to the deck', 'into deck', 'into the deck', 'to the main deck', 'on top of the deck', 'to the top of the deck', 'to the bottom of the deck', 'back to deck', 'back into the deck', 'to the extra deck'], { kind: 'to', value: 'deck', label: 'to the Deck' });
    // "search or special summon": either effect will do (alternatives); "or" between other words says nothing.
    add(['or', 'or else', 'and or'], { kind: 'or' });
    // Archetypes: the quoted names card texts use as one ('"Branded" Spell'), last: a word above means what it says there.
    for (const [key, label] of archetypeIndex.used) add(key, { kind: 'archetype', value: key, label: `“${label}”` });
    // A concept word that is also an archetype ("kaiju") keeps the archetype for readDescribe.
    for (const concept of DESCRIBE_CONCEPTS) if (concept.archetypeWord) { const label = new Map(archetypeIndex.used).get(concept.archetypeWord); map.get(describeKey(concept.archetypeWord)).archetype = label ? { kind: 'archetype', value: concept.archetypeWord, label: `“${label}”` } : null; }
    const names = new Map();
    for (const card of cards) { if (card?.name && !card.rush) { const key = describeKey(card.name); if (!names.has(key)) names.set(key, card); } yield* fetchCheckpoint(); }
    const singles = [...map].filter(([key, entry]) => !key.includes(' ') && key.length >= 4 && !['filler', 'archetype', 'that'].includes(entry.kind)).map(([key]) => key);
    return describeVocab = { cards, size: cards.length, map, names, singles };
  }
  // One typo (a letter added, missing, changed or two swapped) in a word of 5 letters or more.
  function oneEdit(a, b) {
    if (Math.abs(a.length - b.length) > 1 || a === b) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function describeLookup(vocab, key) {
    const exact = vocab.map.get(key);
    if (exact) return { entry: exact, exact: true };
    // Plurals and verb forms: "searches", "hand traps", "fairies", "negating", "revived", "negaters".
    const words = key.split(' '), last = words.pop();
    for (const stem of [last.replace(/ies$/, 'y'), last.replace(/es$/, ''), last.replace(/s$/, ''), last.replace(/ing$/, ''), last.replace(/ing$/, 'e'), last.replace(/ed$/, ''), last.replace(/d$/, ''), last.replace(/ers?$/, ''), last.replace(/ers?$/, 'e'), last.replace(/rs?$/, '')]) {
      if (stem === last || stem.length < 2) continue;
      const entry = vocab.map.get([...words, stem].join(' '));
      if (entry) return { entry, exact: true };
    }
    return null;
  }
  // The card a few words name: its whole name, else the shortest name with a word starting with them ("phara").
  function describeCard(vocab, words) {
    const key = words.join(' ');
    if (key.length < 3) return null;
    if (vocab.names.has(key)) return vocab.names.get(key);
    // Whole words first ("phara": Phara the Primordial Goddess, not Pharaonic Advent), then the shortest name.
    let best = null;
    for (const [name, card] of vocab.names) {
      if (!(' ' + name).includes(' ' + key)) continue;
      const score = ((' ' + name + ' ').includes(' ' + key + ' ') ? 0 : 2000) + (name.startsWith(key) ? 0 : 1000) + name.length;
      if (!best || score < best.score) best = { score, card };
    }
    // A lone prefix shared by different words needs more evidence. A unique whole
    // name-word (e.g. Phara) remains a supported short reference.
    if (words.length === 1 && best && !(' ' + describeKey(best.card.name) + ' ').includes(' ' + key + ' ')) {
      const candidates = new Set([...vocab.names.keys()].flatMap(name => name.split(' ').filter(word => word.startsWith(key))));
      if (candidates.size > 1) return null;
    }
    return best?.card || null;
  }
  const STAT_KEYS = { level: 'level', lvl: 'level', lv: 'level', star: 'level', stars: 'level', rank: 'rank', link: 'link', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', defence: 'def', scale: 'scale' };
  const STAT_LABELS = { level: 'Level', rank: 'Rank', link: 'Link', atk: 'ATK', def: 'DEF', scale: 'Scale' };
  function statBound(value, how) {
    const n = Number(value);
    if (!how) return [String(n), String(n)];
    if (/^(?:>=|=>|\+|or (?:more|higher|above|greater)|and (?:up|above|higher|more)|at least|min(?:imum)?)$/.test(how)) return [String(n), ''];
    if (/^(?:>|over|above|more than|greater than|higher than)$/.test(how)) return [String(n + 1), ''];
    if (/^(?:<=|=<|or (?:less|lower|below|fewer|under)|and (?:below|under|lower|less)|at most|max(?:imum)?)$/.test(how)) return ['', String(n)];
    if (/^(?:<|under|below|less than|lower than)$/.test(how)) return ['', String(n - 1)];
    return [String(n), String(n)];
  }
  // "level 4", "lv4", "level 4 or lower", "atk >= 2500", "atk 3000 or more", "3000+ atk", "at least 2000 def", "4 stars", "link 2".
  const describeStatPatterns = (() => {
    const stat = '(level|lvl|lv|rank|link|atk|attack|def|defense|defence|scale)', after = '(\\+|or (?:more|higher|above|greater|less|lower|below|fewer|under)|and (?:up|above|higher|more|below|under|lower|less))';
    const before = '(>=|=>|<=|=<|>|<|=|at least|at most|over|under|above|below|more than|less than|greater than|higher than|lower than|min|max)';
    return [
      new RegExp(`\\b${stat}\\s*(?:${before}\\s*)?(\\d+)\\s*${after}?(?=\\s|$)`, 'g'),
      new RegExp(`(?:\\b${before}\\s*)?\\b(\\d+)\\s*(\\+)?\\s*-?\\s*(stars?|atk|attack|def|defense|defence)\\b(?:\\s*${after})?`, 'g'),
    ];
  })();
  function describeStats(text) {
    const found = [];
    for (const match of text.matchAll(describeStatPatterns[0])) found.push({ start: match.index, end: match.index + match[0].length, key: STAT_KEYS[match[1]], bound: statBound(match[3], match[2] || match[4]) });
    for (const match of text.matchAll(describeStatPatterns[1])) {
      if (found.some(f => match.index < f.end && match.index + match[0].length > f.start)) continue;
      found.push({ start: match.index, end: match.index + match[0].length, key: STAT_KEYS[match[4]], bound: statBound(match[2], match[1] || match[3] || match[5]) });
    }
    for (const f of found) {
      const [low, high] = f.bound;
      f.label = `${STAT_LABELS[f.key]} ${low === high ? low : low === '' ? '≤ ' + high : '≥ ' + low}`;
    }
    return found.sort((a, b) => a.start - b.start);
  }
  const describeGroup = () => ({ kinds: new Set(), attributes: new Set(), types: new Set(), frames: new Set(), abilities: new Set(), properties: new Set(), either: new Set(), tuner: false,
    stats: {}, archetypes: [], words: [], wordRanges: [], labels: [], not: { kinds: new Set(), attributes: new Set(), types: new Set(), frames: new Set(), abilities: new Set(), properties: new Set(), either: new Set(), archetypes: [], tuner: false, concepts: [] } });
  // The query read: { self, parts, chips, pending }. self: what the card is; parts: one per effect concept, with what it acts on
  // (group, or target: a card named) and where from (sources). Chips carry the ranges of the words they read, for ×.
  // When an effect applies (user, 2026-11-11: "destroy everything if this card is special summoned"): a condition of the query,
  // matched against the condition of the effect that does it. key: what the query says; test: on the effect's condition.
  const DESCRIBE_WHEN = [
    { query: /\b(?:if|when|whenever|once|after|on)\s+(?:this card |it |this monster |the card |its |being )?(?:is |gets |was |has been |been )?(normal |special |tribute |flip |fusion |synchro |xyz |link |ritual |pendulum )?summon(?:ed|s)?\b/g,
      label: kind => `when ${kind ? kind[0].toUpperCase() + kind.slice(1) : ''}Summoned`.replace('when Summoned', 'when Summoned (any way)'),
      // A Fusion, Synchro, Xyz, Link, Ritual or Pendulum Summon is a Special Summon too (Black Rose Dragon).
      test: kind => new RegExp(`\\bthis card is (?:[a-z]+ (?:or|and/or) )*${kind.trim() === 'special' ? '(?:special|fusion|synchro|xyz|link|ritual|pendulum) ' : kind ? kind.trim() + ' ' : '(?:[a-z]+ )?'}(?:or [a-z]+ )*summoned\\b`) },
    { query: /\b(?:if|when|whenever|once|after)\s+(?:this card |it |this monster )?(?:is |gets |was )?(?:sent|send|goes|milled|discarded)(?: to (?:the )?(?:gy|graveyard|grave))?\b/g, label: () => 'when sent to the GY',
      test: () => /\bthis card (?:in your possession |on the field |you control |in your hand )?is (?:destroyed and )?(?:sent|discarded) (?:from [a-z ,]+ )?(?:to (?:the|your) gy)?/ },
    { query: /\b(?:if|when|whenever|once|after)\s+(?:this card |it |this monster )?(?:is |gets |was )?destroyed\b/g, label: () => 'when destroyed', test: () => /\bthis card (?:in your possession |on the field |you control )?is destroyed\b/ },
    { query: /\b(?:if|when|whenever|once|after)\s+(?:this card |it |this monster )?(?:is |gets |was )?banished\b/g, label: () => 'when banished', test: () => /\bthis card (?:in your possession |on the field |you control )?is banished\b/ },
    { query: /\b(?:if|when|whenever|once|after)\s+(?:this card |it |this monster )?(?:is |gets |was )?(?:flipped|flip summoned)\b|\bflip effect\b/g, label: () => 'when flipped', test: () => /\bflip\b|\bthis card is flipped\b/ },
    { query: /\b(?:if|when|whenever|once)\s+(?:this card |it |this monster )?(?:attacks|declares an attack|battles)\b/g, label: () => 'when it attacks', test: () => /\bthis card (?:attacks|declares an attack|battles)\b/ },
  ];
  // The conditions a query names, blanked out of its text (the same length, so the other words keep their places).
  function describeConditions(text, out) {
    for (const when of DESCRIBE_WHEN) text = text.replace(when.query, (match, kind, at) => {
      const offset = typeof kind === 'number' ? kind : at;
      out.push({ label: when.label(typeof kind === 'string' ? kind : ''), test: when.test(typeof kind === 'string' ? kind : ''), ranges: [[offset, offset + match.length]] });
      return ' '.repeat(match.length);
    });
    return text;
  }
  // The condition of the effect an action belongs to ("If this card is Special Summoned"), as describeConditions tests it.
  const describeWhenText = action => normalize(action.effect?.condition || '').replace(/graveyard/g, 'gy');
  // "field" as a place (user, 2026-11-12: "card that pops on both field" read "field" as the Field Spell): a phrase that says
  // where or whose ("on both fields", "on the field", "your field", "the opponent's side of the field", "either field") becomes
  // one placeholder word of the same span (§both§, §either§, §own§, §opponent§, §field§), read like the owner and source words.
  // "field" alone, or before "spell", stays the Field Spell ("search field").
  const DESCRIBE_FIELD_PLACE = /\b(?:(?:on|in|from|across|to|of)\s+)?((?:(?:the|both|either|each|all|whole|entire|every|your|my|their|our|opponent'?s'?|opponents|enemy'?s?|opp'?s?)\s+)+)(?:(?:sides?|halves?|parts?)\s+of\s+(?:the\s+)?)?fields?\b(?!\s+spells?\b)|\b(?:on|in|from|across)\s+fields?\b(?!\s+spells?\b)/g;
  function describeLocations(text, spans) {
    return text.replace(DESCRIBE_FIELD_PLACE, (match, whose = '', at) => {
      const place = /\b(?:both|each|all|whole|entire|every)\b/.test(whose) ? 'both' : /\beither\b/.test(whose) ? 'either' : /\b(?:their|opponent|opponents|enemy|opp)/.test(whose) ? 'opponent' : /\b(?:your|my|our)\b/.test(whose) ? 'own' : 'field';
      const word = `§${place}§`;
      if (word.length > match.length) return match;
      spans.set(at, at + match.length);
      return word + ' '.repeat(match.length - word.length);
    });
  }
  // Damage sent back, in a sentence ("when you would take damage, inflict it to your opponent", "your opponent takes the damage
  // instead of you"): read as "reflect damage". Same length, so the chip still covers the player's own words.
  const REFLECT_SAID = [/\b(?:(?:when|whenever|if)\s+)?(?:you|i)\s+(?:would\s+)?take\s+(?:(?:any|the)\s+)?(?:(?:battle|effect)\s+)?damages?\b[^;.]*?\b(?:inflict|opponent)\b[^;.]*/,
    /\b(?:your\s+|the\s+)?opponent\s+takes?\s+(?:(?:the|any|all|your|my|that|both)\s+)*(?:(?:battle|effect)(?:\s+(?:or|and)\s+(?:battle|effect))?\s+)?(?:damages?|it|them)\s+(?:(?:that\s+)?(?:you|i)\s+would(?:\s+have)?\s+take(?:n)?(?:\s+instead)?|instead(?:\s+of\s+(?:you|me))?)/,
    /\binflicts?\s+(?:(?:the|any|all|that)\s+)*(?:(?:battle|effect)\s+)?damages?\s+(?:(?:that\s+)?(?:you|i)\s+(?:would\s+)?(?:take|took)|taken|back)\s+(?:back\s+)?(?:to|on|through)\s+(?:your\s+|the\s+)?opponent/];
  function describeReflect(text) {
    for (const said of REFLECT_SAID) {
      const m = said.exec(text); if (!m) continue;
      const battle = /\bbattle\b/.test(m[0]), effect = /\beffect\b/.test(m[0]), start = `reflect ${battle === effect ? '' : battle ? 'battle ' : 'effect '}`;
      return text.slice(0, m.index) + start + ' '.repeat(Math.max(0, m[0].length - start.length - 6)) + 'damage' + text.slice(m.index + m[0].length);
    }
    return text;
  }
  // Player wording and printed wording share the same local retrieval vocabulary. Phrases
  // represent one piece of evidence (e.g. "their hand"), independent of the card's name.
  const describeAliases = [
    [/\b(?:straight|directly) to (?:my |the )?hand\b/g, 'to hand'],
    [/\b(?:your opponent(?:'s)?|opponents?|their|they|theirs|enemy)\b/g, 'opponent'],
    [/\b(?:graveyards?|graves?|dead)\b/g, 'gy'],
    [/\b(?:life points?|life)\b/g, 'lp'], [/\b(?:vanillas?)\b/g, 'normal monster'],
    [/\b(?:dudes?|guys?|bodies|front row|mons?)\b/g, 'monster'],
    [/\bdinos?\b/g, 'dinosaur'], [/\bbirds?\b/g, 'winged beast'], [/\bmages?\b/g, 'spellcaster'],
    [/\bpends?\b/g, 'pendulum'], [/\bmats?\b/g, 'material'], [/\bpoly\b/g, 'polymerization'],
    [/\b(?:backrow|spell\s*(?:\/|or|and)\s*trap)\b/g, 'spell trap'],
    [/\b(?:destruction|pops?|popped|popping|destroyed|destroys|destroying)\b/g, 'destroy'],
    [/\b(?:pitch(?:es|ing)?|ditch(?:es|ing)?|toss(?:es|ing)?|discards?|discarded|discarding)\b/g, 'discard'],
    [/\b(?:grabs?|fetch(?:es)?|tutors?|search(?:er|es)?|adds?|adding)\b/g, 'add'],
    [/\b(?:tuck|put|puts|placing|placed)\b/g, 'place'],
    [/\b(?:spin|shuffles?|shuffled|shuffling)\b/g, 'shuffle'],
    [/\b(?:bounce|returns?|returning)\b/g, 'return'],
    [/\b(?:sac|sacrifice|eats?|tributes?|tributing)\b/g, 'tribute'],
    [/\b(?:blank(?:s)?|stops?|switches off|turn off|negation|negates?|negated)\b/g, 'negate'],
    [/\b(?:banishes|banished|banishing)\b/g, 'banish'],
    [/\b(?:mill|dump(?:ed)?|sends?|sent)\b/g, 'send'], [/\b(?:yoink|steal|takes? control)\b/g, 'take control'],
    [/\b(?:drops?|brings? (?:itself )?out|revive|revives|extender)\b/g, 'special summon'],
    [/\b(?:solemn|summon negate)\b/g, 'negate summon'], [/\b(?:handtrap)\b/g, 'hand trap'],
    [/\b(?:once per|once during (?:each|every))\b/g, 'once per'],
    [/\b(?:either player.s|either grave|either gy)\b/g, 'either gy'],
    [/\b(?:lp gain|gains?)\b/g, 'gain'], [/\b(?:hold|holds)\b/g, 'hand'],

    [/\b(?:atk)\b/g, 'attack'], [/\b(?:def|defence)\b/g, 'defense'],
    [/\b(?:flipped|flips)\b/g, 'flip'], [/\b(?:detaching|detaches)\b/g, 'detach'],
    [/\b(?:drawing|draws)\b/g, 'draw'], [/\b(?:summons|summoned|summoning)\b/g, 'summon'],
    [/\b(?:swing|swings)\b/g, 'declare attack'],
    [/\b(?:burn|inflicts?)\b/g, 'damage'], [/\b(?:costs?|paying|paid)\b/g, 'pay'],
    [/\b(?:counts as|name becomes)\b/g, 'name becomes'], [/\b(?:on legs)\b/g, 'monster'],
    [/\b(?:opponent controls|opponent control|opponent.s field)\b/g, 'opponent field'],
    [/\b(?:same original name|same name)\b/g, 'same name'],
    [/\b(?:declares an? (direct )?attack)\b/g, 'declare $1attack'],
    [/\b(?:attacking position)\b/g, 'attack position'], [/\b(?:face[- ]down)\b/g, 'facedown'],
    [/\b(?:face[- ]up)\b/g, 'faceup'], [/\b(?:battle position)\b/g, 'position'],
    [/\b(?:cannot|can't|cant)\b/g, 'cannot'], [/\b(?:(?:one|1) shot|once while)\b/g, 'once while'],
    [/\b(?:little|small)\b/g, 'low'], [/\b(?:both players|each player|both of us|we both)\b/g, 'bothplayer'],
    [/\b(?:no attack)\b/g, '0 attack'], [/\b(?:zero|0|no) (battle )?damage\b/g, 'no $1damage'],
    [/\b(?:from (?:the |your |my )?extra deck)\b/g, 'from extra deck'],
    [/\b(?:clear|wipe|nuke)\b/g, 'destroy all'], [/\b(?:flips? up)\b/g, 'flip'],
    [/\b(?:high level)\b/g, 'level higher'], [/\b(?:different names?|different)\b/g, 'different'],
    [/\b(?:scale[s]?|pend(?:ulum)? zone[s]?)\b/g, 'scale'],
    [/\b(?:piercing battle damage|piercing damage)\b/g, 'piercing'], [/\btwice as hard\b/g, 'double'],
    [/\b(?:look at|see) (?:opponent|their) hand\b/g, 'look opponent hand'],
    [/\b(?:activates?|activated|activation)\b/g, 'activate'],
    [/\b(?:board|boards)\b/g, 'field'], [/\b(?:stars?)\b/g, 'level'],

  ];
  const describeNumberWords = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
  function playerNumbers(text) {
    return text.replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)s?\b/g, s => String(describeNumberWords.indexOf(s.replace(/s$/, ''))))
      .replace(/\b(?:a grand|a thousand)\b/g, '1000').replace(/\b(\d+(?:\.\d+)?)\s*(thousand|hundred|k)\b/g, (_, n, unit) => String(Number(n) * (unit === 'hundred' ? 100 : 1000)));
  }
  const playerStop = new Set(('a an the of to from into or and in on if when for with at by then your my me i is be are was it that this those them its you can only as s card cards each during until end turn that which what whenever any effect effects may has gets get got just but their own using use while per out so we they us would have being does after before also something need than do make makes as n off there where about maybe around exactly first up some think old like').split(' '));
  const playerSingular = new Map('monster spell trap player material dragon water machine hand deck target guy tribute level'.split(' ').map(word => [word + 's', word]));
  // Skip a group only if none of its rules can start it. Replacements still run in order.
  const playerAliasGroups = [];
  for (let i = 0; i < describeAliases.length; i += 8) {
    const aliases = describeAliases.slice(i, i + 8);
    playerAliasGroups.push([new RegExp(aliases.map(([pattern]) => '(?:' + pattern.source + ')').join('|')), aliases]);
  }
  function playerTerms(input) {
    let line = input.toLowerCase().replace(/[’‘]/g, "'").replace(/\(s\)/g, 's');
    for (const [any, aliases] of playerAliasGroups) {
      if (any.test(line)) for (const [pattern, value] of aliases) if (pattern.test(line)) line = line.replace(pattern, value);
    }
    const tokens = [];
    for (const word of line.match(/[a-z0-9]+/g) || []) {
      const token = playerSingular.get(word) || word;
      if (!playerStop.has(token)) tokens.push(token);
    }
    return tokens;
  }
  function playerFeatures(tokens, visit) {
    for (let i = 0; i < tokens.length; i++) {
      const word = tokens[i];
      visit(word, 1);
      if (i) visit(tokens[i - 1] + ' ' + word, 1.6);
    }
  }
  // Match relations that use different word order on a card and in a question. Each
  // pair can apply to any printed clause. Their postings also carry the proof span.
  const playerRelations = [
    ['send from Deck to GY', /\b(?:dump|foolish)\b/, /\bsend \d+ [^.;]*from your (?:main )?deck to the (?:gy|graveyard)/i],
    ['either GY', /\beither (?:grave|gy)/, /\bin (?:either (?:player.s )?gy|the gy\(s\))/i],
    ['Normal Summon a monster', /\b(?:i|you) normal\b/, /when you normal summon/i],
    ['summons itself from hand', /\bextender|drops? (?:for|when)/, /special summon this card (?:\(from your hand\)|from your hand)/i],
    ['discard another monster', /\b(?:pitch|ditch|discard)\w* (?:another|an? other)\b/, /discarding \d+ other [^.;]*monster/i],
    ['choose the lowest ATK', /lowest (?:atk|attack)/, /lowest atk/i],
    ['changes control', /give .* (?:and|to) take|switch(?:es)? control/, /switch(?:es)? control/i],
    ['cannot Special Summon', /can.t special summon at all|neither player can special summon/, /neither player can special summon/i],
    ['by battle this turn', /destroyed in battle.*this turn/, /cannot be destroyed by battle this turn/i],
    ['mass position change', /(?:everybody|everything|all).*to defen[cs]e/, /change all [^.;]*to defense position/i],
    ['same card type', /matching monster|same card type/, /with the same card type/i],
    ['monster effects with the same name', /(?:blank|negate).*same name/, /(?:effects|monsters)[^.;]*same original name/i],
    ['both Pendulum Zones', /(?:both scales|both pendulum zones)/, /each player.s pendulum zones/i],
    ['flip effect', /\bflip(?:s|ped)?\b/, /\bflip:|flipped face-up/i],
    ['opposing attack', /\b(?:they swing|their attackers|they attack)\b/, /opponent.s monster declares (?:an?|a direct) attack/i],
    ['equal field size', /\b(?:even|same number.*field)\b/, /control the same number/i],
    ['bottom of Deck', /\b(?:bottom|tuck)\b/, /bottom of (?:the|your|their) deck/i],
    ['top of Deck', /\b(?:on top|next draw)\b/, /(?:on|to) (?:the )?top of (?:the|your|their) deck/i],
    ['Fusion Material from either field', /\b(?:their|opponent).*(?:fusion mat|as material.*fusion)/, /fusion summon[^.;]*using monsters from either field/i],
    ['only opponent controls a monster', /only (?:they|your opponent) (?:have|controls?)/, /only your opponent controls a monster|opponent controls a monster and you control no monsters/i],
    ['more opposing monsters', /(?:more (?:dudes|guys|monsters) than|they (?:have|got) more)/, /opponent controls more monsters than you do/i],
    ['activate from hand', /(?:trap|fire|play|activate).*from (?:my )?hand|(?:trap|play).*outta my hand|empty field|no cards out/, /you can activate this card from your hand/i],
    ['both players', /both players|each player|both of us|we both|both discard/, /both players|each player/i],
    ['trigger on Summon', /(?:when|on) (?:normal |special )?summon/, /(?:if|when) this card is (?:normal|special|flip)(?: or (?:special|normal|flip))? summoned/i],
    ['negate a search', /(?:stop|negate).*search|(?:hand trap|stop).*deck/, /add a card from the deck to the hand/i],
    ['half LP', /half (?:my |your )?(?:life|lp)/, /pay half your (?:lp|life points)/i],
    ['banished instead', /banish(?:ed)?.*instead|(?:headed|would go).*grave/, /(?:gy|graveyard) (?:is|are) banished instead/i],
    ['add from Deck', /\b(?:tutor|search(?:er)?|fetch|grabs?)\b|(?:get|find|pull).*(?:spell or trap|poly)/, /\badd\b[^.;]*\bdeck to (?:your|the) hand/i],
    ['add from GY', /recursion|get .*back|back to hand/, /(?:gy|graveyard)[^.:]*[;,] (?:you can )?add|add [^.]*from your (?:gy|graveyard) to your hand/i],
    ['discard this card', /(?:pitch|ditch|discard)(?:ing)? this\b/, /\bdiscard this card\b/i],
    ['Special Summon from GY', /revive|(?:bring|get|gimme|brings).*(?:dead|tuner).*back|dead .*back/, /(?:gy|graveyard)[^.:]*; special summon|special summon[^.;]*(?:from (?:either|your|the) (?:gy|graveyard))|in your gy:[^.]*(?:special summon)/i],
    ['both hands', /(?:whole hands?|toss our hands|both discard)/, /both players discard as many cards|discard your entire hand/i],
    ['on destruction', /(?:gets|when).*destroyed|dies in battle/, /(?:when|if) this card is destroyed/i],
    ['battle destruction', /dies in battle|destroyed (?:in|by) battle/, /destroyed by battle/i],
    ['face-down', /face[- ]down|flip .* down/, /face-down/i],
    ['opponent’s Main Phase', /(?:their|opponent.s) main(?: phase)?/, /opponent's main phase/i],
    ['cannot respond', /can.t (?:chain|respond)|cannot respond/, /cannot activate [^.]*in response/i],
    ['attack as LP', /gain .*attack|gain .*atk/, /gain (?:lp|life points) equal to [^.]*atk/i],
    ['on spell activation', /play a spell|spell.*activated/, /(?:each time|when|if) a spell card is activated/i],
    ['restrict attacks', /attacks impossible|cannot declare an attack/, /cannot declare an attack/i],
    ['once while face-up', /(?:one|1) shot|once while face[- ]up/, /once while face-up/i],
    ['negate monster effects', /blank(?:s)? (?:a |their )?(?:guy|monster)|monster negate|negate a monster.s effects/, /negate (?:its|the|their) effects|monster.s effects are negated/i],
    ['replace destruction', /instead of getting popped|prevent .*destroyed|protection from a (?:board )?wipe|keep .*getting popped/, /would be destroyed[^.]*instead/i],
    ['attack restriction', /turn off traps|negate all trap/, /negate all trap effects/i],
    ['cannot change position', /locks? .*position|cannot change .*position/, /cannot change (?:its|their) battle positions?/i],
    ['double piercing', /pierc.*(?:twice|double)|double pierc/, /double piercing/i],
    ['tribute opposing monster', /kaiju|tribute their monster|by tributing just/, /(?:by tributing [^.]*they control|tributes from either side|tribute 1 monster your opponent controls)/i],
    ['hand to top of Deck', /from hand on top|from hand.*top of/, /from your hand on (?:the )?top of the deck/i],
    ['attach as material', /attach.*material|absorbs? spells?/, /attach [^.;]*as material/i],
    ['hand and field count', /(?:control and hold|hold and control)/, /each card in their hand and for each card they control/i],
    ['same amount reflected', /battle damage i would|battle damage .*taken/, /opponent takes any battle damage you would have taken/i],
  ];
  let playerCatalog;
  const currentDescribeCatalog = entry => entry && entry.cards === window.Cards && entry.size === window.Cards?.length &&
    entry.version === window.cards_fingerprint;
  const playerIndex = () => currentDescribeCatalog(playerCatalog) ? playerCatalog : null;
  const playerClauses = card => [card.card_type === 'Monster' && card.monster_color === 'Normal' ? '' : card.effect, card.pendulum_effect]
    .filter(Boolean).join('\n').split(/(?<=[.!?])\s+|[\n●]+/).map(s => s.trim()).filter(Boolean);
  const PLAYER_FRAGMENT = 0, PLAYER_CLAUSE = 1, PLAYER_NAME = 2, PLAYER_METADATA = 3;
  const playerPostingWeight = kind => kind === PLAYER_NAME ? 1.15 : kind === PLAYER_METADATA ? 1.4 : 1;
  function* playerCatalogTask() {
    const cards = window.Cards || [], version = window.cards_fingerprint, size = cards.length;
    const ready = playerIndex();
    if (ready) return ready;
    const docs = new Map(), termIds = new Map(), normalized = new Map(), lists = [];
    // Each card's span range starts with its name and metadata, then its effect text.
    // Span IDs address both the printed proof and its range of normalized token IDs.
    const lengths = new Uint32Array(size), spanStarts = new Uint32Array(size + 1);
    const tokens = [], tokenStarts = [], proofs = [], spanKinds = [];
    const termId = term => {
      let id = termIds.get(term);
      if (id === undefined) {
        id = lists.length;
        termIds.set(term, id);
        lists.push([]);
      }
      return id;
    };
    const wordsFor = text => {
      let words = normalized.get(text);
      if (words === undefined) {
        words = playerTerms(text).map(termId);
        if (normalized.size < 16000) normalized.set(text, words);
      }
      return words;
    };
    let postingLength = 0;
    for (let doc = 0; doc < size; doc++) {
      const card = cards[doc];
      spanStarts[doc] = proofs.length;
      if (card?.name && !card.custom && !card.rush && card.hidden != 1 && card.card_type !== 'Skill') {
        const clauses = playerClauses(card);
        const meta = [card.card_type, card.monster_color, card.type, card.ability, card.attribute, card.pendulum ? 'Pendulum' : ''].filter(Boolean).join(' ');
        docs.set(card, doc);
        lengths[doc] = clauses.join(' ').length;
        // Each posting stores a card position and the ID of its best proof span.
        const add = (id, source, weight) => {
          const list = lists[id];
          const last = list.length - 2;
          if (last < 0 || list[last] !== doc) {
            list.push(doc, source);
            postingLength += 2;
          } else {
            const previous = list[last + 1], previousWeight = playerPostingWeight(spanKinds[previous]);
            if (weight > previousWeight || weight === previousWeight && proofs[source].length < proofs[previous].length) list[last + 1] = source;
          }
        };
        const addSpan = (text, kind, proof, searchable = true) => {
          const source = proofs.length;
          proofs.push(proof);
          spanKinds.push(kind);
          tokenStarts.push(tokens.length);
          if (searchable) {
            const weight = playerPostingWeight(kind);
            for (const id of wordsFor(text)) {
              tokens.push(id);
              add(id, source, weight);
            }
          }
          return source;
        };
        addSpan(card.name, PLAYER_NAME, '');
        addSpan(meta, PLAYER_METADATA, '');
        for (const clause of clauses) {
          const full = addSpan(clause, PLAYER_CLAUSE, clause);
          const fragments = playerFragments(clause);
          // A lone trimmed fragment can be a relation proof without adding word matches.
          const fragmentSources = fragments.map(proof => proof === clause ? full : addSpan(proof, PLAYER_FRAGMENT, proof, fragments.length > 1));
          for (const [key, , pattern] of playerRelations) if (pattern.test(clause)) {
            let shortest;
            for (const source of fragmentSources) if ((shortest === undefined || proofs[source].length < proofs[shortest].length)
              && pattern.test(proofs[source])) shortest = source;
            add(termId('@' + key), shortest ?? full, 1);
          }
        }
      }
      yield* fetchCheckpoint();
    }
    spanStarts[size] = proofs.length;
    tokenStarts.push(tokens.length);
    const postings = new Uint32Array(postingLength), postingStarts = new Uint32Array(lists.length + 1);
    for (let id = 0; id < lists.length; id++) {
      const list = lists[id], at = postingStarts[id];
      postings.set(list, at);
      postingStarts[id + 1] = at + list.length;
      yield* fetchCheckpoint();
    }
    const TokenArray = termIds.size <= 65536 ? Uint16Array : Uint32Array;
    return playerCatalog = { cards, size, version, docs, termIds, postingStarts, postings, pairs: new Map(), lengths, spanStarts,
      proofs, spanKinds: Uint8Array.from(spanKinds), tokens: TokenArray.from(tokens), tokenStarts: Uint32Array.from(tokenStarts) };
  }
  const playerFragments = clause => clause.split(/[:;]|,\s*(?:then|also)\s+/i).map(s => s.trim()).filter(Boolean);
  function playerPostings(index, id) {
    return index.postings.subarray(index.postingStarts[id], index.postingStarts[id + 1]);
  }
  function playerSpanHasPair(index, source, first, second) {
    const { tokens, tokenStarts } = index, end = tokenStarts[source + 1];
    for (let at = tokenStarts[source] + 1; at < end; at++) if (tokens[at - 1] === first && tokens[at] === second) return true;
    return false;
  }
  // Index words and relations ahead of time. Adjacent pairs can be read from the
  // shorter of their two word lists, avoiding postings for every pair in the catalog.
  function* playerPostingsTask(index, term) {
    if (term.startsWith('@') || !term.includes(' ')) {
      const id = index.termIds.get(term);
      return id === undefined ? [] : playerPostings(index, id);
    }
    if (index.pairs.has(term)) return index.pairs.get(term);
    const [first, second] = term.split(' ').map(word => index.termIds.get(word));
    if (first === undefined || second === undefined) return [];
    const a = playerPostings(index, first), b = playerPostings(index, second);
    const candidates = a.length < b.length ? a : b, matches = [];
    const { spanStarts, proofs } = index;
    for (let i = 0; i < candidates.length; i += 2) {
      yield* fetchCheckpoint();
      const doc = candidates[i], name = spanStarts[doc], meta = name + 1;
      let source;
      if (playerSpanHasPair(index, meta, first, second)) source = meta;
      else if (playerSpanHasPair(index, name, first, second)) source = name;
      else {
        for (let at = meta + 1; at < spanStarts[doc + 1]; at++) {
          if ((source === undefined || proofs[at].length < proofs[source].length) && playerSpanHasPair(index, at, first, second)) source = at;
        }
        if (source === undefined) continue;
      }
      matches.push(doc, source);
    }
    const postings = Uint32Array.from(matches);
    index.pairs.set(term, postings);
    if (index.pairs.size > 48) index.pairs.delete(index.pairs.keys().next().value);
    return postings;
  }

  // Spell correction works on a word within a phrase. Completed keywords and names
  // win over a near neighbour; tiny units such as LP, GY and ATK stay literal.
  function* playerSpellingsTask(vocab) {
    if (vocab.spellings) return vocab.spellings;
    const keys = new Set([...vocab.map.keys()].flatMap(k => k.split(' ')));
    const known = new Set('lower higher above below less more most least sent look dies normal special straight till mats pends pend hold pump pull blank shot put back grave same chose chosen field little free even level while gain scale pitch toss home turns protect gets swings'.split(' '));
    const names = new Set(), namePairs = new Set();
    for (const name of vocab.names.keys()) {
      const words = name.split(' ');
      names.add(words[0]);
      for (let i = 1; i < words.length; i++) {
        names.add(words[i]);
        namePairs.add(words[i - 1] + ' ' + words[i]);
      }
      yield* fetchCheckpoint();
    }
    return vocab.spellings = { keys, names, known, namePairs };
  }
  function playerSpelling(raw, vocab) {
    const { keys, names, known, namePairs } = vocab.spellings || labDrain(playerSpellingsTask(vocab)), changes = [];
    const text = raw.toLowerCase().replace(/"[^"]*"|[a-z]+(?:\x27[a-z]+)?/g, (word, at) => {
      if (word.startsWith('"') || word.length < 4 || known.has(word) || keys.has(word) || names.has(word) || describeLookup(vocab, word) || playerStop.has(word)) return word;
      // Prefer the neighbour that completes a phrase with the adjacent word.
      const prev = raw.slice(0, at).trimEnd().toLowerCase().split(/\s+/).pop();
      const next = raw.slice(at + word.length).trimStart().toLowerCase().split(/\s+/)[0];
      const options = [...keys].filter(k => k.length >= 4 && oneEdit(word, k));
      // Permit a name correction only when the adjacent word corroborates it.
      if (!options.length && word.length >= 5 && (next?.length >= 4 || prev?.length >= 4)) {
        const near = token => [...names].filter(k => k === token || oneEdit(token, k));
        const before = prev ? near(prev) : [], after = next ? near(next) : [];
        const paired = near(word).filter(k => before.some(v => namePairs.has(v + ' ' + k)) || after.some(v => namePairs.has(k + ' ' + v)));
        if (paired.length === 1) options.push(paired[0]);
      }
      if (!options.length && word.length >= 6) {
        for (let i = 0; i < word.length - 1; i++) {
          const swapped = word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
          for (const k of vocab.singles) if (oneEdit(swapped, k) && !options.includes(k)) options.push(k);
        }
        if (options.length !== 1) options.length = 0;
      }
      const replacement = options.find(k => vocab.map.has(prev + ' ' + k) || vocab.map.has(k + ' ' + next)) || options[0];
      if (!replacement) return word;
      changes.push([word, replacement]); return replacement;
    });
    return { text, changes };
  }
  // Keep fully understood structured descriptions on their exact object/owner reader.
  // The additional evidence reader handles conversational constructions, remembered
  // numbers and compound misspellings. Whole catalog names are resolved before here.
  const PLAYER_LANGUAGE = /\b(?:straight|pitch\w*|blank\w*|guys?|dudes?|bodies|tuck|swing|grand|dinos?|birds?|vanillas?|pends?|mats|yoink|dead|drops?|costs|deck full|grave only|once per (?:chain|turn)|by discarding|up to level|no attack|for when|for each|high level|low level|big attack)\b/i;
  const numericLanguage = /\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|\d+\s*k|(?:pay|costs?|draw|discard|banish|detach)\s+(?:one|\d+)|\d+\s*(?:-|to)\s*\d+)\b/i;
  const playerUnit = /\b\d+\s*(?:lp|damage|life points?)\b|\bonce-per-(?:chain|turn)\b/i;
  const playerStats = { attack: 'atk', atk: 'atk', def: 'def', defense: 'def', defence: 'def', stars: 'level', star: 'level', level: 'level', rank: 'rank', link: 'link', scale: 'scale' };
  function playerQuery(raw, vocab, entries) {
    const speech = playerSpelling(raw, vocab);
    const words = raw.trim().split(/\s+/), unknown = entries.filter(e => e.kind === 'word');
    const conversational = words.length >= 6 && unknown.length && !/["“”]/.test(raw);
    const construction = /\b(?:get (?:a|an)|either grave|then get|in battle|search .*not from|pitch .* for)\b/i.test(raw);
    if (!playerUnit.test(raw) && !construction && !conversational && !PLAYER_LANGUAGE.test(raw) && !numericLanguage.test(raw) && !(speech.changes.length && words.length >= 4)) return null;
    const text = playerNumbers(speech.text).replace(/\bbetween (\d+) and (\d+)\b/g, '$1 to $2').replace(/[–—]/g, '-');
    const constraints = [], objectBounds = [], terms = new Map(), chips = [];
    const chip = (label, fragment) => {
      let start = raw.toLowerCase().indexOf(fragment.toLowerCase()), end = start + fragment.length;
      if (start < 0) {
        // Number words may shrink ("two thousand" → "2000"). Recover the span in
        // the original input so clicking × removes exactly what the chip read.
        const words = [...raw.matchAll(/\S+/g)];
        for (let i = 0; i < words.length && start < 0; i++) for (let j = i; j < words.length; j++) {
          const stop = words[j].index + words[j][0].length;
          const source = raw.slice(words[i].index, stop).toLowerCase();
          const fixed = speech.changes.reduce((s, [a, b]) => s.replace(a, b), source);
          if (playerNumbers(fixed).replace(/[?,.!]+$/, '') === fragment.replace(/[?,.!]+$/, '')) { start = words[i].index; end = stop; break; }
        }
      }
      chips.push({ label, ranges: start < 0 ? [] : [[start, end]], title: '' });
    };
    let lexical = text;
    // Bounds on the thing an effect searches or discards belong to its object.
    const objectStat = at => /\b(?:search(?:er)?|tutor|discard|ditch|draw power|add|fetch)\b/.test(text.slice(0, at));
    const stat = '(attack|atk|defense|defence|def|stars?|level|rank|link|scale)';
    const cmp = '(?:at most|at least|up to|more than|less than|under|over|below|above|>=|<=|>|<)';
    const unitFirst = new RegExp('\\b' + stat + '\\s+(' + cmp + '\\s*)?(\\d+)(?:\\s*(?:to|-)\\s*(\\d+))?(?:\\s+(or (?:more|higher|less|lower)))?', 'g');
    const valueFirst = new RegExp('(?:(' + cmp + ')\\s+)?\\b(\\d+)(?:\\s*(?:or|to|-)\\s*(\\d+))?\\s+' + stat + '\\b(?:\\s+(or (?:more|higher|less|lower)))?', 'g');
    const spans = [];
    function bound(m, unit, a, b, how) {
      if (spans.some(([lo, hi]) => m.index < hi && m.index + m[0].length > lo)) return;
      const key = playerStats[unit], prefix = text.slice(0, m.index), soft = /\b(?:about|maybe|around|roughly)\s*$/.test(prefix);
      // "loses 500 ATK" and "Level 8 as cost" are printed effect values.
      if (/\b(?:loses?|gains?|detach)\s*$/.test(prefix)) return;
      const relation = how?.trim() || prefix.match(/\b(up to|at least|at most)\s*$/)?.[1];
      const range = b ? [a, b] : statBound(a, relation === 'up to' ? 'at most' : relation);
      if (objectStat(m.index)) objectBounds.push({ key, range, soft });
      else constraints.push({ key, range, soft });
      if (!objectStat(m.index)) spans.push([m.index, m.index + m[0].length]);
      chip((soft ? '≈ ' : '') + STAT_LABELS[key] + ' ' + (range[0] === range[1] ? range[0] : !range[0] ? '≤ ' + range[1] : !range[1] ? '≥ ' + range[0] : range.join('–')), m[0]);
    }
    // "3000 attack level 4" has two units. Reserve the number-first span first.
    for (const m of text.matchAll(valueFirst)) bound(m, m[4], m[2], m[3], m[1] || m[5]);
    for (const m of text.matchAll(unitFirst)) bound(m, m[1], m[3], m[4], m[2] || m[5]);
    for (const [start, end] of spans.sort((a, b) => b[0] - a[0])) lexical = lexical.slice(0, start) + ' '.repeat(end - start) + lexical.slice(end);
    if (/\bbig attack\b/.test(text)) constraints.push({ key: 'atk', range: ['2500', ''], soft: true });
    if (/\blow level\b/.test(text)) constraints.push({ key: 'level', range: ['', '4'], soft: true });
    const tokens = playerTerms(lexical);
    playerFeatures(tokens, (k, w) => terms.set(k, w));
    for (const [label, query] of playerRelations) if (query.test(text)) { terms.set('@' + label, 3); chip(label, text.match(query)[0]); }
    for (const [a, b] of speech.changes) chip(a + ' → ' + b, a);
    const limit = text.match(/\bonce[- ]per[- ](chain|turn)\b/)?.[0].replace(/-/g, ' ');
    const amount = '(?:(' + cmp + ')\\s*)?(\\d+)(?:\\s*(?:to|-)\\s*(\\d+))?';
    const money = text.match(new RegExp('\\b(?:pay|costs?|paying)\\s+' + amount + '\\b')) || text.match(new RegExp(amount + '\\s*(?:lp|life points?)\\b'));
    const lp = money && (money[3] ? [money[2], money[3]] : statBound(money[2], money[1]));
    const approxLP = lp && /\b(?:maybe|around|about|roughly)\b/.test(text);
    if (lp) chip((approxLP ? '≈ ' : '') + playerRangeLabel(lp) + ' LP', money[0]);
    if (limit) chip(limit, limit);
    // A numeric action forms one clue. "Draw 3 then discard 2" cannot borrow
    // either quantity from another action. Costs can precede a resolution.
    const counts = [];
    const counted = new RegExp('\\b(draw(?:ing)?|discard(?:ing)?|banish|detach(?:ing)?|tribute|shuffle|mill|burn|damage)\\s+(?:for |their |the |top |about |maybe |around )*' + amount + '\\b', 'g');
    for (const m of lexical.matchAll(counted)) {
      const verb = playerTerms(m[1])[0], range = m[4] ? [m[3], m[4]] : statBound(m[3], m[2] === 'up to' ? 'at most' : m[2]);
      const printed = verb === 'damage' ? '(?:inflict|take)' : verb;
      const pattern = new RegExp('\\b' + printed + '(?:s|ing)?\\s+(?:the top |up to )?(\\d+)\\b', 'ig');
      const label = verb + ' ' + playerRangeLabel(range);
      counts.push({ verb, range, pattern, label, soft: /\b(?:about|maybe|around)\b/.test(m[0]) });
      terms.set(verb + ' ' + m[3], 4);
      chip(label, m[0]);
    }
    const order = text.includes(' then ') ? text.split(/\bthen\b/) : text.includes(' before ') ? text.split(/\bbefore\b/) : null;
    const actionWord = segment => playerTerms(segment).find(k => ['draw', 'discard', 'banish', 'destroy', 'add', 'shuffle', 'summon', 'send', 'tribute'].includes(k));
    const sequence = order?.map(actionWord).filter(Boolean);
    // Keep explicit card names and role/cost/ownership exclusions enforceable even
    // when unrelated parts of a description need approximate text retrieval.
    const roles = DESCRIBE_CONCEPTS.filter(c => ['kaiju', 'breaker', 'spot', 'backrow', 'monsternegate', 'summonnegate', 'gyhate', 'omni', 'handtrap', 'floodgate'].includes(c.key)
      && c.words.some(w => text === w || text.startsWith(w + ' ')));
    if (/^blank (?:an? |their )?(?:guy|monster)\b/.test(text)) roles.push(DESCRIBE_CONCEPTS.find(c => c.key === 'monsternegate'));
    const quoted = [...raw.matchAll(/["“]([^"”]+)["”]/g)].map(m => m[1].toLowerCase());
    const pitchSearch = /\b(?:pitch|discard)(?:ing)? this\b/.test(text) && /\b(?:for|find|tutor|search|from deck)\b/.test(text);
    const objectName = pitchSearch && /\bpoly\b/.test(text) ? 'polymerization' : quoted[0];
    const costObject = text.match(/\b(?:by (discarding|pitching|detaching)|by (?:a )?discard)\b/);
    const direction = text.match(/\b(banish|revive|bounce|spin|destroy|pop|tribute)\s+(?:(?:a|1|monster|card|guy|from|in|of|that)\s+)*(their|my|opponent's|your own)\b/);
    const source = /\b(?:from|in) (?:their|my|your|either|the) (?:grave(?:yard)?|gy)\b/.test(text) ? 'gy' : null;
    const forbiddenSource = text.match(/\bnot from (?:the |my |their )?(graveyard|grave|gy|deck|hand)\b/)?.[1];
    const search = /^(?:search(?:er)?|tutor)\b/.test(text) || pitchSearch;
    const binding = search ? { verb: 'add', from: 'deck' } : direction ? { verb: ({ revive: 'summon', bounce: 'return', spin: 'return', pop: 'destroy' })[direction[1]] || direction[1], owner: ['my', 'your own'].includes(direction[2]) ? 'own' : 'opponent', from: source } : null;
    if (binding && forbiddenSource) binding.excludeFrom = forbiddenSource.startsWith('grave') ? 'gy' : forbiddenSource;
    const negatives = [];
    const excludedObject = describeGroup();
    for (const m of raw.matchAll(/(?:^|\s)-([a-z][\w-]*)/gi)) {
      const word = m[1].toLowerCase(), entry = describeLookup(vocab, word)?.entry;
      if (!binding) negatives.push(word);
      else if (entry?.kind === 'kind') entry.value.forEach(k => excludedObject.not.kinds.add(k));
      else if (excludedObject.not[entry?.kind] instanceof Set) excludedObject.not[entry.kind].add(entry.value);
      else excludedObject.not.archetypes.push({ name: word });
    }
    if (binding) {
      binding.exclusion = describeExclusions(excludedObject);
      binding.target = objectName && vocab.names.get(describeKey(objectName));
    }
    const cost = text.match(/\b(discard|banish|tribute|send|ditch)(?:ing)?\b[^,;]{0,45}?\bas (?:a )?cost\b/);
    const costVerb = pitchSearch ? 'discard' : cost ? playerTerms(cost[1])[0] : costObject && costObject[1] !== 'detaching' ? 'discard' : null;
    const subject = text.split(/\b(?:that|which|when|by|for|can|with a|(?:special |normal )?summons?|tutors?|searcher|extender|recursion|(?:pitch|discard|banish|tribute|destroy|send|pop|draw|give|get|attach|count|negate|bounce|grab|add|flip|stop)\w*)\b/)[0];
    const fields = [];
    const leading = /^(?:exactly|about|maybe|around|under|at most|at least|over|more than|less than|low|big|level|rank|scale|link|vanilla|[0-9]+)\b/.test(text) || vocab.map.get(text.split(' ')[0])?.kind?.match(/^(?:attributes|types|abilities|frames)$/);
    const describesSelf = leading && !/\b(?:made from|wind up)\b/.test(subject);
    const typed = describesSelf ? subject.split(/\b(?:frame|eats|made from)\b/)[0] : '';
    for (const token of playerTerms(typed.replace(/\b(?:winged beast|bird|beast warrior)\b/g, ''))) {
      const entry = vocab.map.get(token);
      if (entry?.kind === 'attributes') fields.push(['attribute', entry.value]);
      if (entry?.kind === 'types') fields.push(['type', entry.value]);
      if (entry?.kind === 'tuner') fields.push(['ability', 'Tuner']);
    }
    if (/\b(?:bird|winged beast)\b/.test(typed)) fields.push(['type', 'Winged Beast']);
    if (/\bbeast warrior\b/.test(typed)) {
      for (let i = fields.length - 1; i >= 0; i--)if (fields[i][0] === 'type') fields.splice(i, 1);
      fields.push(['type', 'Beast-Warrior']);
    }
    if (/\bvanilla\b/.test(typed)) fields.push(['monster_color', 'Normal']);
    if (/\bsearcher spell\b/.test(text)) fields.length = 0;
    const prop = text.match(/\b(quick[- ]play|equip) spell\b/)?.[1];
    const kind = prop ? 'Spell' : /^(?:old (?:burn )?)?spell\b|\b(?:removal|recursion|burn|searcher|fusion) spell\b/.test(text) ? 'Spell' : /^trap (?!recursion)|\bdefensive trap\b/.test(text) ? 'Trap' : null;
    const frame = text.match(/\b(?:purple |blue |black )?(fusion|ritual|synchro|xyz|link) frame\b/)?.[1];
    if (binding) chip(binding.verb + (objectName ? ' “' + (vocab.names.get(objectName)?.name || objectName) + '”' : '') + (binding.from ? ' from ' + binding.from.toUpperCase() : ''), text.match(/search(?:er)?|tutor|pitch(?:ing)?|banish|revive|bounce|spin|destroy|pop|tribute/i)?.[0] || raw);
    if (costVerb) chip(costVerb + ' as cost', cost?.[0] || costObject?.[0] || text.match(/(?:pitch|discard)(?:ing)? this/)[0]);
    const uncovered = [...raw.matchAll(/[\w'-]+/g)].filter(m => !chips.some(c => c.ranges.some(([lo, hi]) => lo <= m.index && m.index < hi)));
    const remaining = uncovered.filter(m => playerTerms(m[0]).length && !spans.some(([lo, hi]) => lo <= m.index && m.index < hi));
    if (remaining.length) chips.push({ label: [...new Set(playerTerms(remaining.map(m => m[0]).join(' ')))].join(' · '), ranges: remaining.map(m => [m.index, m.index + m[0].length]), title: 'Words compared with card names, types and printed text' });
    return { terms, constraints, objectBounds, limit, counts, sequence, roles, fields, quoted, negatives, costVerb, binding, objectName, kind, prop, frame, lp, approxLP, chips, text };
  }
  const playerVerbPatterns = { add: /\badd\b/i, summon: /\bspecial summon\b/i, draw: /\bdraws?\b/i, discard: /\bdiscards?\b/i, send: /\bsend\b/i, destroy: /\bdestroy\b/i, tribute: /\btribute\b/i, banish: /\bbanish\b/i, shuffle: /\bshuffle\b/i };
  function playerRangeLabel([lo, hi]) {
    if (lo === hi) return lo;
    if (lo === '') return '≤ ' + hi;
    if (hi === '') return '≥ ' + lo;
    return lo + '–' + hi;
  }
  function playerDistance(value, [lo, hi]) {
    return Math.max(0, lo === '' ? 0 : Number(lo) - value, hi === '' ? 0 : value - Number(hi));
  }
  function playerOrdered(line, verbs) {
    // Costs before a semicolon resolve first. PSCT "and if you do" / "also"
    // are simultaneous, whereas "then" introduces a new resolution step.
    const steps = line.slice(line.lastIndexOf(':') + 1).split(/\bthen\b|;/i); let i = 0;
    for (const step of steps) if (playerVerbPatterns[verbs[i]]?.test(step) && ++i === verbs.length) return true;
    return false;
  }
  const playerNoHit = { rank: Infinity, why: [] };
  function* playerScoresTask(query) {
    if (!query.scores) {
      const index = yield* playerCatalogTask(), scores = new Map();
      const postingsByTerm = new Map();
      for (const term of query.terms.keys()) postingsByTerm.set(term, yield* playerPostingsTask(index, term));
      const postingsFor = term => postingsByTerm.get(term);
      // Consider cards supported by at least one of the most distinctive clues.
      const clues = [...query.terms].filter(([term]) => postingsFor(term).length);
      const strength = ([term, w]) => w * Math.log(1 + index.docs.size / (postingsFor(term).length / 2));
      clues.sort((a, b) => strength(b) - strength(a));
      const candidates = new Set();
      const anchors = clues.filter(([term], i) => i < 5 || term.startsWith('@') || !term.includes(' ') && (query.constraints.length || query.kind || query.fields.length));
      for (const [term] of anchors) {
        const postings = postingsFor(term);
        for (let i = 0; i < postings.length; i += 2) {
          candidates.add(postings[i]); yield* fetchCheckpoint();
        }
      }
      for (const [term, boost] of query.terms) {
        const postings = postingsFor(term); if (!postings.length) continue;
        const idf = Math.log(1 + index.docs.size / (postings.length / 2));
        const pairBoost = !term.startsWith('@') && term.includes(' ') ? 1.6 : 1;
        for (let i = 0; i < postings.length; i += 2) {
          const doc = postings[i], source = postings[i + 1];
          yield* fetchCheckpoint();
          if (!candidates.has(doc)) continue;
          const card = index.cards[doc], proof = index.proofs[source];
          let hit = scores.get(card);
          if (!hit) scores.set(card, hit = { score: 0, proof: '', best: 0, doc });
          const value = boost * idf * (pairBoost * playerPostingWeight(index.spanKinds[source]));
          hit.score += value;
          if (proof && (value > hit.best || value === hit.best && proof.length < hit.proof.length)) {
            hit.best = value; hit.proof = proof; hit.label = term.startsWith('@') ? term.slice(1) : term;
          }
        }
      }
      query.scores = scores; query.index = index;
    }
  }
  function playerRank(card, query) {
    if (!query.scores) labDrain(playerScoresTask(query));
    const hit = query.scores.get(card);
    if (!hit && (!query.constraints.length || query.terms.size)) return playerNoHit;
    const doc = hit?.doc ?? query.index.docs.get(card); if (doc === undefined) return playerNoHit;
    if (query.kind && card.card_type !== query.kind || query.frame && card.monster_color?.toLowerCase() !== query.frame || query.prop && card.type?.toLowerCase() !== query.prop.replace(' ', '-')) return playerNoHit;
    if (query.fields.some(([key, value]) => key === 'ability' ? !String(card[key]).includes(value) : card[key] !== value)) return playerNoHit;
    let score = hit?.score || 0, proof = hit?.proof || '', detail = '';
    for (const { key, range, soft } of query.constraints) {
      const value = Number(card[['level', 'rank', 'link'].includes(key) ? 'level' : key]);
      if (!Number.isFinite(value) || card.card_type !== 'Monster' || key === 'rank' && card.monster_color !== 'Xyz' || key === 'link' && card.monster_color !== 'Link' || key === 'level' && ['Link', 'Xyz'].includes(card.monster_color)) return playerNoHit;
      const distance = playerDistance(value, range);
      if (distance && !soft) return playerNoHit;
      score += 5 / (1 + distance / (key === 'atk' || key === 'def' ? 300 : 1));
      if (soft) detail += ' · ' + STAT_LABELS[key] + ' ' + value;
    }
    const clauses = [];
    if (query.limit || query.lp || query.counts.length || query.quoted.length || query.sequence?.length > 1) {
      const { spanStarts, spanKinds, proofs } = query.index;
      for (let at = spanStarts[doc] + 2; at < spanStarts[doc + 1]; at++) if (spanKinds[at] === PLAYER_CLAUSE) clauses.push(proofs[at]);
    }
    if (query.limit) {
      const verbs = [...query.terms.keys()].filter(t => playerVerbPatterns[t]);
      const line = clauses.find(s => {
        const frequency = s.toLowerCase().includes(query.limit);
        if (frequency && (!verbs.length || verbs.some(v => playerVerbPatterns[v].test(s)))) return true;
        // A trailing usage sentence qualifies the preceding effect.
        const i = clauses.indexOf(s);
        return query.limit === 'once per turn' && /only (?:use|activate) .* (?:once per turn|per turn)/i.test(s) && (!verbs.length || verbs.some(v => playerVerbPatterns[v].test(clauses[i - 1] || '')));
      });
      if (!line) return playerNoHit; proof = line;
    }
    if (query.lp) {
      let nearest;
      for (const line of clauses) {
        const match = line.match(/\bpay(?:ing)? (\d+) (?:lp|life points)/i);
        if (!match) continue;
        const actual = Number(match[1]), distance = playerDistance(actual, query.lp);
        if (!nearest || distance < nearest.distance) nearest = { actual, distance, line };
      }
      if (!nearest || !query.approxLP && nearest.distance) return playerNoHit;
      const { actual, distance, line } = nearest;
      score += 6 / (1 + distance / 200); proof = line;
      if (query.approxLP) detail += ' · printed ' + actual + ' LP';
    }
    if (query.costVerb && !describeActions(card).some(a => a.verb === query.costVerb && a.cost)) return playerNoHit;
    if (query.binding) {
      const { verb, owner, from, excludeFrom } = query.binding;
      const action = describeActions(card).find(a => {
        if (a.verb !== verb || owner && owner !== a.owner && a.owner !== 'either') return false;
        if (from && !DESCRIBE_SOURCES[from](a.where || '') || excludeFrom && DESCRIBE_SOURCES[excludeFrom](a.where || '')) return false;
        if (query.binding.exclusion && objectExcluded(a.phrase, query.binding.exclusion)) return false;
        if (query.binding.target && !query.costVerb && (!a.phrase || fetchRank(query.binding.target, a.phrase) === Infinity)) return false;
        if (query.costVerb && query.objectName && !a.phrase?.refs?.some(ref => ref.name === query.objectName)) return false;
        return query.objectBounds.every(({ key, range, soft }) => soft || a.phrase?.stats?.[key] && rangesOverlap(range, a.phrase.stats[key]));
      });
      if (!action) return playerNoHit;
      proof = unmaskClause(card, action.clause);
    }
    for (const count of query.counts) {
      let best;
      for (const line of clauses) {
        const matches = [...line.matchAll(count.pattern)];
        if (count.verb === 'send') matches.push(...line.matchAll(/\b(?:top (\d+) cards|from 1 to (\d+), then send)\b/gi));
        for (const m of matches) {
          const actual = Number(m[1] || m[2]), delta = playerDistance(actual, count.range);
          if (!best || best.delta > delta) best = { line, delta, actual };
        }
      }
      if (!best || best.delta && !count.soft) return playerNoHit;
      proof = best.line;
      if (best.delta) detail += ' · printed ' + count.verb + ' ' + best.actual;
    }
    if (query.quoted.length && !query.quoted.every(q => query.binding?.target && q === query.objectName || clauses.some(s => s.toLowerCase().includes('"' + q + '"')))) return playerNoHit;
    if (query.negatives.some(t => [card.name, card.type, card.attribute, card.monster_color].some(s => s?.toLowerCase().split(/\W+/).includes(t)))) return playerNoHit;
    for (const role of query.roles) {
      const r = conceptHit(card, { concept: role, sources: [], group: describeGroup(), spec: null });
      if (!r || r.rank > 0) return playerNoHit;
    }
    if (query.sequence?.length > 1) {
      const ordered = clauses.find(line => playerOrdered(line, query.sequence));
      if (!ordered) return playerNoHit;
      proof = ordered; score += 6;
    }
    score /= 1 + 0.0008 * query.index.lengths[doc];
    let label = query.counts.length ? query.counts.map(count => count.label).join(' → ') : hit?.label || 'Card details';
    const deckCost = proof.match(/\b(banish|send) (\d+) cards from the top of your Deck(, face-down)?;\s*draw (\d+) cards?/i);
    if (deckCost) label = deckCost[2] + ' from your Deck' + (deckCost[3] ? ' · face-down' : '') + ' · cost → draw ' + deckCost[4];
    return { rank: 1 / (1 + score), why: [{ label: label + detail, text: proof }] };
  }

  function readDescribe(raw, usePlayerIndex) {
    const conditions = [], places = new Map(), vocab = describeWords(), text = describeLocations(describeConditions(describeReflect(normalize(raw).replace(/[“”]/g, '"')), conditions), places), self = describeGroup(), parts = [], chips = [];
    // A whole name can contain player vocabulary ("Solemn Judgment", "Trap Hole"). Bare concept aliases keep priority.
    const key = describeKey(raw), named = !/^\s*-/.test(raw) && vocab.names.get(key);
    if (named && (key.includes(' ') || !describeLookup(vocab, key)) && describeLookup(vocab, key)?.entry.kind !== 'concept') {
      self.card = named; self.spec = describeSpec(self);
      chips.push({ label: '“' + named.name + '”', ranges: [[0, raw.length]] });
      return { raw, self, parts, chips, pending: '', active: true, together: false, conditions: [] };
    }
    // Preserve chip offsets and let longest-phrase lookup consume "non" only in this compound.
    const words = text.replace(/\bnon-(?=(?:destruction|destructive)\s+removals?\b)/g, 'non ');
    const stats = describeStats(text), tokens = [];
    for (const match of words.matchAll(/[^\s,;.!?()"]+/g)) {
      const inStat = stats.find(s => match.index >= s.start && match.index < s.end);
      if (inStat) { if (!tokens.includes(inStat)) tokens.push(inStat); continue; }
      let word = match[0], start = match.index, not = false;
      if (/^-\S/.test(word)) { not = true; word = word.slice(1); start++; } else if (/^non-\S/.test(word)) { not = true; word = word.slice(4); start += 4; }
      tokens.push({ word, start, end: places.get(match.index) ?? match.index + match[0].length, not });
    }
    const quotedNames = [...raw.matchAll(/["“]([^"”]+)["”]/g)].filter(m => vocab.names.has(describeKey(m[1])));
    const entries = [];
    let pending = '';
    for (let i = 0; i < tokens.length;) {
      const token = tokens[i];
      if (token.key) { entries.push({ kind: 'stat', key: token.key, bound: token.bound, label: token.label, start: token.start, end: token.end }); i++; continue; }
      const quoted = quotedNames.find(m => token.start === m.index + 1);
      if (quoted) {
        const end = quoted.index + quoted[0].length;
        entries.push({kind:'word', word:describeKey(quoted[1]), start:quoted.index, end});
        do { i++; } while (i < tokens.length && tokens[i].start < end);
        continue;
      }
      let hit = null, n = 0;
      for (n = Math.min(5, tokens.length - i); n >= 1 && !hit; n--) {
        const run = tokens.slice(i, i + n);
        if (run.some(t => t.key) || run.slice(1).some(t => t.not)) continue;
        hit = describeLookup(vocab, describeKey(run.map(t => t.word).join(' ')));
        if (hit) hit.n = n;
      }
      n = hit?.n || 1;
      const end = tokens[i + n - 1].end, last = i + n === tokens.length && !/\s$/.test(raw);
      if (!hit && token.word.length >= 5 && !/\d/.test(token.word)) {
        const key = describeKey(token.word), near = vocab.singles.find(word => oneEdit(key, word));
        if (near) hit = { entry: vocab.map.get(near), typo: `${token.word} → ${near}` };
      }
      // A word still being typed counts once it is complete or means one thing only ("han" → "hand").
      if (last && (!hit || hit.typo) && [...vocab.map.keys()].some(key => key.startsWith(describeKey(token.word)) && key !== describeKey(token.word))) { pending = token.word; i += n; continue; }
      entries.push(hit ? { ...hit.entry, typo: hit.typo, not: token.not, start: token.start, end } : { kind: 'word', word: describeKey(token.word), not: token.not, start: token.start, end });
      i += n;
    }
    const player = playerQuery(raw, vocab, entries);
    if (player && usePlayerIndex) return {raw,self,parts,chips:player.chips,player,pending:'',active:true,together:false,conditions:[]};
    let group = self, part = null, notNext = false, together = false, orNext = false;
    const thenRanges = [];
    // How an effect acts (whose card, targeting, cost, itself, all): on the effect just read, else on the next one ("non target destroy").
    let how = { labels: [] };
    const apply = target => { const { labels, ...rest } = how; Object.assign(target.how, rest); target.how.labels.push(...labels); target.ranges.push(...labels.flatMap(l => l.ranges)); how = { labels: [] }; };
    const describesCard = entries.some(e => ['kind', 'attributes', 'types', 'frames', 'abilities', 'either', 'properties', 'tuner', 'stat', 'archetype', 'word'].includes(e.kind));
    for (let entry of entries) {
      if (entry.kind === 'concept' && entry.archetype && (text[entry.start - 1] === '"' || /^\S+$/.test(text.slice(entry.start, entry.end)) && (group !== self || entry.not || notNext || describesCard || entries.some(e => e !== entry && e.kind === 'concept'))))
        entry = { ...entry.archetype, not: entry.not, start: entry.start, end: entry.end, typo: entry.typo };
      if (entry.kind === 'filler') continue;
      if (entry.kind === 'that') { group = self; continue; }
      if (entry.kind === 'then') { if (parts.length) { together = true; thenRanges.push([entry.start, entry.end]); } continue; }
      if (entry.kind === 'or') { orNext = parts.length > 0; continue; }
      if (entry.kind === 'not') { notNext = true; continue; }
      const not = entry.not || notNext; notNext = false;
      if (entry.kind === 'concept') {
        if (not) { self.not.concepts.push(entry.concept); chips.push({ label: `not ${entry.concept.label}`, ranges: [[entry.start, entry.end]], title: entry.typo }); orNext = false; continue; }
        part = { concept: entry.concept, group: describeGroup(), sources: [], ranges: [[entry.start, entry.end]], typo: entry.typo, how: { labels: [] } };
        // "search or special summon": this effect or the one before (anyOf: the index of the first of them).
        if (orNext) { const before = parts[parts.length - 1]; part.anyOf = before.anyOf ?? parts.length - 1; before.anyOf ??= parts.length - 1; }
        orNext = false;
        parts.push(part); apply(part); group = entry.concept.intransitive ? self : part.group; continue;
      }
      // "or" between other words ("spell or trap") says nothing about effects.
      orNext = false;
      if (entry.kind === 'to') {
        if (part && [].concat(part.concept.verbs || part.concept.verb).includes('return')) { part.how.to = entry.value; part.how.labels.push({ label: entry.label, ranges: [[entry.start, entry.end]] }); part.ranges.push([entry.start, entry.end]); }
        continue;
      }
      if (['owner', 'targets', 'cost', 'itself', 'all'].includes(entry.kind)) {
        const range = [[entry.start, entry.end]];
        if (entry.kind === 'owner') { how.owner = entry.value; how.labels.push({ label: entry.label, ranges: range }); }
        else if (entry.kind === 'targets') { how.targets = not ? !entry.value : entry.value; how.labels.push({ label: how.targets ? 'targeting' : 'not targeting', ranges: range }); }
        else if (entry.kind === 'cost') { how.cost = !not; how.labels.push({ label: not ? 'not as a cost' : 'as a cost', ranges: range }); }
        else if (entry.kind === 'itself') { how.itself = true; how.labels.push({ label: 'itself', ranges: range }); }
        else { how.all = true; how.labels.push({ label: 'all', ranges: range }); }
        // On an effect read from actions ("draw as cost", "omni negate non target"); a concept read from the whole text
        // (extender, hand trap) has none, so they wait for the next effect.
        if (part && (part.concept.verb || part.concept.verbs || part.concept.action)) apply(part);
        continue;
      }
      if (entry.kind === 'source') { if (part) { part.sources.push(entry.value); part.ranges.push([entry.start, entry.end]); } continue; }
      const into = not ? group.not : group, label = (not ? 'not ' : '') + (entry.label || entry.word);
      if (entry.kind === 'kind') entry.value.forEach(v => into.kinds.add(v));
      else if (['attributes', 'types', 'frames', 'abilities', 'either'].includes(entry.kind)) into[entry.kind].add(entry.value);
      else if (entry.kind === 'properties') entry.value.forEach(v => into.properties.add(v));
      else if (entry.kind === 'tuner') into.tuner = true;
      else if (entry.kind === 'stat' && !not) group.stats[entry.key] = entry.bound;
      else if (entry.kind === 'archetype') into.archetypes.push({ name: entry.value, label: entry.label });
      else if (entry.kind === 'word') { if (not) group.not.archetypes.push({ word: entry.word, label: entry.word }); else { group.words.push(entry.word); group.wordRanges.push([entry.start, entry.end]); continue; } }
      group.labels.push({ label, ranges: [[entry.start, entry.end]], title: entry.typo });
    }
    // "destroy or banish opponent's monster": what the last alternative acts on, and how, holds for the ones before it that say nothing.
    for (const p of parts) {
      if (p.anyOf == null) continue;
      const last = parts.filter(other => other.anyOf === p.anyOf).at(-1);
      if (last === p || p.group.labels.length || p.group.words.length || p.how.labels.length || p.sources.length || p.concept.intransitive) continue;
      p.group = last.group; p.sources = last.sources; p.how = { ...last.how, labels: [...last.how.labels] }; p.shared = true;
    }
    // Words no list knows: after a verb, a card's name ("search phara"); for the card itself, a name, else words of its text.
    for (const p of parts) if (p.group.words.length && !p.shared) {
      const card = describeCard(vocab, p.group.words);
      if (card) { p.target = card; p.group.labels.push({ label: `“${card.name}”`, ranges: p.group.wordRanges }); }
      else p.group.labels.push({ label: `text “${p.group.words.join(' ')}”`, ranges: p.group.wordRanges, plain: true });
    }
    for (const p of parts) if (p.shared) p.target = parts.filter(other => other.anyOf === p.anyOf).at(-1).target;
    if (self.words.length) {
      const key = self.words.join(' '), card = vocab.names.get(key);
      if (card) self.card = card;
      self.labels.push({ label: card ? `“${card.name}”` : `text “${key}”`, ranges: self.wordRanges, plain: !card });
    }
    for (const p of parts) {
      for (const label of p.group.labels) p.ranges.push(...label.ranges);
      const object = p.group.labels.map(l => l.label).join(' '), sources = p.sources.map(s => DESCRIBE_SOURCE_LABELS[s]).join(', '), how = p.how.labels.map(l => l.label).join(', ');
      chips.push({ label: (p.anyOf != null && parts.indexOf(p) !== p.anyOf ? 'or ' : '') + [p.concept.label, object, sources, how].filter(Boolean).join(' · '), ranges: p.ranges, title: [p.typo, ...p.group.labels.map(l => l.title)].filter(Boolean).join('; ') || '', concept: true });
      p.spec = describeSpec(p.group); p.not = describeExclusions(p.group);
    }
    for (const label of self.labels) chips.push({ ...label, title: label.title || '' });
    self.spec = describeSpec(self); self.exclude = describeExclusions(self);
    const active = parts.length > 0 || !!self.spec || !!self.exclude || self.words.length > 0 || self.not.concepts.length > 0;
    if (together) chips.push({ label: 'in one effect', ranges: thenRanges, title: 'The effects asked, in one effect of the card first' });
    for (const when of conditions) chips.push({ label: when.label, ranges: when.ranges, title: 'The condition of the effect that does it' });
    for (const p of parts) p.when = conditions;
    return { raw, self, parts, chips, pending, active: active || conditions.length > 0, together, conditions, pendingPlayer: !!player };
  }
  // A group as a card-text phrase (fetchPhrase's shape), for fetchRank and objectRank; null when it says nothing.
  function describeSpec(g) {
    const monsterWords = g.attributes.size || g.types.size || g.frames.size || g.abilities.size || g.tuner || Object.keys(g.stats).some(key => key !== 'scale') || g.stats.scale;
    const kinds = new Set(g.kinds), properties = new Set(g.properties), frames = new Set(g.frames);
    for (const property of properties) kinds.add(property.split(':')[0]);
    const base = { refs: g.archetypes.map(a => ({ name: a.name, mode: 'archetype', label: a.label.replace(/[“”]/g, ''), kinds: null, frames: [], properties: [], tuner: false, abilities: [] })),
      frames: [], properties: [], tuner: g.tuner, abilities: [...g.abilities], attributes: [...g.attributes], types: [...g.types], stats: { ...g.stats }, not: [] };
    if (g.card) base.refs.push({ name: normalize(g.card.name), mode: 'exact', label: g.card.name });
    const make = (k, f, p) => ({ ...base, kinds: k.size ? [...k] : null, frames: [...f], properties: [...p] });
    // "Ritual" / "Normal": a frame beside "monster" or a Monster word, a property beside "Spell"/"Trap", else either.
    if (g.either.size) {
      const asFrame = kinds.has('Monster') || monsterWords, asProperty = [...kinds].some(kind => kind !== 'Monster');
      const frameSpec = () => make(new Set(['Monster']), new Set([...frames, ...g.either]), properties);
      const propertySpec = kinds2 => make(kinds2, frames, new Set([...properties, ...[...g.either].flatMap(word => [...kinds2].filter(kind => PROPERTIES[kind]?.includes(word)).map(kind => `${kind}:${word}`))]));
      if (asFrame && !asProperty) return frameSpec();
      if (asProperty && !asFrame) return propertySpec(kinds);
      return { ...make(kinds, frames, properties), alternatives: [frameSpec(), propertySpec(new Set(g.either.has('Ritual') && !g.either.has('Normal') ? ['Spell'] : ['Spell', 'Trap']))] };
    }
    if (monsterWords && !kinds.size) kinds.add('Monster');
    if (!kinds.size && !base.refs.length && !frames.size && !Object.keys(base.stats).length) return null;
    return make(kinds, frames, properties);
  }
  function describeExclusions(g) {
    const n = g.not;
    return n.kinds.size || n.attributes.size || n.types.size || n.frames.size || n.abilities.size || n.properties.size || n.either.size || n.tuner || n.archetypes.length ? n : null;
  }
  function describeExcluded(card, n) {
    if (!n) return false;
    const monster = card.card_type === 'Monster', text = indexedText(card);
    if (n.kinds.has(card.card_type) || monster && (n.attributes.has(card.attribute) || n.types.has(card.type))) return true;
    if (monster && [...n.frames, ...n.either].some(frame => fitsKind(card, { kinds: null, frames: [frame], properties: [], tuner: false }))) return true;
    if (monster && [...n.abilities].some(ability => fitsKind(card, { kinds: null, frames: [], properties: [], tuner: false, abilities: [ability] }))) return true;
    if (n.tuner && monster && String(card.ability).includes('Tuner')) return true;
    if (!monster && ([...n.properties].includes(`${card.card_type}:${card.type}`) || n.either.has(card.type))) return true;
    return n.archetypes.some(a => a.name ? text.name.some(name => namePart(name, a.name)) : text.name.some(name => describeKey(name).includes(a.word)) || text.effect.some(s => describeKey(s).includes(a.word)));
  }
  const rangesOverlap = ([lowA, highA], [lowB, highB]) => {
    if ([lowA, highA, lowB, highB].includes('?')) return lowA === '?' && lowB === '?';
    const lo = v => v === '' ? -Infinity : Number(v), hi = v => v === '' ? Infinity : Number(v);
    return lo(lowA) <= hi(highB) && lo(lowB) <= hi(highA);
  };
  const DESCRIBE_LISTS = ['attributes', 'types', 'frames', 'abilities', 'properties'];
  // How an effect's object P fits the object asked for, Q: 0 it names what Q asks (its Attribute, Type, kind…), 1 it is
  // not narrowed that way (any monster), Infinity it asks for something else.
  function objectRank(P, Q) {
    // Nothing asked about the object ("steal"): any action counts, read or not (Locomotion R-Genex). Asked: it must be read.
    if (!Q) return 0;
    if (!P) return Infinity;
    if (Q.alternatives) return Math.min(...Q.alternatives.map(q => objectRank(P, q)));
    if (P.alternatives) return Math.min(Infinity, ...P.alternatives.map(p => objectRank({ ...p, fromMain: P.fromMain, fromExtra: P.fromExtra, deck: P.deck }, Q)));
    let rank = 0;
    const monsterOnly = p => p.attributes?.length || p.types?.length || p.frames?.length || p.abilities?.length || p.tuner || ['level', 'rank', 'link', 'atk', 'def'].some(key => p.stats?.[key]);
    const kindsIn = p => p.kinds?.length ? p.kinds : [...new Set((p.refs || []).flatMap(ref => ref.kinds || []))].length ? [...new Set(p.refs.flatMap(ref => ref.kinds || []))] : monsterOnly(p) ? ['Monster'] : null;
    const pk = kindsIn(P), qk = kindsIn(Q);
    if (qk) { if (!pk) rank = 1; else if (!pk.some(kind => qk.includes(kind))) return Infinity; }
    for (const key of DESCRIBE_LISTS) if (Q[key]?.length) { const own = P[key] || []; if (!own.length) rank = 1; else if (!own.some(value => Q[key].includes(value))) return Infinity; }
    if (Q.tuner && !P.tuner) { if (P.not?.includes('tuner')) return Infinity; rank = 1; }
    for (const [key, bound] of Object.entries(Q.stats || {})) { const own = P.stats?.[key]; if (!own) rank = 1; else if (!rangesOverlap(own, bound)) return Infinity; else if (bound[0] !== '' && (own[0] === '' || +own[0] < +bound[0]) || bound[1] !== '' && (own[1] === '' || +own[1] > +bound[1])) rank = 1; }
    if (Q.refs?.length) {
      if (!P.refs?.length) rank = 1;
      else if (!P.refs.some(ref => Q.refs.some(q => ref.name === q.name || ref.mode === 'exact' && namePart(ref.name, q.name)))) return Infinity;
    }
    // The whole object and source must intersect Q (Gold Gadget cannot fetch a FIRE Level 4 Gadget).
    if (P.refs?.length) { const fit = Math.min(...P.refs.map(ref => describeRefFit(ref, Q, P))); return fit < Infinity && rank === 0 && Q.refs?.length ? 0 : fit; }
    // Narrowed another way ("1 Fairy monster" for FIRE): not what was asked. Exclusions and text conditions: the cards they
    // leave must meet Q (a catalog pass per object, so only for these few).
    if (rank !== 0 && (DESCRIBE_LISTS.some(key => P[key]?.length && !Q[key]?.length) || P.tuner && !Q.tuner)) return Infinity;
    if ((P.except || P.excluded?.length || P.not?.length || P.textHas?.length) && !describeIntersects(Q, P)) return Infinity;
    if (rank === 0) return 0;
    return 1;
  }
  // "searcher -fire": an effect whose object is only what is excluded (1 FIRE monster, "Dark Magician" for -dark).
  function objectExcluded(P, n) {
    if (!P) return false;
    if (P.alternatives) return P.alternatives.every(p => objectExcluded(p, n));
    const all = (list, set) => list?.length && list.every(value => set.has(value));
    if (all(P.kinds, n.kinds) || all(P.attributes, n.attributes) || all(P.types, n.types) || all(P.frames, n.frames) || all(P.abilities, n.abilities) || all(P.properties, n.properties) || n.tuner && P.tuner) return true;
    const exact = P.refs?.filter(ref => ref.mode === 'exact').map(ref => describeWords().names.get(describeKey(ref.label || ref.name))).filter(Boolean);
    return !!exact?.length && exact.length === P.refs.length && exact.every(card => describeExcluded(card, n));
  }
  let describeFits = null;
  const describeIndex = () => labDrain(describeIndexTask());
  function* describeIndexTask() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (describeFits?.cards !== cards || describeFits.size !== cards.length) {
      // The cards by each word of their names: a name part starts at a word of the name (namePart).
      const words = new Map();
      for (const card of cards) {
        if (card.name && !card.rush && !card.custom && card.hidden != 1 && card.card_type !== 'Skill') for (const name of indexedText(card).name) for (const word of new Set(name.split(/[^\p{L}\p{N}]+/u))) if (word) (words.get(word) || words.set(word, []).get(word)).push(card);
        yield* fetchCheckpoint();
      }
      describeFits = { cards, size: cards.length, words, members: new Map(), fits: new Map(), asked: new Map() };
    }
    return describeFits;
  }
  // Is there a card that fits both the object (with its exclusions: "1 non-Tuner monster", 'except "X"') and Q? Read over the
  // cards that fit Q, kept per Q, up to the first one: over the whole catalog per object, single cards took up to 285 ms (Node).
  function describeIntersects(Q, P) {
    const index = describeIndex(), qKey = JSON.stringify(Q), key = `${qKey}:${JSON.stringify({ ...P, describeWhere: undefined, clause: undefined })}`;
    if (index.fits.has(key)) return index.fits.get(key);
    let asked = index.asked.get(qKey);
    if (!asked) index.asked.set(qKey, asked = index.cards.filter(card => card.name && !card.rush && !card.custom && card.hidden != 1 && card.card_type !== 'Skill' && fetchRank(card, Q) < Infinity));
    const fit = asked.some(card => !(P.fromMain && extraDeckMonster(card)) && (!P.except || fetchRank(card, P.except) === Infinity) && fetchRank(card, { ...P, refs: [] }) < Infinity);
    index.fits.set(key, fit);
    return fit;
  }
  function describeRefFit(ref, Q, P = {}) {
    const cards = describeIndex().cards;
    // The members depend on the whole ref (its kinds, frames …), the fit on Q too (audit, 2026-10-31: keyed by name only, one
    // query changed the next one's results).
    // Without its label and index (where the name sits in that card's text), so every card naming it shares the entry.
    const refKey = ref ? JSON.stringify([ref.mode, ref.name, ref.nameMatch, ref.kinds, ref.frames, ref.properties, ref.tuner, ref.abilities, ref.types]) : 'null';
    const key = `${refKey}:${JSON.stringify({ ...P, refs: undefined, describeWhere: undefined, clause: undefined })}:${JSON.stringify(Q)}`;
    if (describeFits.fits.has(key)) return describeFits.fits.get(key);
    // The ref's cards once (its name in theirs: a few dozen), then per object the ones its other conditions leave. Read per
    // object over the name index, a first "revive fire monster" took 4–10 s (Node, catalog 787).
    let named = describeFits.members.get(refKey);
    if (!named) {
      // Candidates by the rarest word of the name (each word is a word of the card's name; the last may take an s or es):
      // by the first word, "The Phantom Knights" read every card with "the" (1 s live on DuelingBook, 2026-10-31).
      const seen = new Set(), words = ref ? ref.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean) : [], index = describeFits.words;
      const lists = words.map((word, i) => i < words.length - 1 ? index.get(word) || [] : [...new Set([word, word + 's', word + 'es'].flatMap(w => index.get(w) || []))]);
      // An archetype inside a longer word ("Memento" in "Mementotlan") is not a word of the name: every card is a candidate.
      const candidates = !ref || !['exact', 'archetype'].includes(ref.mode) || !lists.length || EMBEDDED_ARCHETYPES.has(ref.name) ? cards : lists.reduce((a, b) => b.length < a.length ? b : a);
      const bare = { refs: ref ? [ref] : [], kinds: null, frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], stats: {}, not: [] };
      // A mention is read straight from the texts: fetchRank over the whole catalog took about a second live.
      const fits = ref?.mode === 'mention' ? card => indexedText(card).effect.some(s => s.includes(`"${ref.name}"`)) : card => !ref || fetchRank(card, bare) < Infinity;
      named = candidates.filter(card => card.name && !card.rush && !card.custom && card.hidden != 1 && card.card_type !== 'Skill' && fits(card) && !seen.has(card.name) && seen.add(card.name));
      describeFits.members.set(refKey, named);
    }
    const members = named.filter(card => !(P.fromMain && extraDeckMonster(card)) && (!P.except || fetchRank(card, P.except) === Infinity) && fetchRank(card, { ...P, refs: ref ? [ref] : [] }) < Infinity);
    const fit = members.filter(card => fetchRank(card, Q) < Infinity).length, rank = !fit ? Infinity : fit === members.length ? 0 : 1;
    describeFits.fits.set(key, rank);
    return rank;
  }
  // The card's text, sentence by sentence, for a concept read from the whole text (category / test).
  function describeSentence(card, pattern) {
    const flavor = card.card_type === 'Monster' && String(card.monster_color) === 'Normal';
    for (const sentence of quoteText((flavor ? '' : card.effect) + '\n' + card.pendulum_effect).split(/(?<=[.])\s+|\n+/)) if (pattern.test(normalize(sentence).replace(/graveyard/g, 'gy'))) return sentence.trim();
    return '';
  }
  // The clause to show, with the clause before when it says what "it" is ("Target 1 monster in your GY … Special Summon it").
  const unmaskClause = (card, clause) => {
    const { names, clauses } = cardClauses(card), at = clauses.indexOf(clause), unmask = text => text.replace(/"§(\d+)§"/g, (m, n) => `"${names[n]}"`);
    const referred = at > 0 && /^\s*(?:(?:you can|and|then)\s+)?\w+(?:\s+summon)?\s+(?:it|them|that|those)\b/i.test(clause);
    return referred ? `${unmask(clauses[at - 1])} … ${unmask(clause)}` : unmask(clause);
  };
  // Resolved benefits, in their own sentence (Solemn Wishes gains LP; Aromage Jasmine reacts to it).
  function describeBenefit(card, key) {
    const text = normalize((card.card_type === 'Monster' && String(card.monster_color) === 'Normal' ? '' : card.effect) + '\n' + (card.pendulum_effect || '')).replace(/graveyard/g, 'gy');
    if (key === 'floodgate') return describeFloodgate(text);
    if (key === 'extender') {
      if (card.card_type !== 'Monster') return '';
      const action = describeActions(card).find(a => a.verb === 'summon' && a.self && /\b(?:hand|gy|banish)/i.test(a.where) && !/damage step|damage calculation|battle damage|declares (?:an?|a direct) attack|attack declaration|an attack is declared|during your end phase|when you take[^.;]*opponent|destroyed[^.;]*opponent|opponent's (?:turn|battle phase)|your opponent (?:activates|destroys)|destroyed by (?:battle|an opponent)|to your opponent's (?:field|side)/i.test(a.effect.text));
      return action ? unmaskClause(card, action.clause) : '';
    }
    return text.split(/[.\n]+/).find((line, i, lines) => {
      if (key === 'gain') return [...line.matchAll(/\bgains?\s+(?:(?:\d+|that much|that many|that amount of|the same (?:amount|number) of|an? (?:amount|number) of)\s+)?(?:lp|life points)\b/g)].some(m => !/\b(?:if|when|whenever|each time)\b[^,;:]*$|\b(?:your opponent|they|he\/she)\s+(?:(?:can |will |would )?(?:choose to )?)$/i.test(line.slice(0, m.index)));
      if (key === 'protect') {
        if (/^\s*this effect cannot be negated/.test(line) && /cannot (?:special |normal |pendulum )?summon|you can only special summon/.test(lines[i - 1] || '')) return false;
        line = line.replace(/\([^)]*(?:even if|unaffected)[^)]*\)/g, '');
        if (/cannot (?:special |normal |pendulum )?summon/.test(line)) line = line.replace(/\(this effect cannot be negated\)/g, '');
        if (/unaffected by ["“]?necrovalley|your opponent's[^;:]* (?:cannot be|is unaffected)|that (?:monster|target) cannot be destroyed.*battle.*and.*(?:damage|atk)/.test(line)) return false;
        return /\bcannot be (?:destroyed|targeted|negated)\b|\bunaffected by\b|\bcannot target (?:this card|it|[^.;:]*you control)\b|\bwould be destroyed[^.]*instead\b/.test(line) && !/\b(?:opponent controls|opponent's monster)[^.;]*\b(?:cannot be destroyed|unaffected)\b/.test(line);
      }
      if (key === 'quick') return card.card_type === 'Monster' && /\bquick effect\b|\bduring either player's turn\b|\bthis effect can be activated during either player's turn\b/.test(line);
      if (key === 'token') return /\bspecial summon(?:s|ing)?\b[^.;:]*\btokens?\b/.test(line) && !/^(?:if|when|you cannot|neither player can)\b[^:;]*special summon(?:s|ing)?\b/.test(line);
      if (key === 'burn') return /\binflicts? (?:\d+ (?:points of )?damage|damage (?:to (?:your opponent|each player|both players) )?equal to)|\byour opponent (?:takes|loses) \d+ (?:damage|lp|life points)/.test(line);
      return false;
    }) || '';
  }
  // Concepts read from a sentence of the card (describeBenefit), not from its actions.
  const DESCRIBE_SENTENCE_KEYS = ['floodgate', 'gain', 'protect', 'extender', 'quick', 'token', 'burn'];
  // The new removal terms require an object on the field. Destroying or Tributing a card normally implies the field;
  // a card banished/sent without a source might instead be in the hand, excavated from the Deck, or attached as material.
  function describeFieldRemoval(action) {
    const object = action.object;
    if (action.self || action.unknown || /\b(?:excavated|materials?|counters?)\b/i.test(object.split(/\b(?:with|whose|equal to|up to the number)\b/i)[0])) return false;
    if (/\b(?:on|from|in) (?:the|their|your opponent's|either) (?:side of the )?(?:field|(?:monster|pendulum|spell [&/] trap) zones?)\b|\b(?:your opponent (?:currently )?controls|they control|face-up|face-down defense position|attacking monster|equipped monster)\b/i.test(object)) return true;
    return ['destroy', 'tribute', 'control'].includes(action.verb) && !describeGyOwner(object);
  }
  // Read the count at the head of the resolved object. A Level, ATK threshold or destination later is not a count.
  function describeSingleRemoval(action) {
    const object = action.object.trim().replace(/^the (?=1\b)/i, '');
    return !action.all && /^(?:up to )?(?:1|one|an?|that|the targeted|the attacking|the attacked|the equipped)\s/i.test(object)
      && !/\b(?:1 (?:or more|(?:to|or) \d+)|and (?:another|(?:up to )?(?:\d+|one|two|three|an?))|from each (?:side|field))\b/i.test(object)
      && !/\b(?:cards|monsters|targets|counters)\b/i.test(object.split(/\b(?:with|whose|that has|equal to|except|on|from|to|you control|your opponent controls)\b/i)[0]);
  }
  function describeBackrowObject(action) {
    const kinds = action.phrase?.kinds;
    if (kinds?.length) return kinds.includes('Spell') || kinds.includes('Trap');
    return /^\s*(?:(?:up to|any number of|as many|all|each|every|that|those|one|an?|other|set|face-up|face-down|targeted|\d+) ){0,6}(?:cards?|spells?|traps?)\b/i.test(action.object);
  }
  // How a card does one concept of the query: { rank, text } (the clause, to show), or null.
  function conceptHit(card, part, query = '') {
    const { concept } = part, sources = part.sources.length ? part.sources : concept.from ? [concept.from] : [];
    const from = where => sources.every(place => DESCRIBE_SOURCES[place](where));
    // A card named: how the effect names it (fetchRank: 0 by name … 3 by Type or stats). Else the object asked, without what is excluded.
    const objectOf = phrase => !phrase ? (part.target || part.spec ? Infinity : 0) : part.target ? (() => { if (sources.includes('deck') && extraDeckMonster(part.target)) return Infinity; const r = fetchRank(part.target, phrase); return r === Infinity ? Infinity : r <= 1 ? 0 : r === 2 ? 0.5 : 1; })()
      : part.not && objectExcluded(phrase, part.not) ? Infinity : objectRank(phrase, part.spec);
    let best = null;
    // Also the best per effect, for "pops … then special summons" (both in one effect); note: why it comes after.
    const byEffect = new Map(), occurrences = new Map();
    const keep = (rank, text, self = false, effect = null, note = '', position, action) => {
      if (rank === Infinity) return;
      if (!best || rank < best.rank) best = { rank, text, self, note };
      if (effect && (!byEffect.has(effect) || rank < byEffect.get(effect).rank)) byEffect.set(effect, { rank, text, self, note, position, action });
      if (effect && Number.isFinite(position) && /\bthen\b/i.test(query)) {
        if (!occurrences.has(effect)) occurrences.set(effect, []);
        occurrences.get(effect).push({rank,text,self,note,position});
      }
    };
    const side = action => !how.owner || action.owner === how.owner ? '' : how.owner === 'both' ? (action.all ? '' : 'one card') : 'either side';
    // How the action acts against how the query asked: whose card (asked: either side comes after; a concept's own default,
    // "removal" for the opponent's, takes either side as it is), targeting, cost, all of a kind, itself, field only.
    const how = part.how || {}, want = how.owner || concept.owner;
    const fit = action => {
      if (part.when?.length && !part.when.every(when => when.test.test(describeWhenText(action)))) return Infinity;
      if (how.itself && !action.self) return Infinity;
      if (how.targets != null && !!action.targets !== how.targets) return Infinity;
      if (how.cost != null && !!action.cost !== how.cost) return Infinity;
      if ((how.all || concept.all) && !action.all) return Infinity;
      if (concept.field && (action.unknown || !part.sources.length && ['gy', 'hand', 'deck', 'banished', 'extra'].some(place => DESCRIBE_SOURCES[place](action.where || '')))) return Infinity;
      if (want === 'both') return action.owner !== 'either' ? Infinity : action.all ? 0 : 1;
      if (!want || action.owner === want) return 0;
      if (action.owner === 'either' || !action.owner) return how.owner ? 1 : 0;
      return Infinity;
    };
    if (concept.key === 'kaiju') {
      const text = describeKaiju(card);
      // The Kaiju cards' own support comes after (Interrupted Kaiju Slumber, Kaiju Capture Mission).
      if (text) keep(0, text); else if (describeKey(card.name).includes('kaiju') || /"kaiju"/i.test(card.effect || '')) keep(1, describeSentence(card, /kaiju/));
    } else if (concept.key === 'breaker') {
      // A board breaker (user, 2026-11-18) dismantles the opponent's board with no set-up of its own, one card or all: Raigeki,
      // Dark Hole, Evenly Matched, Lightning Storm, Cosmic Cyclone, Gordian Slicer, Ultimate Slayer, the kaijus. Removal or control
      // of the opponent's cards on the field, mass negation, their monsters as material, from a Spell or Trap played on its own
      // (not a reply to an attack, a Summon or a destruction: Mirror Force, Torrential Tribute) or a Main Deck monster used from
      // the hand (Nibiru); not a monster's effect on the field nor an Extra Deck monster. The query's targeting and places hold.
      const fits = text => !!text && (how.targets == null || /\btarget/i.test(text) === how.targets) && part.sources.every(place => DESCRIBE_SOURCES[place](text));
      const sub = key => conceptHit(card, { concept: DESCRIBE_CONCEPTS.find(c => c.key === key), sources: part.sources, group: describeGroup(), spec: null, how: { ...how, labels: [] } }, query);
      const reply = condition => /\bwhen\b|\bwhenever\b|\battack|\bis (?:normal |special |tribute |flip )?summoned\b|\bwould be summoned\b|\bdestroyed\b|\bsent to\b|\bdamage\b|\bresponse\b|\bleaves the field\b/i.test(condition || '');
      const handy = text => /\bfrom (?:your|the) hand\b|\bdiscard this card\b|\breveal this card\b|\bthis card (?:is )?in your hand\b/i.test(text);
      const easy = text => card.card_type !== 'Monster' || !extraDeckMonster(card) && handy(text);
      const kaiju = !extraDeckMonster(card) && fits(describeKaiju(card)) && describeKaiju(card);
      if (kaiju) keep(0, kaiju);
      else {
        for (const key of ['wipe', 'removal', 'control']) {
          for (const [effect, hit] of sub(key)?.byEffect || []) if (!reply(effect.condition) && easy(`${effect.condition || ''} ${effect.text || ''}`)) keep(0, hit.text);
          if (best) break;
        }
        if (!best) { const mass = describeSentence(card, { test: line => DESCRIBE_BREAKS.some(re => re.test(line)) && fits(line) && !reply((line.match(/^([^:;]*):/) || [])[1]) && easy(line) }); if (mass) keep(0, mass); }
      }
    }
    else if (DESCRIBE_SENTENCE_KEYS.includes(concept.key)) { const text = describeBenefit(card, concept.key); if (text) keep(0, text); }
    else if (concept.category) { if (categoriesOf(card).has(concept.category)) keep(0, describeSentence(card, concept.mark)); }
    else if (concept.test) { const text = normalize((card.card_type === 'Monster' && String(card.monster_color) === 'Normal' ? '' : card.effect) + '\n' + card.pendulum_effect).replace(/graveyard/g, 'gy'); if (concept.test.test(text)) keep(0, describeSentence(card, concept.test)); }
    else if (concept.action) {
      for (const action of describeActions(card)) {
        if (action.verb !== concept.action || !action.phrase || !from(action.where.replace(concept.action === 'add' ? /\bto (?:your|the|their|its owner's) hand\b/gi : /^$/, ' '))) continue;
        if (concept.action === 'summon' && sources.includes('gy') && action.phrase?.fromExtra) continue;
        if (concept.action === 'add' && /\byour opponent\s+(?:can |may )?adds?\b/i.test(action.clause)) continue;
        if (concept.action === 'add' && !/\bto (?:your|the|their|its owner's) hand\b/i.test(action.where)) continue;
        // A card that revives (searches …) itself comes after the ones that do it for other cards (Nine-Tailed Fox for "revive fire monster").
        keep(objectOf(action.phrase) + (action.self && !how.itself ? 1 : 0) + fit(action), unmaskClause(card, action.clause), action.self, action.effect, side(action), action.position, action);
      }
    } else {
      const verbs = [].concat(concept.verbs || concept.verb);
      for (const action of describeActions(card)) {
        // Banishing or Tributing this card is a way to do it (A/D Changer, Photon Lizard); other verbs on itself only when asked
        // ("destroys itself"), or after the others for your own cards.
        if (!verbs.includes(action.verb) || action.self && !['banish', 'tribute'].includes(action.verb) && !how.itself && want !== 'own' || (how.to || concept.to) && action.to !== (how.to || concept.to) || !from(action.where)) continue;
        let subject = action;
        if (concept.key === 'gyhate' && ['banish', 'return', 'gyReturn'].includes(action.verb)) {
          const owner = describeGyOwner(action.where);
          if (!owner || action.self) continue;
          subject = { ...action, owner };
        }
        const extra = fit(subject) + (action.self && !how.itself && !['banish', 'tribute'].includes(action.verb) ? 1 : 0);
        if (extra === Infinity) continue;
        // "pop backrow" must be able to remove opposing backrow (Harpie Conductor only destroys yours).
        const backrow = concept.key === 'backrow' || concept.key === 'destroy' && /\bbackrow\b/i.test(query);
        if (backrow && /\byou control\b|\bin your (?:spell [&/] trap|pendulum) zone/i.test(action.object) && !/\b(?:your opponent controls|on the field)\b/i.test(action.object)) continue;
        if (backrow && /\bdestroy (?:that|the) card you control\b/i.test(action.clause)) continue;
        if (['spot', 'backrow', 'nondestroy'].includes(concept.key) && !describeFieldRemoval(action)) continue;
        if (concept.key === 'spot' && !describeSingleRemoval(action)) continue;
        if (concept.key === 'backrow' && !describeBackrowObject(action)) continue;
        if (concept.key === 'monsternegate' && action.phrase?.kinds && !action.phrase.kinds.includes('Monster')) continue;
        // A negation of any card or effect fits "negate spell" as well, after the ones that name Spells.
        if (concept.verb === 'negate') { if (concept.any && !action.any) continue; keep(extra + (concept.any ? 0 : action.any ? (part.spec ? 1 : 0) : objectRank(action.phrase, part.spec)), unmaskClause(card, action.clause), false, action.effect, side(action), action.position); }
        else keep(extra + (concept.verb === 'draw' ? 0 : objectOf(action.phrase)), unmaskClause(card, action.clause), false, action.effect, side(subject), action.position, action);
      }
    }
    if (best && part.group.words.length && !part.target && !part.group.words.every(word => describeKey(best.text).includes(word))) best = null;
    if (best) Object.assign(best, {byEffect, occurrences});
    return best;
  }
  // A card against a read query: { rank: the sum of its parts' ranks (Infinity: no match), why: [{ label, text }] }.
  function describeRank(card, read) {
    if (read.player) return playerRank(card,read.player);
    const why = [], { self } = read;
    let total = 0;
    if (self.spec && fetchRank(card, self.spec) === Infinity) {
      // An archetype also finds the cards that name it ("Branded" support), after its members.
      const rest = { ...self.spec, refs: [] }, plain = !rest.kinds && !rest.frames.length && !rest.attributes.length && !rest.types.length && !Object.keys(rest.stats).length;
      const quoted = self.spec.refs.length && !self.card && indexedText(card).effect.some(s => self.spec.refs.some(ref => s.includes(`"${ref.name}"`)));
      if (!quoted || !plain && fetchRank(card, rest) === Infinity) return { rank: Infinity, why };
      why.push({ label: `Mentions ${self.spec.refs.map(ref => `“${ref.label}”`).join(' or ')}`, text: '' });
      total = 1;
    }
    if (describeExcluded(card, self.exclude)) return { rank: Infinity, why };
    if (!self.card && self.words.length) {
      const text = indexedText(card), hit = self.words.every(word => text.name.some(name => describeKey(name).includes(word)) || text.effect.some(s => describeKey(s).includes(word)));
      if (!hit) return { rank: Infinity, why };
    }
    for (const concept of self.not.concepts) if (conceptHit(card, { concept, sources: [], group: describeGroup(), spec: null })) return { rank: Infinity, why };
    // A condition with no effect asked ("if this card is special summoned"): any effect of the card under it.
    if (read.conditions?.length && !read.parts.some(part => !part.concept.test && !part.concept.category && ![...DESCRIBE_SENTENCE_KEYS, 'kaiju', 'breaker'].includes(part.concept.key))) {
      const { effects } = cardClauses(card), effect = effects.find(e => read.conditions.every(when => when.test.test(normalize(e.condition || '').replace(/graveyard/g, 'gy'))));
      if (!effect) return { rank: Infinity, why };
      why.push({ label: read.conditions.map(when => when.label).join(', '), text: effect.text.replace(/"§(\d+)§"/g, '"…"') });
    }
    // Each effect asked must be there; of alternatives ("search or special summon", anyOf) the best one will do.
    const hits = [], used = [], seen = new Set();
    read.parts.forEach((part, i) => {
      if (part.anyOf == null) { used.push({ part, hit: conceptHit(card, part, read.raw) }); return; }
      if (seen.has(part.anyOf)) return;
      seen.add(part.anyOf);
      const choices = read.parts.filter(other => other.anyOf === part.anyOf).map(other => ({ part: other, hit: conceptHit(card, other, read.raw) })).filter(c => c.hit);
      used.push(choices.sort((a, b) => a.hit.rank - b.hit.rank)[0] || { part, hit: null });
    });
    if (used.some(u => !u.hit)) return { rank: Infinity, why };
    hits.push(...used.map(u => u.hit));
    // "then" between effects (user, 2026-11-11: "pops opponent's card then special summons", Gandora-G): both in one effect of the
    // card first; a card that does them in different effects comes after.
    // A concept read from a sentence (burn, protection, Tokens …) is not tied to an effect, so neither "then" nor a condition
    // can be confirmed for it: such a card comes after the confirmed ones (Codex review: "search then burn", Trickstar Candina).
    if ((read.together || read.conditions?.length) && hits.some(hit => !hit.byEffect.size)) total += 2;
    const chained = read.together && hits.filter(hit => hit.byEffect.size);
    if (chained?.length >= 2) {
      let best = null;
      for (const effect of chained[0].byEffect.keys()) {
        if (!chained.every(hit => hit.byEffect.has(effect))) continue;
        let choices = chained.map(hit => hit.byEffect.get(effect));
        if (/\bthen\b/i.test(read.raw)) {
          // Only occurrences that matched the requested object count. A condition
          // mentioning a Summon cannot establish that this effect Summons first.
          let position = -1;
          choices = [];
          for (const hit of chained) {
            const next = hit.occurrences.get(effect)?.find(candidate => {
              if (candidate.position <= position) return false;
              return position < 0 || /;|\bthen\b|\band if you do\b/i.test(effect.text.slice(position,candidate.position));
            });
            if (!next) break;
            const simultaneous = position >= 0 && !/;|\bthen\b/i.test(effect.text.slice(position,next.position));
            choices.push(simultaneous ? {...next,note:'if you do · simultaneous'} : next);
            position = next.position;
          }
          if (choices.length !== chained.length) continue;
        }
        const sum = choices.reduce((n, hit) => n + hit.rank, 0);
        if (!best || sum < best.sum) best = { sum, choices };
      }
      if (best) chained.forEach((hit,i) => Object.assign(hit, best.choices[i]));
      else total += 2;
    }
    used.forEach(({ part, hit }) => {
      total += hit.rank;
      why.push({ label: part.concept.label + (hit.self ? ' (itself)' : hit.note ? ` (${hit.note})` : hit.rank >= 1 ? ' (also other cards)' : ''), text: hit.text });
    });
    return { rank: total, why, focus: describeFocus(card, read, used) };
  }
  // Reuse the same PSCT sentences as the action reader. Older prints sometimes put
  // an activation condition or payment in its own sentence before the resolution.
  function describeEffectInfo(card) {
    const entry = indexedText(card);
    if (entry.describeEffects) return entry.describeEffects;
    const { names, effects } = cardClauses(card), info = new Map();
    let previous = '';
    for (const effect of new Set(effects)) {
      const text = normalize(effect.text.replace(/§(\d+)§/g, (_, n) => names[n])).replace(/graveyard/g, 'gy');
      const activation = text.split(';', 1)[0].split(':').at(-1);
      const cost = text.includes(';') && !/^\s*(?:you can )?target\b/i.test(activation);
      const priorCost = /^(?:pay|discard|reveal) \d+\b/i.test(previous);
      const priorSetup = priorCost || /^activate (?:only |this card )?(?:if|when)\b/i.test(previous);
      const setup = Number(cost) + Number(priorSetup) + Number(!!effect.condition)
        + (text.match(/\b(?:if|while|unless|except|that targets|that destroys)\b(?! you do)/gi) || []).length;
      info.set(effect, { text, setup, cost: cost || priorCost });
      previous = text;
    }
    return entry.describeEffects = info;
  }
  // Compare evidence only within an existing rank. Count a concept once per effect,
  // and use only occurrences that earned its best rank for this card.
  function describeFocus(card, read, used) {
    if (!used.length) return;
    const info = describeEffectInfo(card);
    const effects = new Map();
    for (const { part, hit } of used) {
      let witnesses = hit.byEffect;
      // Sentence concepts (LP gain, protection, etc.) also have a witness, but
      // do not participate in the primary rank's ordered-action checks.
      if (!witnesses.size && hit.text) {
        const proof = normalize(hit.text).replace(/graveyard/g, 'gy').split(' … ').at(-1).replace(/^[●\s]+|[.\s]+$/g, '');
        witnesses = [];
        for (const [effect, { text }] of info) {
          const at = text.indexOf(proof);
          if (at < 0) continue;
          const pattern = part.concept.mark || part.concept.test;
          const position = pattern ? proof.search(pattern) : 0;
          const before = text.slice(0, at + Math.max(position, 0));
          witnesses.push([effect, { rank: hit.rank, before }]);
        }
      }
      for (const [effect, match] of witnesses) {
        if (match.rank !== hit.rank) continue;
        let evidence = effects.get(effect);
        if (!evidence) effects.set(effect, evidence = { count: 0, main: 0, specific: 0 });
        evidence.count++;
        const clause = match.text || hit.text;
        if (part.concept.key === 'negate' && read.wantsActivation) {
          if (!/\bnegate (?:the |its |that )?activation\b/i.test(clause)) evidence.specific++;
          if (read.spellActivation && !/\b(?:a spell card is activated|activates a spell card|activation of (?:a|your opponent's) spell card)\b/.test(info.get(effect).text)) evidence.specific++;
        }
        if (part.concept.key === 'destroy' && part.how.all && part.how.owner === 'opponent') {
          const unrestricted = /^\s*(?:all|every|each) (?:monsters?|cards?|spells?(?:\s*(?:\/|and|&)\s*traps?)?|traps?) your opponent (?:currently )?controls?\b(?! with| that)/i;
          if (!unrestricted.test(match.action?.object || '')) evidence.specific++;
          evidence.paid = info.get(effect).cost;
        }
        if (read.singleObject && match.action) {
          if (match.action.all || /^\s*(?:[2-9]|any number)\b/i.test(match.action.object)) evidence.specific++;
          if (part.spec?.kinds?.some(kind => !match.action.phrase?.kinds?.includes(kind))) evidence.specific++;
          if (read.singleObject === 'card' && match.action.phrase?.kinds?.length === 1) evidence.specific++;
        }
        const before = match.before ?? (Number.isFinite(match.position) ? effect.text.slice(0, match.position) : null);
        if (before === null) continue;
        // Both a leading cost and the first action at resolution can be requested.
        const lead = before.slice(Math.max(before.lastIndexOf(':'), before.lastIndexOf(';')) + 1);
        if (/^\s*(?:you (?:can|may)\s*)?$/i.test(lead)) evidence.main++;
      }
    }
    let best;
    for (const [effect, evidence] of effects) {
      let { setup } = info.get(effect);
      // The event requested by the player is part of the match, not extra setup.
      if (read.spellActivation && /^(?:when (?:a spell card is activated|your opponent activates a spell card))$/i.test(effect.condition)) setup--;
      const candidate = { ...evidence, setup, sole: info.size === 1 };
      if (!best || compareFocus(candidate, best) < 0) best = candidate;
    }
    return best;
  }
  function compareFocus(a, b) {
    return (b?.count || 0) - (a?.count || 0) || (a?.specific || 0) - (b?.specific || 0)
      || Number(!!a?.paid) - Number(!!b?.paid) || (b?.main || 0) - (a?.main || 0)
      || (a?.setup || 0) - (b?.setup || 0) || Number(!!b?.sole) - Number(!!a?.sole);
  }
  // The player index already has the normalized words for each sentence and
  // fragment. Inspect those spans only if two of its weighted scores actually tie.
  function playerFocus(card, query) {
    const terms = query.focusTerms ||= [...query.terms.keys()].filter(term => !term.includes(' ') && !term.startsWith('@'));
    let best = null;
    if (!terms.length) return best;
    const index = playerIndex(), doc = index?.docs.get(card);
    if (doc === undefined) return best;
    const { spanStarts, spanKinds, tokenStarts, tokens, proofs } = index;
    const wordIds = terms.map(term => index.termIds.get(term));
    const end = spanStarts[doc + 1];
    let countClauses = 0;
    for (let at = spanStarts[doc] + 2; at < end; at++) {
      // Only a complete effect can establish its leading action and its setup.
      if (spanKinds[at] !== PLAYER_CLAUSE) continue;
      countClauses++;
      let count = 0;
      for (const word of wordIds) {
        for (let t = tokenStarts[at]; t < tokenStarts[at + 1]; t++) {
          if (tokens[t] === word) { count++; break; }
        }
      }
      if (!count) continue;
      const proof = proofs[at];
      const resolution = proof.split(/[:;]/).at(-1).trim().replace(/^you can /i, '');
      const main = terms.includes(playerTerms(resolution)[0]) ? 1 : 0;
      const setup = Number(proof.includes(':')) + Number(proof.includes(';') && !/(?:^|:)\s*(?:you can )?target\b/i.test(proof));
      const candidate = { count, main, setup };
      if (!best || compareFocus(candidate, best) < 0) best = candidate;
    }
    if (best) best.sole = countClauses === 1;
    return best;
  }
  function compareDescribe(a, b, ah, bh, order, descending, read) {
    if (ah.rank !== bh.rank) return ah.rank - bh.rank;
    if (read.player) {
      if (ah.focus === undefined) ah.focus = playerFocus(a, read.player);
      if (bh.focus === undefined) bh.focus = playerFocus(b, read.player);
    }
    const rank = compareFocus(ah.focus, bh.focus);
    if (rank) return rank;
    const phrase = card => indexedText(card).effect.some(text => read.exactPhrase.test(text));
    const length = card => (card.effect?.length || 0) + (card.pendulum_effect?.length || 0);
    return Number(bh.phrase ??= phrase(b)) - Number(ah.phrase ??= phrase(a)) || length(a) - length(b)
      || compareCards(a, b, order, descending);
  }
  let describeCache = null, describePreparation = null, describeWarmup = null;
  const DESCRIBE_SLICE_MS = 2;
  function describeRead(raw, usePlayerIndex = true) {
    const cards = window.Cards, size = cards?.length, version = window.cards_fingerprint;
    if (describeCache?.raw === raw && describeCache.cards === cards && describeCache.size === size &&
      describeCache.version === version && describeCache.usePlayerIndex === usePlayerIndex) return describeCache.read;
    const read = readDescribe(raw, usePlayerIndex);
    read.phrase = normalize(raw).trim();
    const escaped = read.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    read.exactPhrase = new RegExp('(?:^|[^\\p{L}\\p{N}])' + escaped + '(?:$|[^\\p{L}\\p{N}])', 'u');
    read.wantsActivation = /\bactivation\b/.test(read.phrase);
    read.spellActivation = read.wantsActivation && /\bspell\b/.test(read.phrase) && !/\btrap\b/.test(read.phrase);
    read.singleObject = read.phrase.match(/\b(?:destroy|return|banish) (?:a|one|1) (card|monster|spell|trap)\b/)?.[1];
    describeCache = { raw, cards, size, version, usePlayerIndex, read };
    return read;
  }
  function* describeBaseTask(cards) {
    yield* labPrepareReferences(cards);
    const words = yield* describeWordsTask();
    yield* playerSpellingsTask(words);
  }
  function* describeObjectsTask(cards) {
    yield* quoteIndexTask(cards); yield* listedIndexTask(cards); yield* ritualDeckTask(cards); yield* describeIndexTask();
  }
  function* prepareDescribe(cards, objects = false) {
    if (!currentDescribeCatalog(describePreparation)) {
      if (describePreparation?.cards === cards && describePreparation.version !== window.cards_fingerprint) {
        describeVocab = describeFits = referenceWords = archetypeIndex = quoteIndex = listedIndex = ritualDeckIndex = null;
      }
      describePreparation = { cards, size: cards.length, version: window.cards_fingerprint,
        base: describeBaseTask(cards), objects: describeObjectsTask(cards) };
    }
    // The early search can advance the same base build even while a warm-up timer is pending.
    const task = objects ? describePreparation.objects : describePreparation.base;
    while (!task.next().done) yield;
  }
  function* warmDescribeTask(cards) {
    yield* prepareDescribe(cards);
    yield* prepareDescribe(cards, true);
    yield* playerCatalogTask();
  }
  function refreshDescribe() {
    if (!query?.described?.pendingPlayer || query.describe.trim() !== controls.describe?.value.trim() ||
      !active || window.currentLabel !== 'deck_constructor' || fetchJob || debounce || !playerIndex()) return;
    run(true);
  }
  function warmDescribe() {
    const cards = window.Cards, version = window.cards_fingerprint;
    if (!version || !Array.isArray(cards) || !cards.length || playerIndex() || currentDescribeCatalog(describeWarmup)) return;
    playerCatalog = null;
    const work = describeWarmup = { cards, size: cards.length, version, task: warmDescribeTask(cards) };
    // Give input priority where the task scheduler is available. The channel fallback
    // yields between chunks and periodically lets timer callbacks run as well.
    const scheduler = window.scheduler;
    const channel = !scheduler?.postTask && typeof MessageChannel === 'function' ? new MessageChannel() : null;
    const close = () => { channel?.port1.close(); channel?.port2.close(); };
    let slices = 0;
    const schedule = () => {
      if (scheduler?.postTask) scheduler.postTask(slice, { priority: 'background' });
      else if (channel && ++slices % 32) channel.port2.postMessage(null);
      else setTimeout(slice, 0);
    };
    const slice = () => {
      if (describeWarmup !== work || !currentDescribeCatalog(work)) {
        if (describeWarmup === work) describeWarmup = null;
        close();
        return;
      }
      fetchSlice = { deadline: performance.now() + DESCRIBE_SLICE_MS };
      let finished;
      try { finished = work.task.next().done; }
      catch (error) { close(); describeWarmup = null; throw error; }
      finally { fetchSlice = null; }
      if (!finished) schedule();
      else {
        close();
        describeWarmup = null;
        setTimeout(refreshDescribe, 0);
      }
    };
    if (channel) channel.port1.onmessage = slice;
    schedule();
  }
  // A description's matches, in a search's slices (startFetchJob): reading the card texts the first time, and objects checked
  // against the catalog (describeRefFit) took 1–4 s a query in Node, catalog 787. found: card → describeRank.
  const describeTask = (raw, usePlayerIndex = true) => function* (progress) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [], found = new Map();
    progress.total = cards.length;
    yield* prepareDescribe(cards);
    const read = describeRead(raw, usePlayerIndex);
    if (read.parts.length || read.player?.binding?.target) yield* prepareDescribe(cards, true);
    if (read.player) yield* playerScoresTask(read.player);
    // The cards that fit each object asked (describeIntersects), ahead in slices too.
    for (const part of read.parts) {
      const qKey = part.spec && JSON.stringify(part.spec);
      if (!qKey || describeFits.asked.has(qKey)) continue;
      const asked = [];
      for (const card of cards) { if (card.name && !card.rush && !card.custom && card.hidden != 1 && card.card_type !== 'Skill' && fetchRank(card, part.spec) < Infinity) asked.push(card); yield* fetchCheckpoint(); }
      describeFits.asked.set(qKey, asked);
    }
    if (read.active) for (const card of cards) {
      if (card.name && !card.rush) found.set(card, describeRank(card, read));
      progress.done++; yield* fetchCheckpoint();
    }
    return { cards, size: cards.length, found, usePlayerIndex, pendingPlayer: read.pendingPlayer };
  };
  // Summon Lab: which Fusion, Synchro, Xyz and Link Monsters chosen monsters can make, read from each
  // Extra Deck monster's material line. The line is parts joined by "+" ("1 Tuner + 1+ non-Tuner monsters");
  // a part may offer alternatives (""Red-Eyes Black Dragon" or 1 Dragon Effect Monster", "2+ Tuners or 1
  // Tuner Synchro Monster"). Each alternative has a count, a card-text phrase, checks on where the material
  // is ("in the hand": a Main Deck monster; "Special Summoned from the Extra Deck": an Extra Deck monster or
  // a Pendulum), rules over the materials it gets ("with the same Attribute but different Types") and, for
  // "Exactly these", what it must include ("2+ monsters, including a Link Monster"). Brackets share the
  // outer phrase: "2 monsters (Synchro and/or Xyz)", "4 Dragon monsters (1 Fusion, 1 Synchro, 1 Xyz, and
  // 1 Pendulum)". Heuristic, like the rest of the reading.
  // The catalog prints these as 0, but their unconditional text gives the actual Level/Rank.
  function labMaterial(card) {
    const entry = indexedText(card);
    if (entry.materialScale === undefined) entry.materialScale = Number(quoteText(card.effect).match(/This card's original (?:Level|Rank) is always treated as (\d+)/i)?.[1]) || 0;
    if (!entry.materialScale || Number(card.level) === entry.materialScale) return card;
    return entry.labMaterial ||= { ...card, level: entry.materialScale };
  }
  const labItemValue = item => item && typeof item === 'object' ? 'any=' + encodeURIComponent(JSON.stringify(item)) : String(item);
  function labGenericLabel(spec) {
    const range = (label, bounds) => !bounds ? '' : bounds[0] == null ? `${label} ${bounds[1]} or lower` : bounds[1] == null ? `${label} ${bounds[0]}+` : bounds[0] === bounds[1] ? `${label} ${bounds[0]}` : `${label} ${bounds[0]}–${bounds[1]}`;
    const words = [spec.where === 'hand' ? 'in-hand' : spec.where === 'field-down' ? 'face-down' : spec.where === 'field-up' ? 'face-up' : '',
      (spec.attributes || []).join('/'), range('Lv', spec.level), range('Link', spec.link).replace('Link ', 'Link-'),
      (spec.kinds || []).filter(kind => kind !== 'Link' || !spec.link).join('/'), (spec.types || []).join('/'), spec.archetype ? `“${spec.archetype}”` : '',
      spec.tuner === true ? 'Tuner' : spec.tuner === false ? 'non-Tuner' : '', range('ATK', spec.atk), range('DEF', spec.def)].filter(Boolean);
    return 'any ' + words.join(' ') + (words.length === 1 && spec.tuner === true ? '' : (words.length ? ' monster' : 'monster'));
  }
  function fitsGeneric(card, spec) {
    const color = String(card.monster_color), link = color.includes('Link');
    if (!fitsKind(card, { frames: spec.kinds || [] }) || typeof spec.tuner === 'boolean' && String(card.ability).includes('Tuner') !== spec.tuner) return false;
    if (spec.attributes?.length && !spec.attributes.includes(card.attribute) || spec.types?.length && !spec.types.includes(card.type)) return false;
    for (const key of ['level', 'link', 'atk', 'def']) if (spec[key]) {
      if (key === 'level' && link || key === 'link' && !link || key === 'def' && link) return false;
      const value = statValue(card[key === 'link' ? 'level' : key]), [min, max] = spec[key];
      if (value === null || min != null && value < min || max != null && value > max) return false;
    }
    if (spec.archetype && !indexedText(card).name.some(name => namePart(name, normalize(spec.archetype)))) return false;
    return !(spec.where === 'hand' && (extraDeckMonster(card) || color.includes('Token')) || spec.where === 'field-down' && (link || color.includes('Token')));
  }
  // Base equivalence classes omit identity and combat stats. Split those classes only for recipes
  // that read them. Filtering the spec happens first, so every representative is a real witness.
  let genericCatalog = null;
  // A cutoff is a third result, never an ordinary failed recipe.
  const LAB_NOT_EVALUATED = Symbol('Lab target not evaluated');
  const LAB_PAUSE = Symbol('Lab slice complete');
  let labWork = null, labSlice = null;
  // Synchronous callers drain the same iterator; Find resumes it in browser tasks.
  function labDrain(iterator) {
    let step;
    do { step = iterator.next(); } while (!step.done);
    return step.value;
  }
  function* labCheckpoint(force = false) {
    if (labSlice && (force || (++labSlice.checks & 15) === 0) && performance.now() >= labSlice.deadline) {
      yield LAB_PAUSE;
    }
  }
  function labSpend() {
    // Backtracking safety only: 262,144 steps or 500 ms of active target work.
    // Pool preparation and time spent yielding do not consume this allowance.
    if (labWork && (++labWork.steps > 262144 || (labWork.steps & 31) === 0 && performance.now() >= labWork.deadline)) throw LAB_NOT_EVALUATED;
  }
  const genericPool = item => labDrain(genericPoolTask(item));
  function* genericPoolTask(item) {
    if (item.pool) return item.pool;
    const cards = window.Cards || [];
    if (genericCatalog?.cards !== cards || genericCatalog.size !== cards.length) genericCatalog = { cards, size: cards.length, pools: new Map() };
    const specKey = JSON.stringify(item.generic);
    if (genericCatalog.pools.has(specKey)) return item.pool = genericCatalog.pools.get(specKey);
    const groups = new Map(), names = new Map();
    let scanned = 0;
    for (const raw of window.Cards || []) {
      if ((++scanned & 7) === 0) yield* labCheckpoint();
      if (raw.card_type !== 'Monster' || raw.rush || raw.custom) continue;
      const base = labMaterial(raw), card = { ...base, labAny: item.generic, ...(item.generic.where ? { labWhere: item.generic.where } : {}) };
      if (!fitsGeneric(card, item.generic)) continue;
      const key = JSON.stringify([card.attribute, card.type, card.level, card.monster_color, card.ability, !!card.flip, !!card.pendulum, card.is_effect]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(card);
      for (const name of indexedText(base).name) { if (!names.has(name)) names.set(name, []); names.get(name).push(card); }
    }
    item.pool = { groups: [...groups.values()], names, named: new Map(), fitting: new Map() };
    if (genericCatalog.pools.size >= 24) genericCatalog.pools.delete(genericCatalog.pools.keys().next().value);
    genericCatalog.pools.set(specKey, item.pool);
    return item.pool;
  }
  function* genericCandidates(item, recipe, option, allows, have, last, need, totalAllows) {
    if (item.generic.where && item.generic.where !== 'field-up' && recipe.kind !== 'Fusion' && recipe.kind !== 'Procedure') return;
    const pool = genericPool(item), required = need !== undefined ? need : last ? option.including.find(piece => !includedMaterials([piece], have)) : null;
    const inclusions = need !== undefined ? (need ? [need] : []) : includedMaterials(option.including, have) ? [] : option.including;
    const fitKey = JSON.stringify([recipe.kind, recipe.difference, recipe.sameLevel, option.text, last, required?.text, need !== undefined, inclusions.length]);
    const witnesses = function* (view) {
      for (let i = 0; ; i++) {
        labSpend();
        yield* labCheckpoint();
        if (i === view.groups.length) {
          if (view.done) return;
          let next = view.next.next();
          while (!next.done && next.value === LAB_PAUSE) {
            yield LAB_PAUSE;
            labSpend();
            next = view.next.next();
          }
          if (next.done) { view.done = true; return; }
          view.groups.push(next.value);
        }
        const group = view.groups[i];
        if (totalAllows && !totalAllows(group[0])) continue;
        for (const card of option.group?.different.includes('name') ? group : [group[0]]) {
          labSpend();
          yield* labCheckpoint();
          if (allows(card)) { yield card; if (last || !option.group?.different.includes('name')) break; }
        }
      }
    };
    if (pool.fitting.has(fitKey)) { yield* witnesses(pool.fitting.get(fitKey)); return; }
    const refs = option.phrase?.refs?.length ? option.phrase.refs : required?.phrase?.refs;
    let groups = pool.groups;
    if (refs?.length && refs.every(ref => ref.mode === 'exact' || ref.mode === 'archetype')) {
      const key = JSON.stringify(refs);
      if (!pool.named.has(key)) {
        const named = new Set();
        for (const ref of refs) {
          if (ref.mode === 'exact') for (const card of pool.names.get(ref.name) || []) named.add(card);
          else for (const [name, cards] of pool.names) {
            yield* labCheckpoint();
            if (name.includes(ref.name)) for (const card of cards) named.add(card);
          }
        }
        pool.named.set(key, [...named].map(card => [card]));
      }
      groups = pool.named.get(key);
    }
    const detailed = [...materialFields(recipe, [option])].some(field => LAB_DETAIL_FIELDS.includes(field));
    const sourceGroups = groups;
    // Split only the base classes actually visited. Building a complete name or
    // inclusion view for every target used to dominate first-use catalog queries.
    groups = (function* () {
      for (const group of sourceGroups) {
        yield* labCheckpoint();
        if (detailed) { for (const card of group) { yield* labCheckpoint(); yield [card]; } }
        else if (!inclusions.length) yield group;
        else {
          if (!fitsMaterial(group[0], option)) continue;
          const split = new Map();
          for (const card of group) {
            yield* labCheckpoint();
            const key = inclusions.map(piece => fitsMaterial(card, piece) ? '1' : '0').join('');
            if (!split.has(key)) split.set(key, []);
            split.get(key).push(card);
          }
          yield* split.values();
        }
      }
    })();
    const matching = function* () {
      const equivalent = new Set();
      for (const group of groups) {
        if (group === LAB_PAUSE) { yield LAB_PAUSE; continue; }
        yield* labCheckpoint();
        const card = group[0];
        if (!fitsMaterial(card, option)) continue;
        // Once the clause has been checked, its descriptive fields no longer
        // distinguish choices. Retain only totals, group rules and inclusion fits.
        const key = JSON.stringify([
          recipe.kind === 'Link' ? (String(card.monster_color).includes('Link') ? Number(card.level) || 1 : 1) :
            recipe.kind === 'Synchro' || recipe.difference || recipe.sameLevel ? (/Xyz|Link/.test(String(card.monster_color)) ? null : Number(card.level) || 0) : null,
          ...(option.group ? [...option.group.same, ...option.group.different.filter(field => field !== 'name')].map(field => groupValue(card, field)) : []),
          ...inclusions.map(piece => fitsMaterial(card, piece))
        ]);
        if (option.group?.different.includes('name')) yield group;
        else if (!equivalent.has(key)) { equivalent.add(key); yield [card]; }
      }
    };
    const view = { groups: [], next: matching(), done: false };
    pool.fitting.set(fitKey, view);
    yield* witnesses(view);
  }
  // The card fields a recipe's checks read. Pools group monsters by Attribute, Type, Level, frame and
  // abilities; a recipe that reads anything else (names, ATK/DEF, text) has to try each card.
  const LAB_DETAIL_FIELDS = ['name', 'normal', 'atk', 'def', 'scale', 'effect', 'pendulum_effect'];
  function materialFields(recipe, pieces) {
    const fields = new Set();
    if (recipe.kind === 'Synchro' || recipe.difference || recipe.sameLevel) fields.add('materialLevel');
    if (recipe.kind === 'Link') fields.add('contribution');
    const readPhrase = phrase => {
      if (!phrase) return;
      if (phrase.attributes?.length) fields.add('attribute');
      if (phrase.types?.length) fields.add('type');
      if (phrase.tuner || phrase.abilities?.length) { fields.add('ability'); fields.add('flip'); }
      if (phrase.frames?.length || phrase.refs?.some(ref => ref.frames?.length)) { fields.add('monster_color'); fields.add('pendulum'); fields.add('is_effect'); }
      for (const key of Object.keys(phrase.stats || {})) fields.add(key);
      for (const key of Object.keys(phrase.values || {})) fields.add(key);
      if (phrase.needs || phrase.scaleAlternatives || ['level', 'rank', 'link', 'def'].some(key => phrase.stats?.[key] || phrase.values?.[key])) { fields.add('level'); fields.add('monster_color'); }
      if (phrase.statAlternatives || phrase.relation) { fields.add('atk'); fields.add('def'); fields.add('monster_color'); }
      if (phrase.normal) { fields.add('normal'); fields.add('monster_color'); }
      if (phrase.deck) { fields.add('pendulum'); fields.add('monster_color'); }
      if (phrase.not?.length) for (const key of ['attribute', 'type', 'ability', 'flip', 'pendulum', 'is_effect', 'monster_color']) fields.add(key);
      if (phrase.textHas?.length || phrase.listed) { fields.add('effect'); fields.add('pendulum_effect'); fields.add('name'); }
      if (phrase.scaleParity) fields.add('scale');
      if (phrase.refs?.length || phrase.excluded?.length || phrase.numberRange) fields.add('name');
      for (const part of phrase.alternatives || []) readPhrase(part);
      for (const ref of phrase.refs || []) readPhrase(ref);
    };
    for (const piece of pieces) {
      readPhrase(piece.phrase);
      if (piece.excluded.length || piece.group?.same.includes('name')) fields.add('name');
      for (const field of [...(piece.group?.same || []), ...(piece.group?.different || [])]) if (field !== 'name') fields.add(field);
      // Field/face-up checks read only labWhere, which is fixed for the entire generic pool.
      if (piece.checks.some(check => check !== MATERIAL_PLACES[4][1] && check !== MATERIAL_PLACES[5][1])) {
        fields.add('level'); fields.add('monster_color'); fields.add('pendulum'); fields.add('normal');
      }
    }
    return fields;
  }
  const MATERIAL_PLACES = [
    [/,?\s*(?:you control,?\s*)?(?:that (?:was|were|is|are) )?Special Summoned from the Extra Deck\b|\bin (?:the|an) Extra Monster Zone\b/gi, card => card.labWhere !== 'hand' && (extraDeckMonster(card) || !!card.pendulum)],
    [/\bin (?:the|your) hand\b|,?\s*except on the field or in the GY\b/gi, card => (!card.labWhere || card.labWhere === 'hand') && !extraDeckMonster(card)],
    // "1 Normal Summoned/Set monster": one that can be Normal Summoned ("that cannot be Normal Summoned" is the phrase's).
    [/(?<!\bbe )\bNormal Summoned(?:\/Set)?\b/gi, card => !extraDeckMonster(card) && !summonRule(card).noNormal],
    [/\bface-down(?: Defense Position)?\b/gi, card => (!card.labWhere || card.labWhere === 'field-down') && !String(card.monster_color).includes('Link')],
    [/\bface-up\b/gi, card => !card.labWhere || card.labWhere === 'field-up'],
    [/\bon the field\b|\b(?:you|your opponent) controls?\b/gi, card => card.labWhere !== 'hand'],
  ];
  // Where else a material may be, and what no card text can rule out, changes nothing.
  const MATERIAL_NOISE = /\bface-up\b|\bSpecial Summoned this turn\b|\bon the field\b|\b(?:you|your opponent) controls?\b|\bin (?:your |your opponent's |the |either player's )?(?:GY|Graveyard)s?\b|\bequipped with (?:an?|\d+) [^,+]*?Cards?\b|\bthat (?:have|has) materials?\b|,?\s*except (?:a |an )?Tokens?\b/gi;
  // "with the same Type and Attribute, but different names", "with different Types and different
  // Attributes", "with the same Type or Attribute" (either one).
  const groupClause = /,?\s*\b(?:with|but)\s+(?:the same|different)\b[^,+()]*(?:,\s*but\s+(?:the same|different)\b[^,+()]*)?/gi;
  function groupRules(clause) {
    const rule = { same: [], different: [], any: false };
    let mode = '';
    for (const word of clause.toLowerCase().match(/\bsame\b|\bdifferent\b|\b(?:names?|types?|attributes?|levels?|ranks?)\b|\bor\b/g) || []) {
      if (word === 'same' || word === 'different') mode = word;
      else if (word === 'or') rule.any = mode === 'same';
      else if (mode) rule[mode].push(word.replace(/s$/, ''));
    }
    return rule.same.length || rule.different.length ? rule : null;
  }
  const groupValue = (card, field) => {
    if (card.labSure) return labSureValue(card, field);
    const color = String(card.monster_color), scaleless = /Xyz|Link/.test(color);
    const value = field === 'name' ? card.name : field === 'level' ? (scaleless ? null : card.level) : field === 'rank' ? (color.includes('Xyz') ? card.level : null) : card[field];
    return value == null || value === '' ? null : String(value);
  };
  function groupFits(rule, cards) {
    if (!rule) return true;
    if (cards.some(card => [...rule.same, ...rule.different].some(field => groupValue(card, field) === null))) return false;
    const alike = field => new Set(cards.map(card => groupValue(card, field))).size <= 1;
    if (rule.same.length && !(rule.any ? rule.same.some(alike) : rule.same.every(alike))) return false;
    return rule.different.every(field => new Set(cards.map(card => groupValue(card, field))).size === cards.length);
  }
  function materialPiece(raw, names) {
    const checks = [], including = [], excluded = [];
    let group = null;
    let text = raw.replace(/\bwhose (?:original )?(Level|ATK|DEF) is\b/gi, '$1').replace(/\boriginal (?=(?:ATK|DEF|Levels?|Types?|Attributes?)\b)/gi, '')
      .replace(/\bwith (\d+|\?) ATK\s*(?:\/|&|and)\s*DEF\b/gi, 'with $1 ATK and $1 DEF')
      // "including a Ritual, Fusion, Synchro, or Xyz Monster" runs to the end or to ", except ...".
      .replace(/,?\s*including (?:at least )?(?:an? |1 |one )?(.+?)(?=,\s*(?:except|with|but)\b|$)/gi, (m, what) => {
        for (const item of what.split(/,\s*(?:and\s+)?(?=\d+\s)|\s+and\s+(?=\d+\s)/i))
          including.push(/^Tokens?$/i.test(item.trim()) ? { ...materialPiece('1 monster', names), checks: [card => String(card.monster_color).includes('Token')] } : materialPiece(/^\d+\s/.test(item.trim()) ? item.trim() : '1 ' + item, names));
        return ' ';
      })
      .replace(/,?\s*except (?:for )?(?:an? )?((?:"§\d+§"(?:\s+(?:monsters?|cards?))?(?:\s*,?\s*(?:or|and)\s*)?)+)/gi, (m, list) => {
        for (const ref of list.matchAll(/"§(\d+)§"(\s+(?:monsters?|cards?))?/gi)) excluded.push({ name: normalize(names[ref[1]]), mode: ref[2] ? 'archetype' : 'exact' });
        return ' ';
      })
      .replace(groupClause, clause => { group = groupRules(clause) || group; return ' '; });
    text = text.replace(/,?\s*except (?:a |an )?Tokens?\b/gi, () => { checks.push(card => !String(card.monster_color).includes('Token')); return ' '; });
    for (const [pattern, check] of MATERIAL_PLACES) text = text.replace(pattern, () => { if (!checks.includes(check)) checks.push(check); return ' '; });
    // "including a Level/Rank/Link 2 monster": whichever the monster has.
    text = text.replace(/\bLevel\/Rank\/Link (\d+)\b/gi, (m, n) => { checks.push(card => Number(card.level) === Number(n)); return ' '; }).replace(MATERIAL_NOISE, ' ');
    const count = text.match(/^\s*(\d+)\s*(?:x\s+)?(\+|\s+or more)?(?:\s*≤(\d+))?\s+/i);
    const min = count ? Number(count[1]) : 1, max = count?.[3] ? Number(count[3]) : count?.[2] ? Infinity : min;
    const phrase = fetchPhrase(count ? text.slice(count[0].length) : text, names);
    if (phrase?.normal === 'no') checks.push(card => extraDeckMonster(card) || summonRule(card).noNormal);
    if (phrase?.normal === 'yes') checks.push(card => !extraDeckMonster(card) && !summonRule(card).noNormal);
    // A stat can qualify a named card (Emperor Charles), or an archetype with no such card.
    if (phrase) for (const ref of phrase.refs) if (ref.mode === 'exact' && Object.keys(phrase.stats).length && !referenceWords?.exact.has(ref.name)) Object.assign(ref, { mode: 'archetype', ...kindsOf('monster') });
    const label = raw.replace(/"§(\d+)§"/g, (m, n) => `"${names[n]}"`).replace(/\s*≤(\d+)/, ' (max. $1)').replace(/^\s*\d+\s*(?:x\s+)?(?:\+|or more\b)?\s*(?:\(max\. \d+\)\s*)?/i, '').replace(/\s+/g, ' ').trim();
    return { min, max, phrase, checks, group, including, excluded, text: label,
      generic: !phrase && !checks.some(check => check !== MATERIAL_PLACES[4][1] && check !== MATERIAL_PLACES[5][1]) && !group && !excluded.length };
  }
  // Parts joined by "+" outside brackets.
  function splitMaterials(text) {
    const parts = [];
    let depth = 0, from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++; else if (text[i] === ')') depth = Math.max(0, depth - 1);
      else if (!depth && text[i] === '+' && /\s/.test(text[i - 1] || '') && /\s/.test(text[i + 1] || '')) { parts.push(text.slice(from, i).trim()); from = i + 1; }
    }
    parts.push(text.slice(from).trim());
    return parts.filter(Boolean);
  }
  // "2 monsters (Synchro and/or Xyz)" reads as "2 Synchro or Xyz Monsters"; "2 Level 5 or higher monsters
  // (1 Fusion + 1 Synchro)" as two parts, "1 Level 5 or higher Fusion Monster" and "1 ... Synchro Monster".
  function expandBrackets(part) {
    const match = part.match(/\s*\(([^()]*)\)/);
    if (!match) return [part];
    const before = part.slice(0, match.index), after = part.slice(match.index + match[0].length), inner = match[1].trim();
    const noun = [...before.matchAll(/\b(?:monsters?|Monsters?)\b/g)].pop();
    if (!noun) return expandBrackets(before + after);
    // Frames go next to the noun ("Synchro or Xyz Monsters"), Types and Attributes after the count.
    const insert = raw => {
      const words = raw.replace(/\s+(?:monsters?|Monsters?)$/, '');
      if (FRAMES.some(frame => new RegExp(`\\b${frame}\\b`).test(words)))
        return before.slice(0, noun.index) + words + ' ' + noun[0].replace(/^m/, 'M') + before.slice(noun.index + noun[0].length) + after;
      const count = before.match(/^\s*\d+\s*(?:x\s+)?(?:\+|\s+or more)?(?:\s*≤\d+)?\s+/i)?.[0] || '';
      return count + words + ' ' + before.slice(count.length) + after;
    };
    if (!/^\d/.test(inner)) return expandBrackets(insert(inner.replace(/\s*\band\/or\b\s*/gi, ' or ')));
    return inner.split(/\s*(?:,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+\+\s+)\s*/).filter(Boolean).flatMap(item => {
      const own = item.match(/^(\d+)\s+(.*)$/);
      return own ? expandBrackets(insert(own[2]).replace(/^\s*\d+\s*(?:\+|\s+or more)?\s+/i, `${own[1]} `)) : [];
    });
  }
  // The material line: the first line, without a leading "(This card's original Level is always treated
  // as 1.)" and without a next sentence glued on ("1 Tuner + 1+ non-TunersIf this card is ...").
  function materialLine(card) {
    const lines = quoteText(card.effect).split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^\(.*\)$/.test(line));
    return (lines[0] || '').replace(/(?<=[a-z])(?:If|When|You|Once|Must|Cannot|This|During|Each|While|Gains|Your)\b[^]*$/, '').trim();
  }
  function materialParts(text, names) {
    return splitMaterials(text).flatMap(expandBrackets).map(part => ({
      options: part.split(/(?<!\b(?:Levels?|Ranks?|Link)[ -]?\d+)\s+or\s+(?=\d+\+?\s+(?!ATK|DEF))/i).map(option => materialPiece(option, names)),
    }));
  }
  // Procedures printed on the target are separate recipes. Protect quoted names before finding
  // sentences ("N.As.Ch. Knight"), and leave timing/effect conditions outside the material phrase.
  function alternativeRecipes(card) {
    if (!/\bMust be either\b|\bYou can also Xyz Summon this card by using\b/i.test(card.effect)) return [];
    const names = [], text = quoteText(card.effect).replace(/"([^"\n]{1,80})"/g, (m, name) => `"§${names.push(name) - 1}§"`), recipes = [];
    // Whole sentences, with a leading condition ("During the turn …, you can also Xyz Summon …").
    const sentences = text.match(/[^.\n]*?\b(?:Must be either \w+ Summoned, or Special Summoned|You can also Xyz Summon this card by using)\b[^.\n]*\.?/gi) || [];
    for (const sentence of sentences) {
      const xyz = /\bYou can also Xyz/i.test(sentence);
      const match = xyz ? sentence.match(/by using (.+)/i) : sentence.match(/\bby (?:Tributing|banishing|sending|shuffling|returning) (.+)/i);
      if (!match || /\bthe above (?:cards|monsters)\b/i.test(match[1])) continue;
      // "from your face-up field and/or GY": the field part stays face-up (Black-Winged Assault Dragon).
      const faceUp = /\bface-up field\b/i.test(match[1]);
      let materials = match[1].replace(/\([^()]*\)/g, ' ')
        // 'a monster you control whose original name is "X"' is that card itself, not its archetype (Shatter Stream).
        .replace(/\b(?:an?|1) monster you control whose original name is\s*("§\d+§")/gi, '1 $1 you control')
        .replace(/,?\s*\b(?:during the turn|while you have|and cannot be Special Summoned)\b[^]*$/i, '')
        .replace(/\bas (?:the )?(?:Xyz )?materials?\b/gi, '')
        .replace(/\bother than\b/gi, 'except')
        .replace(/\bthat has no materials?\b|\bwith \d+ or more materials?\b|\bwith the highest ATK\b/gi, '')
        .replace(/\bwhose original name is\s*/gi, '')
        .replace(/\bequipped with\s+"§\d+§"/gi, '')
        .replace(/\bfrom (?:the|your) hand\b/gi, 'in your hand')
        .replace(/\bfrom (?:your )?(?:face-up )?field(?: and\/or (?:GY|Graveyard))?\b/gi, '')
        .replace(/\bfrom any Monster Zones\b|\bon either field\b/gi, '')
        .replace(/\b(?:to|into) (?:the|your) (?:GY|Graveyard|Deck|Extra Deck|hand)\b/gi, '')
        .replace(/[.,\s]+$/, '').trim();
      // Materials from the GY or the Spell & Trap Zone have no place in the Lab (docs/summon-lab-design.md).
      if (!materials || !/^(?:\d+\s|an?\s|"§)/i.test(materials) || /\b(?:GY|Graveyard|Spell & Trap Zone)\b/i.test(materials)) continue;
      if (xyz) materials = materials.replace(/^an?\s+/i, '1 ');
      else materials = materials.replace(/\s+and\s+(?=\d+\s)/gi, ' + ');
      const parts = xyz ? [{ options: [materialPiece(materials, names)] }] : materialParts(materials, names);
      // Unspecified places mean the field. An explicit hand part keeps its own place check.
      for (const part of parts) for (const piece of part.options)
        if (!piece.checks.includes(MATERIAL_PLACES[1][1])) {
          if (!piece.checks.includes(MATERIAL_PLACES[5][1])) piece.checks.push(MATERIAL_PLACES[5][1]);
          if (faceUp && !piece.checks.includes(MATERIAL_PLACES[4][1])) piece.checks.push(MATERIAL_PLACES[4][1]);
        }
      // Shown in the breakdown with its conditions, which the Lab does not check (timing, other cards).
      const shown = sentence.replace(/\s*\(in which case[^()]*\)/gi, '').replace(/,?\s*and cannot be Special Summoned[^]*$/i, '')
        .replace(/"§(\d+)§"/g, (m, n) => `"${names[n]}"`).replace(/\s+/g, ' ').trim();
      const procedure = shown.length > 220 ? shown.slice(0, 219) + '…' : shown;
      recipes.push({ kind: xyz ? 'Xyz' : 'Procedure', parts, level: Number(card.level) || 0, difference: 0, sameLevel: false, procedure, fusion: !xyz && String(card.monster_color).includes('Fusion') });
    }
    return recipes;
  }
  function materialRecipe(card) {
    const entry = indexedText(card);
    if (entry.recipe !== undefined) return entry.recipe;
    const kind = card.card_type === 'Monster' && ['Fusion', 'Synchro', 'Xyz', 'Link'].find(frame => String(card.monster_color).includes(frame));
    const alternatives = kind ? alternativeRecipes(card) : [];
    const line = kind ? materialLine(card) : '', names = [];
    let text = line.replace(/\(s\)/g, 's').replace(/"([^"\n]{1,80})"/g, (m, name) => `"§${names.push(name) - 1}§"`);
    // "Cannot be Synchro Summoned. Must be Special Summoned (from your Extra Deck) by sending 2 monsters you
    // control with a Level difference of 7 to the GY (1 Tuner and 1 non-Tuner)": materials by a difference.
    const procedure = text.match(/\bMust be Special Summoned \(from your Extra Deck\) by sending (\d+) monsters you control with a Level difference of (\d+) to the GY \(([^()]+)\)/i);
    const equalLevels = text.match(/\bMust be Special Summoned \(from your Extra Deck\) by sending (\d+) (Level \d+ or higher monsters) you control with the same Level to the (?:GY|Graveyard) \(([^()]+)\)/i);
    const fusionProcedure = text.match(/^Must be Fusion Summoned using any (\d+) (.+?), and cannot be Special Summoned/i);
    if (procedure) text = `${procedure[1]} monsters (${procedure[3]})`;
    else if (equalLevels) text = `${equalLevels[1]} ${equalLevels[2]} (${equalLevels[3]})`;
    else if (fusionProcedure) text = `${fusionProcedure[1]} ${fusionProcedure[2]}`;
    else if (!kind || !line || line.length > 240 || !/^(?:\d+\+?\s|"|\d+ or more\s)/.test(line)) {
      const first = alternatives.shift();
      return entry.recipe = first ? { ...first, alternatives } : null;
    }
    text = resolveMentions(text.replace(/\s*\(max\.?\s*(\d+)\)/gi, ' ≤$1').replace(/\s*\(or ([^()]*)\)/gi, ' or $1'));
    const parts = materialParts(text, names);
    return entry.recipe = { kind, parts, level: Number(card.level) || 0, difference: procedure ? Number(procedure[2]) : 0, sameLevel: !!equalLevels, alternatives };
  }
  // Quoted names across the catalog: which cards quote a name, and which card has it.
  let quoteIndex = null;
  function* quoteIndexTask(cards) {
    if (quoteIndex?.cards === cards && quoteIndex.size === cards.length) return;
    const by = new Map(), named = new Map();
    for (const other of cards) {
      yield* fetchCheckpoint();
      if (other.rush || !other.name) continue;
      if (!named.has(normalize(other.name))) named.set(normalize(other.name), other);
      for (const match of quoteText(other.effect + '\n' + other.pendulum_effect).matchAll(/"([^"\n]{2,80})"/g)) { const key = normalize(match[1]); if (!by.has(key)) by.set(key, new Set()); by.get(key).add(other); }
    }
    quoteIndex = { cards, size: cards.length, by, named };
  }
  function quotes() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (quoteIndex?.cards !== cards || quoteIndex.size !== cards.length) labDrain(quoteIndexTask(cards));
    return quoteIndex;
  }
  // The other cards whose text quotes the card's name ("whose name is mentioned on that Ritual Spell").
  const quotedBy = (card, names) => [...new Set(names.flatMap(name => [...(quotes().by.get(name) || [])]))].filter(other => other.name !== card.name);
  // 'mentions an "Elemental HERO" monster's card name': the card quotes the name of a card of that archetype and kind,
  // other than its own printed name ("treated as a Toon monster while "Toon World" is on the field" still mentions it).
  const quotesMember = (card, ref) => (indexedText(card).mentioned ||= [...new Set([...quoteText(card.effect + '\n' + card.pendulum_effect).matchAll(/"([^"\n]{2,80})"/g)].map(m => normalize(m[1])))].filter(name => name !== normalize(card.name))).some(name => {
    const other = quotes().named.get(name);
    return !!other && indexedText(other).name.some(own => EMBEDDED_ARCHETYPES.has(ref.name) ? own.includes(ref.name) : namePart(own, ref.name)) && fitsKind(other, ref);
  });
  // The Extra Deck monsters whose material line names the card ('"Medius the Pure" + 1 "Artmage" monster').
  let listedIndex = null;
  function* listedIndexTask(cards) {
    if (listedIndex?.cards === cards && listedIndex.size === cards.length) return;
    const map = new Map();
    for (const other of cards) {
      yield* fetchCheckpoint();
      const recipe = !other.rush && materialRecipe(other);
      if (!recipe) continue;
      for (const piece of [recipe, ...recipe.alternatives].flatMap(recipe => recipe.parts.flatMap(part => part.options.flatMap(option => [option, ...option.including]))))
        for (const ref of piece.phrase?.refs || []) if (ref.mode === 'exact') { if (!map.has(ref.name)) map.set(ref.name, new Set()); map.get(ref.name).add(other); }
    }
    listedIndex = { cards, size: cards.length, map };
  }
  function listedBy(card) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (card.card_type !== 'Monster') return [];
    if (listedIndex?.cards !== cards || listedIndex.size !== cards.length) labDrain(listedIndexTask(cards));
    return [...new Set(indexedText(card).name.flatMap(name => [...(listedIndex.map.get(name) || [])]))];
  }
  function fitsMaterial(card, piece) {
    if (card.labSure) return labSureFit(card, piece);
    if (card.card_type !== 'Monster' || piece.phrase && !fitsPhrase(card, piece.phrase)) return false;
    const own = indexedText(card).name;
    if (piece.excluded.some(ref => card.labAny ? labAnyArchetype(card.labAny, ref) : ref.mode === 'exact' ? own.includes(ref.name) : own.some(name => namePart(name, ref.name)))) return false;
    return piece.checks.every(check => check(card));
  }
  // Exactly these materials ("exact"), or these among others ("includes"). Each material goes to one part,
  // a part uses one of its alternatives, and an alternative's rules hold over the materials it gets; with
  // "exact", every part also gets its minimum and what it must include. Returns, per part, the alternative
  // and its materials, or null.
  function includedMaterials(pieces, materials) {
    const needs = pieces.flatMap(piece => Array(piece.min).fill(piece)), used = new Set();
    const place = i => {
      labSpend();
      if (i === needs.length) return true;
      for (let k = 0; k < materials.length; k++) if (!used.has(k) && fitsMaterial(materials[k], needs[i])) {
        used.add(k); if (place(i + 1)) return true; used.delete(k);
      }
      return false;
    };
    return place(0);
  }
  const assignMaterials = (recipe, materials, exact) => labDrain(assignMaterialsTask(recipe, materials, exact));
  // Fusion materials (user, 2026-11-07): an Any slot fills only what its description guarantees. "Any Effect monster"
  // is "1 monster" or "1 Effect Monster", never "1 Fusion Monster", "1 Rock monster" or "1 non-Spellcaster monster";
  // A Fusion Monster's own Special Summon procedure (contact Fusions, Thunder Dragon Titan) reads the same way.
  // Synchro, Xyz and Link keep the existential reading (some catalog monster of the description fits), where Tuners
  // and Levels are what the breakdown's ways explain. Each Any slot becomes one stand-in (labSure) for the match.
  function labSureStandIn(item) {
    if (item.sureStandIn !== undefined) return item.sureStandIn;
    const pool = genericPool(item), first = pool.groups[0]?.[0];
    return item.sureStandIn = first ? { ...first, name: item.name, labAny: item.generic, labSure: pool, labKey: {} } : null;
  }
  function labSureValue(card, field) {
    const spec = card.labAny, one = list => list?.length === 1 ? String(list[0]) : null;
    if (field === 'name') return card.labKey;
    if (field === 'attribute') return one(spec.attributes);
    if (field === 'type') return one(spec.types);
    if (field === 'level' && spec.level && spec.level[0] != null && spec.level[0] === spec.level[1] && !(spec.kinds || []).some(kind => /Xyz|Link/.test(kind))) return String(spec.level[0]);
    return null;
  }
  function labSureFit(card, piece) {
    const pool = card.labSure, cache = pool.sure ||= new Map(), key = JSON.stringify([piece.text, piece.min, piece.checks.map(String)]);
    if (!cache.has(key)) {
      // Tokens are no cards a player picks: they count only when the slot asks for one.
      const tokens = (card.labAny.kinds || []).includes('Token');
      let sure = true;
      for (const group of pool.groups) {
        for (const m of group) if ((tokens || !String(m.monster_color).includes('Token')) && !fitsMaterial(m, piece)) { sure = false; break; }
        if (!sure) break;
      }
      cache.set(key, sure);
    }
    return cache.get(key);
  }
  function* assignMaterialsTask(recipe, materials, exact) {
    if ((recipe.kind === 'Fusion' || recipe.fusion) && materials.some(item => item.generic)) {
      // Level rules need a Level the slot fixes.
      materials = materials.map(item => !item.generic ? item : (recipe.difference || recipe.sameLevel) && labSureValue({ labAny: item.generic }, 'level') === null ? null : labSureStandIn(item));
      if (materials.includes(null)) return null;
    }
    const items = materials, order = materials.map((m, i) => i).sort((a, b) => !!items[a].generic - !!items[b].generic);
    materials = materials.slice();
    const parts = recipe.parts, chosen = parts.map(() => -1), groups = parts.map(() => []);
    if (exact && materials.length < parts.reduce((sum, part) => sum + Math.min(...part.options.map(option => option.min)), 0) ||
      materials.length > parts.reduce((sum, part) => sum + Math.max(...part.options.map(option => option.max)), 0)) return null;
    if (recipe.kind === 'Link' && items.length > recipe.level) return null;
    const hasGeneric = items.some(item => item.generic);
    // Numeric feasibility is independent of identity: a pool with no Link Monsters
    // cannot make Link-4 from two slots, however many differently named cards it has.
    if (hasGeneric && (recipe.kind === 'Link' || recipe.kind === 'Synchro') && !recipe.difference && !recipe.sameLevel) {
      let sums = new Set([0]);
      for (const item of items) {
        let values;
        if (item.generic) {
          const pool = genericPool(item), cache = pool.totals ||= new Map();
          if (!cache.has(recipe.kind)) {
            const set = new Set();
            for (const group of pool.groups) {
              yield* labCheckpoint();
              const m = group[0], color = String(m.monster_color);
              if (recipe.kind === 'Link') { set.add(1); if (color.includes('Link')) set.add(Number(m.level) || 1); }
              else if (!/Xyz|Link/.test(color)) set.add(Number(m.level) || 0);
            }
            cache.set(recipe.kind, [...set]);
          }
          values = cache.get(recipe.kind);
        } else values = recipe.kind === 'Link' ? [1, ...(String(item.monster_color).includes('Link') ? [Number(item.level) || 1] : [])] : /Xyz|Link/.test(String(item.monster_color)) ? [] : [Number(item.level) || 0];
        const next = new Set();
        for (const sum of sums) for (const value of values) if (sum + value <= recipe.level) next.add(sum + value);
        sums = next;
      }
      if (!sums.size || exact && !sums.has(recipe.level)) return null;
    }
    const canFit = function* (item, option, piece = null) {
      if (!item.generic) return fitsMaterial(item, option) && (!piece || fitsMaterial(item, piece));
      const pool = genericPool(item), key = JSON.stringify([recipe.kind, recipe.level, recipe.difference, recipe.sameLevel, option.text, piece?.text, piece?.checks.map(String)]);
      const cache = pool.possible ||= new Map();
      if (!cache.has(key)) {
        const candidates = genericCandidates(item, recipe, option,
          candidate => materialTotalsFit(recipe, [candidate], false) && (!piece || fitsMaterial(candidate, piece)), [], true, piece);
        let next = candidates.next();
        while (!next.done && next.value === LAB_PAUSE) { yield LAB_PAUSE; next = candidates.next(); }
        cache.set(key, !next.done);
      }
      return cache.get(key);
    };
    const fits = [];
    for (const material of materials) {
      const row = [];
      for (const part of parts) {
        const options = [];
        for (const option of part.options) options.push(yield* canFit(material, option));
        row.push(options);
      }
      fits.push(row);
    }
    if (fits.some(row => !row.some(options => options.some(Boolean)))) return null;
    if (exact) for (let k = 0; k < parts.length; k++) {
      let possible = false;
      for (let o = 0; o < parts[k].options.length; o++) {
        const option = parts[k].options[o];
        if (fits.filter(row => row[k][o]).length < option.min) continue;
        // Necessary inclusion capacity rejects absent Tokens/names/Tuners early.
        let includes = true;
        if (hasGeneric) for (const piece of option.including) {
          let count = 0;
          for (const item of items) if (yield* canFit(item, option, piece)) count++;
          if (count < piece.min) { includes = false; break; }
        }
        if (includes) { possible = true; break; }
      }
      if (!possible) return null;
    }
    const failed = new Set();
    const stateKey = i => {
      const previous = order.slice(0, i).map(j => materials[j]);
      const totals = recipe.kind === 'Link' ? previous.map(m => String(m.monster_color).includes('Link') ? Number(m.level) || 1 : 1).sort((a,b) => a-b) :
        recipe.difference || recipe.sameLevel ? previous.map(m => Number(m.level) || 0).sort((a,b) => a-b) :
        recipe.kind === 'Synchro' ? previous.reduce((sum,m) => sum + (Number(m.level) || 0), 0) : 0;
      return JSON.stringify([i, totals, groups.map((group,k) => {
        const option = parts[k].options[chosen[k]];
        return [chosen[k], group.length, option && group.map(m => [
          ...(option.group ? [...option.group.same, ...option.group.different].map(field => groupValue(m, field)) : []),
          ...option.including.map(piece => fitsMaterial(m, piece))]).map(row => JSON.stringify(row)).sort()];
      })]);
    };
    const complete = () => {
      if (!materialTotalsFit(recipe, materials, exact)) return false;
      if (!parts.every((part, k) => {
        if (!groups[k].length) return !exact;
        const option = part.options[chosen[k]];
        return exact ? groups[k].length >= option.min && includedMaterials(option.including, groups[k])
          : groups[k].length < option.max || includedMaterials(option.including, groups[k]);
      })) return false;
      if (exact) return true;
      // A partial assignment still needs room for its missing materials. Each new material has
      // at least Level 1 / Link contribution 1; a filled fixed-count part cannot take another.
      const options = parts.map((part, k) => chosen[k] < 0 ? part.options : [part.options[chosen[k]]]);
      const missing = options.reduce((sum, choices, k) => sum + Math.min(...choices.map(option => Math.max(0, option.min - groups[k].length))), 0);
      const capacity = options.reduce((sum, choices, k) => sum + Math.max(...choices.map(option => option.max - groups[k].length)), 0);
      if (recipe.kind === 'Synchro' && !recipe.difference && !recipe.sameLevel) {
        const gap = recipe.level - materials.reduce((sum, material) => sum + (Number(material.level) || 0), 0);
        if (gap < missing || gap > 0 && !capacity) return false;
      }
      if (recipe.kind === 'Link') {
        let sums = new Set([0]);
        for (const material of materials) sums = new Set([...sums].flatMap(sum => String(material.monster_color).includes('Link') ? [sum + 1, sum + (Number(material.level) || 1)] : [sum + 1]));
        if (![...sums].some(sum => sum + missing <= recipe.level && (sum === recipe.level || capacity > 0))) return false;
      }
      return true;
    };
    const place = function* (i) {
      yield* labCheckpoint();
      if (i === materials.length) return complete();
      const state = hasGeneric ? stateKey(i) : null;
      if (state !== null && failed.has(state)) return false;
      const index = order[i], item = items[index];
      for (let k = 0; k < parts.length; k++) for (let o = 0; o < parts[k].options.length; o++) {
        const option = parts[k].options[o];
        if (chosen[k] >= 0 && chosen[k] !== o || !fits[index][k][o] || groups[k].length >= option.max) continue;
        if (exact && parts.reduce((sum, part, j) => sum + Math.max(0, (j === k ? option.min : chosen[j] < 0 ? Math.min(...part.options.map(p => p.min)) : part.options[chosen[j]].min) - groups[j].length - (j === k ? 1 : 0)), 0) > items.length - i - 1) continue;
        const fresh = chosen[k] < 0;
        const previous = order.slice(0, i).map(j => materials[j]);
        const totalAllows = candidate => materialTotalsFit(recipe, [...previous, candidate], exact && i + 1 === items.length);
        const allows = candidate => groupFits(option.group, [...groups[k], candidate]);
        const candidates = function* () {
          if (!item.generic) { yield item; return; }
          const last = i + 1 === items.length;
          // Try an unmet inclusion first; still try every other witness if it
          // cannot work here (another slot may be the one that supplies it).
          const need = !last && option.including.find(piece => !includedMaterials([piece], groups[k]));
          if (need) yield* genericCandidates(item, recipe, option, candidate => allows(candidate) && fitsMaterial(candidate, need), groups[k], false, need, totalAllows);
          yield* genericCandidates(item, recipe, option, allows, groups[k], last, undefined, totalAllows);
        };
        for (const candidate of candidates()) {
          if (candidate === LAB_PAUSE) { yield LAB_PAUSE; continue; }
          materials[index] = candidate;
          chosen[k] = o; groups[k].push(candidate);
          const partial = order.slice(0, i + 1).map(j => materials[j]);
          if (groupFits(option.group, groups[k]) && materialTotalsFit(recipe, partial, false) && (yield* place(i + 1))) return true;
          groups[k].pop(); if (fresh) chosen[k] = -1;
        }
      }
      if (state !== null) failed.add(state);
      return false;
    };
    if (!(yield* place(0))) return null;
    const used = parts.map((part, k) => ({ option: part.options[Math.max(0, chosen[k])], materials: groups[k] }));
    used.witnesses = materials;
    used.recipe = recipe;
    return used;
  }
  // 0: the recipe names a chosen card, 1: its archetype, 2: other conditions, 3: any monster; Infinity: cannot.
  const pieceRank = piece => piece.generic ? 3 : piece.phrase?.refs?.some(ref => ref.mode === 'exact') ? 0 : piece.phrase?.refs?.length ? 1 : 2;
  function materialTotalsFit(recipe, materials, exact) {
    const color = m => String(m.monster_color);
    if (recipe.difference) {
      // Two monsters whose Levels differ by the given amount.
      if (materials.some(m => /Xyz|Link/.test(color(m)))) return false;
      if (materials.length === 2 && Math.abs((Number(materials[0].level) || 0) - (Number(materials[1].level) || 0)) !== recipe.difference) return false;
    } else if (recipe.sameLevel) {
      if (materials.some(m => /Xyz|Link/.test(color(m))) || new Set(materials.map(m => Number(m.level))).size > 1) return false;
    } else if (recipe.kind === 'Synchro') {
      // A Synchro's materials have Levels that add up to its Level.
      if (materials.some(m => /Xyz|Link/.test(color(m)))) return false;
      const sum = materials.reduce((total, m) => total + (Number(m.level) || 0), 0), level = recipe.level;
      if (exact ? sum !== level : sum > level) return false;
    }
    if (recipe.kind === 'Link') {
      // Each material counts 1; a Link Monster may count as its Link Rating.
      let sums = new Set([0]);
      for (const m of materials) { const next = new Set(); for (const sum of sums) { next.add(sum + 1); if (/Link/.test(color(m))) next.add(sum + (Number(m.level) || 1)); } sums = next; }
      const rating = recipe.level;
      if (exact ? !sums.has(rating) : Math.min(...sums) > rating) return false;
    }
    return true;
  }
  // From my Main Deck (user, 2026-11-12, for 0.9.4: "Summon Lab from my deck"): which Extra Deck monsters the monsters of
  // the Main Deck can make, each copy used once. The deck's monsters that fit some part of the recipe are tried in groups,
  // smallest first, with the Lab's own checks (Level sums, same Level, Link Rating, assignMaterials); the first group that
  // works is the result, the recipe naming a deck card ranking first (pieceRank). Main Deck monsters only: a material
  // that is itself an Extra Deck monster is a chain of Summons, out of scope (docs/summon-lab-design.md).
  const LAB_DECK_MAX = 6;
  function labDeckPool(lab) {
    if (lab.deckPool) return lab.deckPool;
    const by = new Map();
    for (const item of lab.materials) { const entry = by.get(item.name); if (entry) entry.count++; else by.set(item.name, { card: labMaterial(item), count: 1 }); }
    return lab.deckPool = [...by.values()];
  }
  function* labDeckMatchTask(card, lab) {
    const recipe = materialRecipe(card);
    if (!recipe) return null;
    const pool = labDeckPool(lab);
    let best = null, bestRank = Infinity;
    for (const candidate of [recipe, ...recipe.alternatives]) {
      if (best && candidate.parts.every(part => part.options.every(option => pieceRank(option) >= bestRank))) continue;
      const options = candidate.parts.flatMap(part => part.options);
      const fits = pool.filter(entry => options.some(option => option.generic || fitsMaterial(entry.card, option)));
      if (!fits.length) continue;
      const low = Math.max(1, candidate.parts.reduce((sum, part) => sum + Math.min(...part.options.map(option => option.min)), 0));
      const high = Math.min(LAB_DECK_MAX, candidate.kind === 'Link' ? candidate.level || LAB_DECK_MAX : LAB_DECK_MAX, candidate.parts.reduce((sum, part) => sum + Math.max(...part.options.map(option => option.max)), 0));
      const chosen = [], taken = new Map();
      const pick = function* (start, size) {
        labSpend(); yield* labCheckpoint();
        if (chosen.length === size) return materialTotalsFit(candidate, chosen, true) ? yield* assignMaterialsTask(candidate, chosen.slice(), true) : null;
        for (let i = start; i < fits.length; i++) {
          const entry = fits[i];
          if ((taken.get(entry) || 0) >= entry.count) continue;
          chosen.push(entry.card); taken.set(entry, (taken.get(entry) || 0) + 1);
          if (materialTotalsFit(candidate, chosen, false)) { const found = yield* pick(i, size); if (found) return found; }
          chosen.pop(); taken.set(entry, taken.get(entry) - 1);
        }
        return null;
      };
      for (let size = low; size <= high; size++) {
        const found = yield* pick(0, size);
        if (!found) continue;
        const rank = Math.min(...found.filter(item => item.materials.length).map(item => pieceRank(item.option)));
        if (rank < bestRank) { best = found; bestRank = rank; }
        break;
      }
      if (bestRank === 0) break;
    }
    return best;
  }
  const labMatch = (card, lab) => labDrain(labMatchTask(card, lab));
  function* labMatchTask(card, lab) {
    if (!lab?.materials.length || !extraDeckMonster(card)) return null;
    const cache = (lab.matches ||= { exact: new Map(), includes: new Map(), deck: new Map() })[lab.mode];
    if (cache.has(card)) return cache.get(card);
    const bounded = lab.materials.some(item => item.generic);
    const skipped = () => { (lab.notEvaluated ||= new Set()).add(card); return LAB_NOT_EVALUATED; };
    let used = null;
    try {
      const recipe = materialRecipe(card);
      // A deck's search has a time allowance per target, like an Any slot's: the rest is "not evaluated".
      if (recipe && lab.mode === 'deck') { labWork = { steps: 0, deadline: performance.now() + 150 }; used = yield* labDeckMatchTask(card, lab); }
      else if (recipe) {
        const materials = lab.materials.map(item => item.generic ? item : labMaterial(item)), exact = lab.mode !== 'includes';
        // Pool construction is shared setup, not combinatorial target work.
        if (bounded) for (const item of materials) if (item.generic) yield* genericPoolTask(item);
        if (bounded) labWork = { steps: 0, deadline: performance.now() + 500 };
        let rank = Infinity;
        for (const candidate of [recipe, ...recipe.alternatives]) {
          // An alternative whose every part ranks no better cannot replace the earlier match.
          if (rank < Infinity && candidate.parts.every(part => part.options.every(option => pieceRank(option) >= rank))) continue;
          const match = bounded || materialTotalsFit(candidate, materials, exact) ? yield* assignMaterialsTask(candidate, materials, exact) : null;
          const nextRank = match ? Math.min(...match.filter(item => item.materials.length).map(item => pieceRank(item.option))) : Infinity;
          if (nextRank < rank) { used = match; rank = nextRank; }
          if (rank === 0) break; // Nothing can beat an exact named material; the first recipe wins ties.
        }
      }
    } catch (error) {
      if (error !== LAB_NOT_EVALUATED) throw error;
      used = skipped();
    } finally {
      labWork = null;
    }
    cache.set(card, used);
    return used;
  }
  function labRank(card, lab) {
    if (lab?.ranks?.has(card)) return lab.ranks.get(card);
    const used = labMatch(card, lab);
    if (used === LAB_NOT_EVALUATED) return Infinity;
    return used ? Math.min(...used.filter(item => item.materials.length).map(item => pieceRank(item.option))) : Infinity;
  }
  // What a "These + others" recipe still needs, as text and as a search for cards that fill it; the rules
  // over a part's materials narrow the search ("with the same Attribute" as the chosen one).
  function labNeeds(card, lab) {
    if (lab?.notEvaluated?.has(card)) return { notEvaluated: true, text: 'not evaluated within the search limit', request: null };
    const used = lab?.mode === 'includes' && labRank(card, lab) < Infinity ? labMatch(card, lab) : null;
    return used ? recipeNeeds(card, used) : null;
  }
  // used: an assignment of concrete materials (its witnesses) to the recipe's parts.
  function recipeNeeds(card, used) {
    const recipe = used.recipe, materials = used.witnesses;
    if (materialTotalsFit(recipe, materials, true) && assignMaterials(recipe, materials, true)) return { text: 'nothing more', request: null };
    const missing = used.map(item => ({ ...item, count: Math.max(0, item.option.min - item.materials.length) })).filter(item => item.count);
    const word = item => item.option.generic ? 'monster' : item.option.phrase?.refs?.length === 1 && item.option.phrase.refs[0].mode === 'exact' ? `“${item.option.phrase.refs[0].label}”` : 'card';
    let text = missing.map(item => `${item.count}${item.option.max > item.option.min ? ' or more' : ' ×'} ${item.option.text}`).join(' + '), level = null;
    if (recipe.kind === 'Synchro' && !recipe.difference && !recipe.sameLevel) {
      const gap = (Number(card.level) || 0) - materials.reduce((total, m) => total + (Number(m.level) || 0), 0);
      const pieces = missing.reduce((total, item) => total + item.count, 0);
      if (gap > 0 && pieces <= 1) level = String(gap);
      text = (text || 'more non-Tuner monsters') + (gap > 0 ? ` (Levels adding up to ${gap})` : '');
    }
    if (recipe.sameLevel && missing.length) {
      level = String(materials[0].level);
      text += ` (Level ${level})`;
    }
    if (recipe.kind === 'Link') {
      const rating = Number(card.level) || 0, more = Math.max(0, rating - materials.length);
      if (!missing.length && more) text = `${more} more monster${more > 1 ? 's' : ''} (or a Link Monster)`;
    }
    if (!text) return { text: 'nothing more', request: null };
    const first = missing[0], piece = first?.option, phrase = piece?.phrase;
    const request = phrase ? requestFromPhrase(phrase, phrase.refs?.length === 1 ? phrase.refs[0] : null, first.option.text) : { cardTypes: ['Monster'], not: {} };
    request.not = { attribute: [], type: [], monster_color: [], ability: [], ...request.not };
    if (level) request.stats = { ...(request.stats || {}), level: [level, level] };
    if (recipe.kind === 'Synchro' && level) request.not.monster_color = [...new Set([...request.not.monster_color, 'Xyz', 'Link'])];
    const have = first?.materials || [];
    if (piece?.group && have.length) {
      const { same, different } = piece.group, pick = field => groupValue(have[0], field);
      if (!piece.group.any && same.includes('attribute') && pick('attribute')) request.attributes = [pick('attribute')];
      if (!piece.group.any && same.includes('type') && pick('type')) request.types = [pick('type')];
      if (!piece.group.any && same.includes('level') && !level && pick('level')) request.stats = { ...(request.stats || {}), level: [pick('level'), pick('level')] };
      if (different.includes('attribute')) request.not.attribute = [...new Set([...request.not.attribute, ...have.map(m => groupValue(m, 'attribute')).filter(Boolean)])];
      if (different.includes('type')) request.not.type = [...new Set([...request.not.type, ...have.map(m => groupValue(m, 'type')).filter(Boolean)])];
    }
    if (piece?.checks.includes(MATERIAL_PLACES[1][1])) request.not.monster_color = [...new Set([...request.not.monster_color, 'Fusion', 'Synchro', 'Xyz', 'Link'])];
    if (piece?.checks.includes(MATERIAL_PLACES[0][1]) && !request.frames?.length) request.frames = ['Fusion', 'Synchro', 'Xyz', 'Link', 'Pendulum'];
    request.cardTypes = request.cardTypes?.length ? request.cardTypes : ['Monster'];
    return { text: text.replace(/\s+/g, ' ').trim(), request, word: first ? word(first) : 'monster' };
  }
  // A Lab result read back (user, 2026-10-30: "see which other materials would complete its summon"): the part
  // of the recipe each chosen card fills and, for each Any slot, the ways real cards fill it: as which part, at
  // which Level or Link Rating, and what the recipe then still needs. Worked out when the result's overview
  // opens, never during Find; each card of the slot's pool is tried in place of the Any slot.
  const LAB_DETAIL_MS = 400;
  function labDetail(card, lab) {
    if (!lab?.materials.length || lab.notEvaluated?.has(card)) return null;
    const details = lab.details ||= new Map();
    if (details.has(card)) return details.get(card);
    const used = labRank(card, lab) < Infinity ? labMatch(card, lab) : null, recipe = used?.recipe;
    if (!recipe) return null;
    // From the Main Deck: the deck cards the result takes, not the whole deck.
    const exact = lab.mode !== 'includes', materials = lab.mode === 'deck' ? used.witnesses : lab.materials.map(item => item.generic ? item : labMaterial(item));
    const levels = recipe.kind === 'Synchro' || recipe.difference || recipe.sameLevel;
    const scale = m => levels ? (/Xyz|Link/.test(String(m.monster_color)) ? '' : `Lv ${Number(m.level) || 0}`) : recipe.kind === 'Link' && String(m.monster_color).includes('Link') ? `Link-${Number(m.level) || 1}` : '';
    // Which part each material went to, by position (the same card may be chosen twice).
    const roles = run => {
      const out = [], taken = new Set();
      for (const part of run) for (const m of part.materials) {
        const i = run.witnesses.findIndex((w, j) => w === m && !taken.has(j));
        if (i >= 0) { taken.add(i); out[i] = part.option; }
      }
      return out;
    };
    const base = roles(used), generic = materials.some(item => item.generic);
    const detail = { exact, slots: [], procedure: recipe.procedure || '',
      materials: materials.map((m, i) => m.generic ? { name: m.name, generic: true } : { name: m.name, role: base[i]?.text || '', scale: scale(m) }),
      needs: exact || generic ? null : recipeNeeds(card, used) };
    const pieces = recipe.parts.flatMap(part => part.options.flatMap(option => [option, ...option.including]));
    const detailed = [...materialFields(recipe, pieces)].some(field => LAB_DETAIL_FIELDS.includes(field));
    const order = recipe.parts.flatMap(part => part.options);
    const deadline = performance.now() + LAB_DETAIL_MS;
    materials.forEach((item, s) => {
      if (!item.generic) return;
      const pool = genericPool(item), ways = new Map();
      let partial = false;
      if (recipe.kind === 'Fusion' || recipe.fusion) {
        const option = base[s], needs = exact ? null : recipeNeeds(card, used), complete = !needs || needs.text === 'nothing more';
        const names = [...new Set(pool.groups.flatMap(group => group.filter(m => (item.generic.kinds || []).includes('Token') || !String(m.monster_color).includes('Token')).map(m => m.name)))].sort((a, b) => a.localeCompare(b));
        detail.slots.push({ index: s, name: item.name, partial: false, sure: true,
          ways: option ? [{ role: option.text || '', scale: '', complete, needs: complete ? null : needs, count: names.length, names, request: wayRequest(item.generic, option, '') }] : [] });
        return;
      }
      for (const group of detailed ? pool.groups.flatMap(group => group.map(m => [m])) : pool.groups) {
        if (performance.now() > deadline) { partial = true; break; }
        const witness = group[0], trial = materials.slice();
        trial[s] = witness;
        let run = null;
        labWork = { steps: 0, deadline: performance.now() + 50 };
        try { run = assignMaterials(recipe, trial, exact); }
        catch (error) { if (error !== LAB_NOT_EVALUATED) throw error; partial = true; }
        finally { labWork = null; }
        if (!run) continue;
        const option = roles(run)[s], needs = exact ? null : recipeNeeds(card, run), complete = !needs || needs.text === 'nothing more';
        const key = JSON.stringify([order.indexOf(option), scale(witness), complete ? '' : needs.text]);
        if (!ways.has(key)) ways.set(key, { option, role: option?.text || '', scale: scale(witness), complete, needs: complete ? null : needs, names: new Set() });
        for (const m of group) ways.get(key).names.add(m.name);
      }
      const number = text => Number(String(text).replace(/\D/g, '')) || 0;
      const sorted = [...ways.values()].sort((a, b) => b.complete - a.complete || order.indexOf(a.option) - order.indexOf(b.option) || number(b.scale) - number(a.scale));
      detail.slots.push({ index: s, name: item.name, partial,
        ways: sorted.map(way => {
          const names = [...way.names].sort((a, b) => a.localeCompare(b));
          return { role: way.role, scale: way.scale, complete: way.complete, needs: way.needs, count: names.length, names, request: wayRequest(item.generic, way.option, way.scale) };
        }) });
    });
    details.set(card, detail);
    return detail;
  }
  // A search for the cards one way takes: the Any slot's description, its part's phrase and the Level (or
  // Link Rating) of the way. Name rules of the part are not filters, so it can list a few more cards.
  function wayRequest(spec, option, scale) {
    const phrase = option?.phrase;
    const base = phrase ? requestFromPhrase(phrase, phrase.refs?.length === 1 ? phrase.refs[0] : null, option.text) : { text: '', field: 'name', frames: [], attributes: [], types: [], abilities: [], stats: null, not: {} };
    const not = { attribute: [], type: [], monster_color: [], ability: [], ...base.not };
    const both = (own, wanted) => !wanted?.length ? own || [] : own?.length ? own.filter(value => wanted.includes(value)) : wanted;
    const bounds = range => [range[0] ?? '', range[1] ?? ''].map(String);
    const stats = { ...(base.stats || {}) };
    for (const key of ['level', 'atk', 'def']) if (spec[key]) stats[key] = bounds(spec[key]);
    if (spec.link) stats.level = bounds(spec.link);
    const frames = [...new Set([...(base.frames || []), ...(spec.kinds || [])])], abilities = [...(base.abilities || [])];
    const [, word, value] = String(scale).match(/^(Lv|Link-)\s*(\d+)$/) || [];
    if (value) { stats.level = [value, value]; if (word === 'Link-' && !frames.includes('Link')) frames.push('Link'); }
    if (spec.tuner === true && !abilities.includes('Tuner')) abilities.push('Tuner');
    if (spec.tuner === false && !not.ability.includes('Tuner')) not.ability.push('Tuner');
    return { ...base, text: base.text || spec.archetype || '', field: base.text ? base.field : 'name', cardTypes: ['Monster'], frames, abilities,
      attributes: both(base.attributes, spec.attributes), types: both(base.types, spec.types), stats: Object.keys(stats).length ? stats : null, not };
  }
  let labSelection = null;
  const labQueries = new Map();
  const labOf = value => {
    const text = String(value || ''), cards = window.Cards;
    // Keep a few query results, including a running job, across help/history reads.
    if (labSelection?.cards !== cards || labSelection?.size !== cards?.length) labQueries.clear();
    labSelection = { cards, size: cards?.length };
    if (labQueries.has(text)) return labQueries.get(text);
    const [mode, ids] = text.split(':'), materials = String(ids || '').split(',').filter(Boolean).map(id => {
      if (!id.startsWith('any=')) return /^\d+$/.test(id) ? catalogCard(id) : null;
      try {
        const generic = JSON.parse(decodeURIComponent(id.slice(4)));
        return generic && typeof generic === 'object' && !Array.isArray(generic) ? { generic, name: labGenericLabel(generic) } : null;
      } catch { return null; }
    });
    const lab = materials.length && materials.every(Boolean) ? { mode: ['includes', 'deck'].includes(mode) ? mode : 'exact', materials } : null;
    if (labQueries.size >= 4) labQueries.delete(labQueries.keys().next().value);
    labQueries.set(text, lab);
    return lab;
  };
  // Prepare the shared reference index incrementally, before a first material recipe
  // would otherwise build it synchronously. Publish only a complete index.
  function* labPrepareReferences(cards) {
    if (referenceWords?.cards === cards && referenceWords.size === cards.length) return;
    const names = new Map(), used = new Set();
    for (const card of cards) {
      yield* labCheckpoint(); yield* fetchCheckpoint();
      if (card.rush) continue;
      if (card.name) names.set(normalize(card.name), card.name);
      for (const match of quoteText(card.effect + '\n' + card.pendulum_effect).matchAll(archetypeUse)) used.add(normalize(match[1]));
    }
    referenceWords = { cards, size: cards.length, names, exact: new Set(names.keys()), used };
  }
  function evaluateLab(value, { progress = () => {}, complete = () => {}, cancelled = () => {}, valid = () => true, onSlice = () => {} } = {}) {
    const cards = window.Cards || [], size = cards.length, lab = labOf(value);
    const targets = cards.filter(c => !c.rush && !c.custom && extraDeckMonster(c));
    let stopped = false, timer = null, channel = null, work = null, paused = 0, checked = 0;
    const dispose = () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      channel?.port1.close(); channel?.port2.close();
      channel = null;
    };
    const cancel = () => { if (!stopped) { dispose(); cancelled(); } };
    const iterator = (function* () {
      yield* labPrepareReferences(cards);
      if (lab) lab.ranks ||= new Map();
      for (const card of targets) {
        yield* labCheckpoint(true);
        if (lab) {
          yield* labMatchTask(card, lab);
          lab.ranks.set(card, labRank(card, lab));
        } else materialRecipe(card);
        checked++;
      }
    })();
    const slice = () => {
      if (stopped) return;
      if (!valid() || window.Cards !== cards || cards.length !== size) { cancel(); return; }
      const start = performance.now();
      labSlice = { deadline: start + 12, checks: 0 };
      labWork = work;
      if (labWork) labWork.deadline += start - paused;
      let step;
      try { step = iterator.next(); }
      catch (error) { cancel(); throw error; }
      finally {
        work = labWork; labWork = null; labSlice = null;
        paused = performance.now();
        onSlice(paused - start);
      }
      if (stopped) return;
      if (step.done) {
        dispose();
        // A history/help read may have evicted this key while the job was running.
        labQueries.set(value, lab);
        complete(lab);
      } else {
        progress(checked, targets.length);
        if (typeof MessageChannel === 'function') {
          if (!channel) { channel = new MessageChannel(); channel.port1.onmessage = slice; }
          channel.port2.postMessage(null);
        } else timer = setTimeout(slice, 0);
      }
    };
    slice();
    return { cancel, get done() { return stopped; }, get checked() { return checked; } };
  }
  const reverseOf = value => {
    const text = String(value || ''), at = text.indexOf(':'), mode = text.slice(0, at), id = text.slice(at + 1);
    if (!SYNERGY_ENABLED && mode === 'synergy') return null;
    return at > 0 && id ? { mode: ['synergy', 'starters', 'ideas', 'support'].includes(mode) ? mode : 'access', id: mode === 'support' ? decodeURIComponent(id) : id } : null;
  };
  // Starters: cards that reach the card in two steps. They search or summon one of its named, archetype or
  // mention searchers (its Access, ranks 0-2), which then searches or summons it. Access cards that get it on their own
  // are one-card starters, listed first (directRank).
  // A generic searcher (rank 3: "1 Equip Spell") is a step only in a line that Summons it from the Extra Deck
  // or destroys it (user, 2026-10-30); those lines come after the others (GENERIC_STEP).
  const GENERIC_STEP = 3;
  // A search's slices (fetchRanksTask) resume these tasks; other callers drain them at once.
  const starterVia = target => labDrain(starterViaTask(target));
  function* starterViaTask(target) {
    if (!target) return [];
    const cards = Array.isArray(window.Cards) ? window.Cards : [], generic = new Set(), via = [];
    for (const card of cards) {
      yield* fetchCheckpoint();
      if (!card.name || card.rush || card.card_type === 'Skill' || card.name === target.name) continue;
      const rank = relatedRank(card, target, 'access');
      if (rank < 3) { via.push(card); continue; }
      if (rank === Infinity || !extraDeckMonster(card) && !accessPhrases(card, target).some(phrase => phrase.effect && (phrase.where ||= effectNeeds(card, phrase.effect)).some(need => need.startsWith('destroyed')))) continue;
      generic.add(card);
      via.push(card);
    }
    via.generic = generic;
    via.material = yield* materialLinesTask(target, via);
    return via;
  }
  // Starters through an Xyz, Synchro or Link Summon by procedure (user, 2026-10-30): all the materials of a step that
  // names the card, its archetype or a mention come from the line: the starter on the field (Normal Summoned, or
  // Summoning itself from the hand) with the monster its effect brings to the field, or one of them alone. Not
  // through a generic step: measured, those add hundreds of lines and take far too long. Worked out once per
  // search, so a starter costs one lookup: card → { rank, via, how: { move: 'material', kind, with, alone } }. Two
  // materials include one that the material line names ('2+ Effect Monsters, including a "Madolche" monster'), which
  // keeps the pairs to try few; past MATERIAL_MS the search stops and keeps what it found (lines.partial). The time
  // between a search's slices does not count.
  const MATERIAL_STEP = 3.5, MATERIAL_MS = 400;
  function* materialLinesTask(target, via) {
    const lines = new Map(), steps = [];
    let deadline = performance.now() + MATERIAL_MS;
    for (const step of via) {
      deadline += yield* fetchCheckpoint();
      // Its materials name a card or an archetype ('2 "HERO" monsters'): with "2 Effect Monsters" (Predaplant Verte
      // Anaconda) or "1 Tuner + 1+ non-Tuner monsters", nearly any two monsters make it (measured: up to 399 lines and
      // 17 s for one card).
      const kind = !via.generic?.has(step) && /"/.test(materialLine(step)) && String(step.monster_color).match(/Xyz|Synchro|Link/)?.[0].toLowerCase(), recipe = kind && materialRecipe(step);
      const nexts = recipe ? accessPhrases(step, target).filter(next => fetchRank(target, next) < Infinity) : [];
      const quoted = [...materialLine(step).matchAll(/"([^"]+)"/g)].map(match => normalize(match[1]));
      const named = card => indexedText(card).name.some(name => quoted.some(part => name === part || namePart(name, part)));
      if (nexts.length) steps.push({ step, kind, recipes: [recipe, ...(recipe.alternatives || [])], nexts, named });
    }
    if (!steps.length) return lines;
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    const fits = (recipes, materials, exact) => recipes.some(recipe => { try { return (!exact || materialTotalsFit(recipe, materials, true)) && assignMaterials(recipe, materials, exact); } catch { return false; } });
    const monsters = cards.filter(card => card.name && !card.rush && card.card_type === 'Monster' && !extraDeckMonster(card) && card.name !== target.name);
    const starters = cards.filter(card => card.name && !card.rush && card.name !== target.name && !extraDeckMonster(card) && (indexedText(card).fetch ||= fetchClauses(card)).some(phrase => phrase.fromMain && ['summon', 'add'].includes(phrase.action) && phrase.effect));
    const onField = card => normalSummonable(card) ? 'normal' : selfSummon(card).hand ? 'self' : '';
    const direct = new Map(), reaches = card => direct.get(card) ?? direct.set(card, relatedRank(card, target, 'access') < Infinity).get(card);
    const found = (card, s, other, alone) => { if (!lines.has(card)) lines.set(card, { rank: MATERIAL_STEP, via: s.step, how: { move: 'material', kind: s.kind, with: other || null, alone: !!alone } }); };
    for (const s of steps) {
      const materials = [];
      for (const card of monsters) { deadline += yield* fetchCheckpoint(); if (fits(s.recipes, [card], false)) materials.push(card); }
      const isMaterial = new Set(materials);
      const single = new Set(materials.filter(card => fits(s.recipes, [card], true))), byLevel = [new Map(), new Map()];
      for (const card of materials) for (const [i, map] of byLevel.entries()) if (!i || s.named(card)) map.set(Number(card.level), [...map.get(Number(card.level)) || [], card]);
      const namedMaterials = materials.filter(s.named);
      const works = (...used) => s.nexts.some(next => used.some(material => effectUse(s.step, next, 'summoned', s.kind, false, material)));
      // The starter alone: Normal Summoned, or Summoning itself, then the only material (a Link-1).
      for (const card of single) if (onField(card) && !reaches(card) && works(card)) found(card, s);
      for (const card of starters) {
        deadline += yield* fetchCheckpoint();
        if (performance.now() > deadline) { lines.partial = true; return lines; }
        const field = isMaterial.has(card) && onField(card);
        if (lines.has(card) || !field && !single.size || reaches(card) || !allowsSummon(card, s.step)) continue;
        for (const phrase of indexedText(card).fetch) {
          if (lines.has(card)) break;
          // "whose Level equals the number of cards banished" (Treasure Panda): which Levels is not read.
          if (!phrase.fromMain || !['summon', 'add'].includes(phrase.action) || !phrase.effect || /\b(?:Level|Rank)s? (?:equals?|is equal to) the number\b/i.test(phrase.effect.text)) continue;
          const opening = effectUse(card, phrase, 'hand', '', true);
          // Face-down, a monster is no material.
          if (!opening || phrase.action === 'summon' && /\bin face-down Defense Position\b/i.test(phrase.effect.text)) continue;
          // The starter stays on the field when it got there and its effect does not take it away.
          const stays = field && (opening.normal || field === 'self') && !/\b(?:Tribute|banish|send|discard|shuffle|return|reveal) this card\b/i.test(phrase.effect.text);
          const level = s.kind === 'xyz' ? Number(card.level) : s.kind === 'synchro' ? Number(s.step.level) - Number(card.level) : null;
          // Without the named part itself, the starter needs it in the other monster.
          const own = s.named(card) ? 0 : 1, others = stays ? level === null ? own ? namedMaterials : materials : byLevel[own].get(level) || [] : [...single];
          for (const other of others) {
            if (other.name === card.name || fetchRank(other, phrase) === Infinity || !summonAllowed(other, phrase, card, 'access')) continue;
            const out = phrase.action === 'summon' || !opening.normal && normalSummonable(other) || !!selfSummon(other).hand;
            if (!out) continue;
            if (stays && fits(s.recipes, [card, other], true) && works(card, other)) { found(card, s, other); break; }
            if (single.has(other) && works(other)) { found(card, s, other, true); break; }
          }
        }
      }
    }
    return lines;
  }
  // A starter counts only when each step really works (user, 2026-10-30): the starter's effect works from the
  // hand, and the step card's effect works where the first step puts it (added: hand; Special Summoned; Set;
  // sent: GY; banished; destroyed in the Deck: GY). Neither effect may need another effect of a card that allows
  // only 1 per turn. { rank, via: the step, how: { move: 'get' | 'summon' | 'destroy' | 'material', self: the step
  // destroys itself } }.
  function starterRank(card, target, via) {
    // An Extra Deck monster or a Skill is not in the opening hand.
    if (!target || card.name === target.name || extraDeckMonster(card) || card.card_type === 'Skill') return { rank: Infinity };
    // A card without a fetch effect starts no line but as a material (most cards: checked first, for speed).
    const material = via.material?.get(card) || { rank: Infinity };
    if (!(indexedText(card).fetch ||= fetchClauses(card)).length) return material;
    if (relatedRank(card, target, 'access') < Infinity) return directRank(card, target);
    let best = material;
    for (const step of via) {
      if (step.name === card.name) continue;
      const generic = via.generic?.has(step) ? GENERIC_STEP : 0;
      let first = relatedRank(card, step, 'access', bridgeActions(step));
      for (const way of extraDeckMonster(step) ? lineSummons(card, step) : []) first = Math.min(first, way.rank);
      if (first + generic >= best.rank) continue;
      const found = chainRank(card, step, target, generic);
      if (found.rank < best.rank) best = { ...found, via: step };
    }
    return best;
  }
  // Whether a card sent to the GY (or banished) from the Deck can still do something there. Starters and Ideas need it:
  // milling a card with no effect in the GY does not get it (user, 2026-11-04: Ideas for A Rival Appears! listed
  // Tindangle cards that "get" Tindangle Trinity, whose only line mills any Spell/Trap). Access still lists every miller.
  const GY_USE = [
    // Not "as Link Material" or "by battle" (from the field only), nor "discarded" (from the hand only).
    /\b(?:if|when) this card is sent to (?:the|your) (?:GY|Graveyard)\b(?! as (?:\w+ )?Materials?\b| by battle\b)/i,
    /\b(?:if|when) this card is sent from (?:[^.;:]*?\b)?Deck\b[^.;:]*? to (?:the|your) (?:GY|Graveyard)\b/i,
    /\b(?:if|while|when) this card is in (?:your|the) (?:GY|Graveyard)\b/i,
    /\bthis card (?:from|in) (?:your|the) (?:GY|Graveyard)\b/i,
    /\bthis card in (?:your |the )?(?:hand or GY|GY or hand|hand or Graveyard|Graveyard or hand)\b/i];
  const BANISHED_USE = [/\b(?:if|when|while) this card is (?:face-up )?banished\b/i, /\bthis (?:banished card|card (?:from|in) (?:your |the )?banishment|card is in your banishment)\b/i];
  // Destroyed in the Deck (Seed Burner): also a card with an effect when it is destroyed, except by battle or on the field.
  const DESTROYED_USE = /\b(?:if|when) this card is destroyed\b(?! by battle\b)(?![^.;:]*\b(?:by battle|on the field|in the (?:Spell & Trap|Monster) Zone|you control)\b)/i;
  function usableAfter(target, phrase) {
    const action = phrase.action;
    if (action !== 'send' && action !== 'banish') return true;
    // Banished face-down (Different Dimension Capsule), a card has no effect there.
    if (action === 'banish' && /\bface-down\b/i.test(phrase.describeWhere || '')) return false;
    const own = indexedText(target), key = action === 'send' ? 'gyUse' : 'banishedUse', text = `${target.effect || ''}\n${target.pendulum_effect || ''}`;
    own[key] ??= (action === 'send' ? GY_USE : BANISHED_USE).some(pattern => pattern.test(text));
    if (own[key]) return true;
    return !!phrase.destroy && (own.destroyedUse ??= DESTROYED_USE.test(text));
  }
  // The phrases relatedRank ranks for Access, as Starters and Ideas use them: a send or banish counts only for a card that
  // works from there (usableAfter). actions: what counts (the ⚙ by default; bridgeActions for a line's first step).
  function accessPhrases(card, target, actions = null) {
    const extra = extraDeckMonster(target);
    actions ||= accessActions[extra ? 'extra' : 'main'];
    return (indexedText(card).fetch ||= fetchClauses(card)).filter(phrase => actions.has(phrase.action) && (extra ? phrase.fromExtra : phrase.fromMain) &&
      usableAfter(target, phrase) && summonAllowed(target, phrase, card, 'access') && accessUsable(target, phrase));
  }
  // What a line's first step may do to its Main Deck step (user, 2026-11-09): the ⚙ says how the line gets the card, its
  // last step; the step before only has to get the step card where its effect works, so a search or a Special Summon
  // counts there whatever the ⚙ says (Fusion Deployment Special Summons Medius the Pure, whose Summon trigger adds
  // Artmage Power Patron: a line with only Search ticked). effectUse still checks that the step's effect works from
  // there. An Extra Deck step keeps the ⚙ (its own Summons by the starter: lineSummons).
  const bridgeSets = new WeakMap();
  function bridgeActions(step) {
    const own = accessActions[extraDeckMonster(step) ? 'extra' : 'main'];
    if (extraDeckMonster(step)) return own;
    if (!bridgeSets.has(own)) bridgeSets.set(own, new Set([...own, 'add', 'summon']));
    return bridgeSets.get(own);
  }
  // "you cannot Normal Summon/Set or Special Summon monsters with the added monster's name, also your monsters with that
  // name cannot activate their effects" (Fusion Conscription): the monster it got does nothing that turn.
  const FORBIDS_STEP = /\byour monsters with (?:that|the same|the added monster's) name cannot activate (?:their|its) effects\b/i;
  const forbidsStep = (step, phrase) => step.card_type === 'Monster' && FORBIDS_STEP.test(phrase.effect?.text || '');
  // A monster the starter Special Summons from the Extra Deck by its own effect, with nothing but itself as material
  // ("attach this card ... to that monster as material (this is treated as an Xyz Summon)") or with none: a move of
  // the line like the Normal Summon, counted whatever the ⚙ says. An effect that needs another monster you control
  // (Power Patron DoomZ, Rank-Up-Magic) does not count; "the same Rank as this card's Level" is checked.
  function lineSummons(card, step) {
    if (!extraDeckMonster(step) || !allowsSummon(card, step)) return [];
    const ways = [];
    for (const { phrase, material } of lineSummonPhrases(card)) {
      if (!summonAllowed(step, phrase, card, 'access') || /\bwith the same Rank as this card's (?:original )?Level\b/i.test(phrase.effect.text) && Number(step.level) !== Number(card.level)) continue;
      const rank = actionRank(fetchRank(step, phrase), phrase), treated = phrase.effect.text.match(/\btreated as an? (Fusion|Synchro|Xyz|Link) Summon\b/i);
      if (rank < Infinity) ways.push({ phrase, rank, summon: treated ? treated[1].toLowerCase() : phrase.summon, material: material ? card : null });
    }
    return ways;
  }
  // The card's Special Summons from the Extra Deck that a one-card line can use, once per card. A Fusion, Synchro, Xyz or
  // Link Summon ("Fusion Summon 1 Fusion Monster ..., using monsters from your hand or field") takes other materials. An
  // older Spell's cost is a sentence of its own ("Send 1 face-up "Neo-Spacian" monster you control to the GY. Special
  // Summon 1 Level 4 monster with the same name ..."). "While ... the Summoned monster ... its effects are negated"
  // (Instant Contact): a one-card line does not have what lifts it.
  function lineSummonPhrases(card) {
    const entry = indexedText(card);
    if (entry.lineSummons) return entry.lineSummons;
    const phrases = (entry.fetch ||= fetchClauses(card)).filter(phrase => phrase.action === 'summon' && phrase.summon === 'special' && phrase.fromExtra && phrase.effect);
    if (!phrases.length || /\bthe Summoned monster\b[^.]*\b(?:its|their) effects (?:are|is) negated\b/i.test(quoteText(card.effect))) return entry.lineSummons = [];
    const effects = [...new Set(cardClauses(card).effects)];
    return entry.lineSummons = phrases.map(phrase => {
      const at = effects.indexOf(phrase.effect), before = at > 0 && card.card_type !== 'Monster' && !/[:;]/.test(effects[at - 1].text) ? `${effects[at - 1].text} ` : '';
      return { phrase, material: ownMaterial(before + phrase.effect.text) };
    }).filter(way => way.material !== null);
  }
  // The material of an Extra Deck Summon by effect: true, the card itself ("attach this card ... to that monster as
  // material"); false, none ("Pay 1000 LP; Special Summon 1 Level 5 or lower Fusion Monster"); null when the effect
  // needs another card of yours, as material, as a cost or target ("Tribute 1 monster", "Target 2 face-up Xyz
  // Monsters", "reveal 1 ... in your hand") or to compare with ("the same Level as the Tributed monster", "that
  // mentions that card", "1 Rank higher than").
  function ownMaterial(text) {
    const own = text.replace(/\bthis (?:card|monster)(?: you control)?\b/gi, 'ITSELF').replace(/\bto (?:that|the Summoned) monster\b/gi, 'to IT');
    if (/\byou control\b|\b(?:target|Tribute|send|banish|shuffle|return|reveal|detach|discard|remove|excavate)\w*\s+(?:up to\s+)?(?:\d+|a|an|one|two|all)\b|\bITSELF and (?:up to )?(?:\d+|a|an|one|two)\b|\b(?:removed|Tributed|sent|banished|returned|targeted|destroyed|revealed|detached|discarded) (?:monsters?|cards?)\b|\bthat (?:monster|target|card)s?\b|\bthe one\b|\b(?:Rank|Level)s? (?:higher|lower) than\b|\bthe same (?:Level|Rank|Type|Attribute) as (?:the|that)\b|\bwith the same name\b|\bcombined\b|\bLink Monsters? points? to\b/i.test(own)) return null;
    if (/\battach ITSELF\b|\busing (?:only )?ITSELF as\b|\bby using ITSELF\b/i.test(own)) return true;
    return /\bmaterials?\b/i.test(own) ? null : false;
  }
  // "also you cannot Special Summon from the Extra Deck for the rest of this turn, except Psychic monsters" (Serene
  // Psychic Girl), "You cannot Special Summon from the Extra Deck, except Xyz Monsters": what the starter still lets
  // the line Summon from the Extra Deck, as phrases.
  function summonLimits(card) {
    const entry = indexedText(card);
    if (entry.summonLimits) return entry.summonLimits;
    const { names, clauses } = cardClauses(card), limits = [];
    for (const clause of clauses) {
      const match = clause.match(/\bcannot Special Summon(?: monsters)?(?: from the Extra Deck)?\b[^,]*?,?\s*except (?:for )?(.+)$/i), phrase = match && fetchPhrase(match[1], names, '', true);
      if (phrase) limits.push(phrase);
    }
    return entry.summonLimits = limits;
  }
  const allowsSummon = (card, step) => summonLimits(card).every(limit => fetchRank(step, limit, true) < Infinity);
  const PLACE = { add: 'hand', summon: 'summoned', set: 'set', send: 'gy', banish: 'banished' }, CHANCE_STEP = 4, DIRECT_STEP = -10;
  // A Normal or Quick-Play Spell, or a Normal Trap activated from the hand, is in the GY once it resolves: its GY
  // effect can follow.
  const resolvesToGY = card => (card.card_type === 'Spell' && ['Normal', 'Quick-Play'].includes(card.type) || card.card_type === 'Trap' && card.type === 'Normal' && activatable(card, 'hand')) && !onlyOneEffect(card) && activationAlone(card);
  // Its activation, the first effect that is not a note ("(This card is always treated as ...)", "You can only activate 1 ..."), works alone.
  const activationAlone = card => { const first = [...new Set(cardClauses(card).effects)].find(effect => !effect.pendulum && !/^\(|^You can only\b/i.test(effect.text)); return !first || lineAlone(card, first); };
  // An effect's own Fusion, Synchro, Xyz or Link Summon takes materials the line does not have ("Xyz Summon 1 Xyz
  // Monster, using only "Goblin" monsters you control": Goblin Biker Grand Stampede), as does a Summon that uses or
  // returns another card (Clock Lizard: "return 1 Fusion Monster from your GY to the Extra Deck, then Fusion Summon").
  const summonsAlone = (phrase, step) => phrase.action !== 'summon' || !extraDeckMonster(step) || !/\b(?:Fusion|Synchro|Xyz|Link) Summon(?! Monster)\b/i.test(phrase.effect?.text.replace(/\btreated as an? \w+ Summon\b/gi, ' ') || '') && ownMaterial(phrase.effect?.text || '') !== null;
  // One-card starters (user, 2026-10-30): an Access card whose own effect gets the card under the same rules as a
  // line's first step (from the hand, or a resolved Spell's GY effect), before every line. Not one that waits for
  // the End Phase; one that needs more (a trigger, a cost, a condition) is no starter.
  // keep: an extra test on each phrase (Suggest roles leaves out placing a monster in the S/T Zone).
  function directRank(card, target, keep = null) {
    let best = { rank: Infinity };
    const resolves = resolvesToGY(card);
    for (const phrase of accessPhrases(card, target)) {
      const rank = actionRank(fetchRank(target, phrase), phrase) + DIRECT_STEP;
      if (rank >= best.rank || keep && !keep(phrase) || !summonsAlone(phrase, target) || /\bEnd Phase\b/i.test(phrase.effect?.condition || '')) continue;
      if (!(effectUse(card, phrase, 'hand', '', true) || resolves && effectUse(card, phrase, 'gy', '', true))) continue;
      const chance = chanceOf(phrase.effect), total = rank + (chance ? CHANCE_STEP : 0);
      if (total < best.rank) best = { rank: total, how: { move: 'direct', action: phrase.action, chance } };
    }
    return best;
  }
  // Ideas (user, 2026-10-30): every line of one or two cards that gets the card, also those the Starters leave out, each
  // with what it needs in the cards' own words (a condition, a cost, a trigger, a place): ideas for bridges and loops.
  // The Starters come first (their own ranks), then the Access cards that need something (IDEA_STEP), then lines through
  // one step, generic searchers included ("add 1 Normal Spell": Endymion, the Mighty Master of Magic), those that need
  // less first. A card tries its IDEA_TRIES best steps.
  const IDEA_STEP = 20, IDEA_TRIES = 6;
  // A need you cannot bring about yourself, on your own turn (0.9.4, playtest F3: Ideas for Dark Magician opened with
  // "Apprentice Magician → Magician's Robe: when destroyed by battle"): battle, damage, the opponent's moves, counters that
  // build up. Such lines come after every plan (IDEA_SITUATIONAL) and say so; none is dropped (user's design, 2026-10-30).
  const IDEA_SITUATIONAL = 60;
  const situationalNeed = need => /\bby battle\b|\bbattles?\b|\battack(?:s|ed|ing)?\b|\bdamage\b|\bopponent\b|\bthey\b|\bcounters?\b|\bLP (?:are|is) \d+ or less\b/i.test(need || '');
  const ideaVia = target => labDrain(ideaViaTask(target));
  function* ideaViaTask(target) {
    if (!target) return [];
    const cards = Array.isArray(window.Cards) ? window.Cards : [], seen = new Set(), steps = [];
    for (const card of cards) {
      yield* fetchCheckpoint();
      if (!card.name || card.rush || card.card_type === 'Skill' || card.name === target.name || seen.has(card.name)) continue;
      const rank = relatedRank(card, target, 'access');
      if (rank < Infinity) { seen.add(card.name); steps.push({ card, rank, extra: extraDeckMonster(card) }); }
    }
    return steps.sort((a, b) => a.rank - b.rank);
  }
  // An Extra Deck monster is an Idea too (user, 2026-11-14: Ideas for Swiftwind Panther Warrior had no Xyz that searches
  // it, or searches a card that gets it): it is not in the opening hand, so it needs its own Summon, and its effects are
  // read on the field after that Summon (an Xyz Summoned with materials can detach them). That Summon is a need like any
  // other: on its own it ranks as the two-step lines rank a need (IDEA_EXTRA), so it comes after equal Main Deck lines.
  const IDEA_EXTRA = 10;
  // A step whose effect needs it Normal, Tribute or Flip Summoned ("When this Tribute Summoned card is sent from the field
  // to the GY": Vampire Dragon) is no idea when the first card leaves it anywhere but the hand (user, 2026-11-15: Castle of
  // Vampire Special Summons it from the Deck, so it never was Tribute Summoned); a Set monster can still be Flip Summoned.
  function summonedOutOfReach(condition, place) {
    const match = String(condition || '').match(/\bthis (Normal|Tribute|Flip) Summoned card\b|\bthis card is ((?:(?:Normal|Tribute|Flip|Special|Ritual|Fusion|Synchro|Xyz|Link|Pendulum),? (?:or |and(?:\/or)? )?)+)Summoned\b/i);
    if (!match || place === 'hand') return false;
    const kinds = (match[1] || match[2]).match(/\w+/g).filter(word => !/^(?:or|and)$/i.test(word)).map(word => word.toLowerCase());
    return kinds.every(kind => ['normal', 'tribute'].includes(kind) || kind === 'flip' && place !== 'set');
  }
  function ideaRank(card, target, via, steps) {
    if (!target || card.name === target.name || card.card_type === 'Skill') return { rank: Infinity };
    // "Must be Special Summoned (from your Extra Deck) by sending the above cards ..." (Arcana Force EX): no Fusion Summon.
    const extra = extraDeckMonster(card), kind = extra && !/\bMust (?:first )?be Special Summoned\b/i.test(card.effect || '') && String(card.monster_color).match(/Fusion|Synchro|Xyz|Link/)?.[0];
    const summonNeed = extra ? kind ? `its ${kind} Summon` : 'its Special Summon from the Extra Deck' : '', origin = extra ? 'summoned' : 'hand', summon = extra ? (kind || 'special').toLowerCase() : '';
    // Most cards take nothing out of a Deck: they reach no step, and are Starters only through a material line (for speed:
    // measured on the phone, Dark Magician took 6.7 s before this).
    const own = indexedText(card).fetch ||= fetchClauses(card), bridge = bridgeActions({ card_type: 'Spell' }), decks = { main: own.filter(phrase => bridge.has(phrase.action) && phrase.fromMain),
      extra: own.filter(phrase => accessActions.extra.has(phrase.action) && phrase.fromExtra) };
    if (!decks.main.length && !decks.extra.length && !lineSummonPhrases(card).length) return via.material?.get(card) || { rank: Infinity };
    // The steps it reaches, once; a step of a kind none of its effects can fetch ("1 Spell" for a monster step) is not tried.
    // This is relatedRank(card, step) < Infinity over the phrases already sorted by Deck (most of a search's time).
    const fetchable = (step, phrases) => phrases.some(phrase => phrase.alternatives || !phrase.kinds || phrase.kinds.includes(step.card_type));
    // An Extra Deck step it Summons with materials the line does not have ("Fusion Summon 1 Fusion Monster ..., using monsters
    // from your hand or field": Polymerization) is no step (user, 2026-11-11: before, such lines filled Ideas).
    const reaches = (step, phrases) => phrases.some(phrase => summonAllowed(step, phrase, card, 'access') && accessUsable(step, phrase) && summonsAlone(phrase, step) && fetchRank(step, phrase) < Infinity);
    const reached = steps.filter(({ card: step, extra }) => step.name !== card.name && fetchable(step, decks[extra ? 'extra' : 'main']) && reaches(step, decks[extra ? 'extra' : 'main'])), direct = relatedRank(card, target, 'access') < Infinity;
    if (!reached.length && !direct && !lineSummonPhrases(card).length) return via.material?.get(card) || { rank: Infinity };
    const sure = starterRank(card, target, via);
    if (sure.rank < Infinity) return sure;
    const resolves = resolvesToGY(card), opening = phrase => effectUse(card, phrase, origin, summon, true) || resolves && effectUse(card, phrase, 'gy', '', true);
    // What the card needs for this effect; an Extra Deck monster first needs its Summon.
    const needOf = (phrase, step) => [summonNeed, !opening(phrase) ? effectNeed(card, phrase, origin, summon, true) : /\bEnd Phase\b/i.test(phrase.effect?.condition || '') ? 'the End Phase' : summonsAlone(phrase, step) ? '' : 'materials for its Summon'].filter(Boolean).join('; ');
    // On its own, with what it needs.
    if (direct) {
      let best = { rank: Infinity };
      for (const phrase of accessPhrases(card, target)) {
        const rank = actionRank(fetchRank(target, phrase), phrase);
        if (rank === Infinity) continue;
        const need = needOf(phrase, target);
        const chance = chanceOf(phrase.effect), situational = situationalNeed(need), total = IDEA_STEP + (extra ? IDEA_EXTRA : 0) + rank + (chance ? CHANCE_STEP : 0) + (situational ? IDEA_SITUATIONAL : 0);
        if (total < best.rank) best = { rank: total, how: { move: 'direct', action: phrase.action, chance, idea: { starter: need, situational } } };
      }
      return best;
    }
    // Through one step: the card's effect that gets the step, then the step's that gets the card.
    let best = { rank: Infinity }, tries = 0;
    for (const { card: step, rank: second } of reached) {
      for (const first of accessPhrases(card, step, bridgeActions(step))) {
        const firstRank = fetchRank(step, first);
        if (firstRank === Infinity || !summonsAlone(first, step)) continue;
        // A starter that works only "During the End Phase" (Watch Cat) leaves the step no Main Phase.
        const open = opening(first), starter = needOf(first, step);
        const place = first.destroy ? 'destroyed' : first.action === 'summon' && /\bin face-down Defense Position\b/i.test(first.effect?.text || '') && !/\bor face-down Defense Position\b/i.test(first.effect?.text || '') ? 'set' : PLACE[first.action];
        for (const next of accessPhrases(step, target)) {
          if (fetchRank(target, next) === Infinity || summonedOutOfReach(next.effect?.condition, place)) continue;
          // "Special Summon 1 Level 3 Fiend monster ..., but negate its effects" (Tour Guide From the Underworld), as in chainRank.
          const negated = place === 'summoned' && /\b(?:its|their) effects (?:are|is) negated\b|\bnegate (?:its|their) effects\b|\bwith (?:its|their) effects negated\b/i.test(first.effect?.text || '');
          const stepNeed = negated ? 'effects that its Summon does not negate' : forbidsStep(step, first) ? 'effects that its first card does not forbid that turn' : effectUse(step, next, place, first.summon, !open?.normal) ? '' : effectNeed(step, next, place, first.summon, !open?.normal);
          const situational = situationalNeed(starter) || situationalNeed(stepNeed);
          const chance = chanceOf(first.effect) || chanceOf(next.effect), total = IDEA_STEP + 10 * (1 + !!starter + !!stepNeed) + actionRank(firstRank, first) + second + (chance ? CHANCE_STEP : 0) + (situational ? IDEA_SITUATIONAL : 0);
          if (total < best.rank) best = { rank: total, via: step, how: { move: first.destroy ? 'destroy' : 'get', action: next.action, chance, idea: { starter, step: stepNeed, generic: second >= GENERIC_STEP, situational } } };
        }
      }
      if (++tries >= IDEA_TRIES) break;
    }
    return best;
  }
  // Access, Starters and Ideas in slices (Ideas for "Infernoble Arms - Durendal" kept the user's DuelingBook tab busy
  // for 13 s, 2026-10-30): the card texts are read, then the steps and every card's rank worked out FETCH_SLICE_MS at a
  // time, with "Searching…" in the meantime; the search then reads the ranks. A search that fits in the first slice
  // ends at once, as before. The last FETCH_KEEP stay, for the target, the ⚙ choices and the catalog. A catalog of
  // fewer than FETCH_SLICED_FROM cards (DuelingBook's has 18,532) is searched at once, as before.
  const FETCH_SLICE_MS = 40, FETCH_KEEP = 4, FETCH_SLICED_FROM = 1000, FETCH_MODES = ['access', 'starters', 'ideas'], fetchRankCache = new Map();
  let fetchSlice = null;
  // A pause between slices, when the slice's time is up; returns the time paused, which a time limit inside the
  // work (MATERIAL_MS) does not count. Outside a slice it never pauses.
  function* fetchCheckpoint() {
    if (!fetchSlice || performance.now() < fetchSlice.deadline) return 0;
    const at = performance.now();
    yield;
    return performance.now() - at;
  }
  const fetchKey = (mode, target) => `${mode}:${target.id}:${[...accessActions.main]}:${[...accessActions.extra]}`;
  function cachedRanks(key) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [], entry = fetchRankCache.get(key);
    return entry?.cards === cards && entry.size === cards.length && entry.version === window.cards_fingerprint ? entry : null;
  }
  // card → what matches() would work out for it: a rank (Access) or { rank, via, how } (Starters, Ideas).
  function* fetchRanksTask(mode, target, progress) {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    progress.total = 2 * cards.length;
    // The catalog's indexes first: built in one go on first use, they took 40–340 ms each (catalog 787, Node).
    yield* labPrepareReferences(cards); yield* archetypeIndexTask(cards); yield* quoteIndexTask(cards); yield* listedIndexTask(cards); yield* ritualDeckTask(cards);
    for (const card of cards) {
      if (card.name && !card.rush) indexedText(card).fetch ||= fetchClauses(card);
      progress.done++; yield* fetchCheckpoint();
    }
    const via = mode === 'access' ? null : yield* starterViaTask(target), steps = mode === 'ideas' ? yield* ideaViaTask(target) : null, found = new Map();
    for (const card of cards) {
      if (card.name && !card.rush) found.set(card, mode === 'access' ? relatedRank(card, target, 'access') : mode === 'ideas' ? ideaRank(card, target, via, steps) : starterRank(card, target, via));
      progress.done++; yield* fetchCheckpoint();
    }
    return { cards, size: cards.length, via, steps, found };
  }
  // Runs the task in slices from now, the first one before it returns: done(job) once it ends, stopped(job) when it is
  // no longer valid (the constructor closed, the catalog changed); cancel() stops it.
  function startFetchJob(mode, target, key, { valid, progress, done, stopped: dropped, task = null }) {
    const cards = window.Cards, size = cards?.length, version = window.cards_fingerprint;
    const state = { done: 0, total: 1 }, iterator = task ? task(state) : fetchRanksTask(mode, target, state);
    let stopped = false, channel = null, timer = null;
    const job = { key, state, get stopped() { return stopped; } };
    job.cancel = () => { stopped = true; if (timer !== null) clearTimeout(timer); channel?.port1.close(); channel?.port2.close(); channel = null; };
    const slice = () => {
      if (stopped) return;
      if (!valid() || window.Cards !== cards || cards.length !== size || window.cards_fingerprint !== version) { job.cancel(); dropped?.(job); return; }
      fetchSlice = { deadline: performance.now() + (task ? DESCRIBE_SLICE_MS : FETCH_SLICE_MS) };
      let step;
      try { step = iterator.next(); }
      catch (error) { job.cancel(); throw error; }
      finally { fetchSlice = null; }
      if (step.done) {
        job.cancel();
        fetchRankCache.delete(key); fetchRankCache.set(key, { ...step.value, version });
        while (fetchRankCache.size > FETCH_KEEP) fetchRankCache.delete(fetchRankCache.keys().next().value);
        done(job);
        return;
      }
      progress(job);
      if (typeof MessageChannel === 'function') {
        if (!channel) { channel = new MessageChannel(); channel.port1.onmessage = slice; }
        channel.port2.postMessage(null);
      } else timer = setTimeout(slice, 0);
    };
    slice();
    return job;
  }
  // What an effect needs that a one-card line does not give, in the card's words ('' when nothing is missing).
  const PLACE_WORDS = { hand: 'to be in your hand', gy: 'to be in the GY', banished: 'to be banished', field: 'to be on the field', pendulum: 'to be in a Pendulum Zone',
    destroyed: 'to be destroyed', 'destroyed:field': 'to be destroyed on the field', 'summon:special': 'to be Special Summoned', 'summon:hand': 'to be Special Summoned from the hand',
    'summon:gy': 'to be Special Summoned from the GY', card: 'to be activated' };
  function effectNeed(card, phrase, place, summon, normal) {
    const effect = phrase.effect;
    if (!effect) return '';
    const names = cardClauses(card).names, words = text => String(text).replace(/§(\d+)§/g, (all, n) => names[n] ?? all).replace(/\s+/g, ' ').replace(/^[)\s]+/, '').trim().replace(/[:;,]$/, '');
    const clip = text => text.length > 140 ? `${text.slice(0, 139)}…` : text;
    if (phrase.dependent && onlyOneEffect(card)) return 'another of its effects first, and it allows only 1 per turn';
    const alone = aloneReason(card, effect, []);
    if (alone) {
      // A bullet's label ("●5 or more:", "●You:") reads with its header, or the sentence before that counts: "based on the
      // number of "Spellbook" Spell Cards ..." (Reaper of Prophecy, whose bullets have no "these effects" header).
      let text = words(alone);
      if (text.length < 20) {
        const list = [...new Set(cardClauses(card).effects)], before = list.slice(Math.max(0, list.indexOf(effect) - 6), list.indexOf(effect)).reverse();
        const head = effect.own !== undefined ? effect.text.slice(0, effect.text.length - effect.own.length) : (before.find(other => /\bnumber of\b/i.test(other.text)) || before[0])?.text || '';
        const count = words(head).match(/\bnumber of [^.;]*/i)?.[0];
        // "●3:" under "the number of Piece Counters" reads "3 Piece Counters" (0.9.4, playtest W2: "3; the number of Piece Counters").
        const amount = text.match(/^(\d+)(\+| or more)?$/);
        // "●3:" under "detach 2 to 4 materials" (Primathmech Alembertian), "●Tails:" under a coin toss (Arcana Force EX).
        const detach = amount && before.some(other => /\bdetach \d+ (?:to|or) \d+ materials?\b/i.test(other.text));
        if (detach) text = `${amount[1]} materials to detach`;
        else if (/^(?:Heads|Tails)$/i.test(text)) text = `the coin to land ${text}`;
        else text = count && amount ? `${amount[1]}${amount[2] ? ' or more' : ''} ${count.replace(/^number of\s+/i, '')}` : count ? `${text} (the ${count})` : head ? `${text}: ${words(head)}` : text;
      }
      text = text.replace(/^(\d+)(\+| or more)?\s*[;:]\s*(?:the )?number of\s+/i, (all, n, more) => `${n}${more ? ' or more' : ''} `);
      return clip(text);
    }
    if (phrase.when && phrase.when.replace(LINE_CONDITION, ' ').trim()) return words(`if ${phrase.when}`);
    const needs = phrase.where ||= effectNeeds(card, effect);
    if (!needs.length || needs.includes('never')) return words(effect.condition) || 'more than the line';
    if (card.card_type === 'Trap' && needs.includes('card')) return 'to be Set a turn before';
    // A Level 5 or higher monster in the hand gets to the field by a Tribute Summon.
    if (place === 'hand' && card.card_type === 'Monster' && !normalSummonable(card) && needs.every(need => need === 'field' || need === 'summon:normal')) return summonRule(card).noNormal ? 'its Special Summon (it cannot be Normal Summoned)' : tributeSummon(card);
    return [...new Set(needs.map(need => need === 'summon:normal' ? (!normalSummonable(card) ? tributeSummon(card) : normal ? 'its Normal Summon' : 'a second Normal Summon')
      : PLACE_WORDS[need] || (need.startsWith('summon:') ? `to be ${need[7].toUpperCase()}${need.slice(8)} Summoned` : need)))].join(' or ');
  }
  function chainRank(card, step, target, generic = 0) {
    let best = { rank: Infinity };
    const resolves = resolvesToGY(card), summons = phrase => summonsAlone(phrase, step);
    const firsts = [...accessPhrases(card, step, bridgeActions(step)).filter(summons).map(phrase => ({ phrase, rank: actionRank(fetchRank(step, phrase), phrase), summon: phrase.summon, material: null })), ...lineSummons(card, step).map(way => ({ ...way, extra: true }))];
    for (const { phrase: first, rank: own, summon, material, extra } of firsts) {
      const rank = own + generic;
      const opening = rank < best.rank && (effectUse(card, first, 'hand', '', true) || resolves && effectUse(card, first, 'gy', '', true));
      if (!opening) continue;
      // Special Summoned face-down, a monster cannot use its effects; destroyed in the Deck, a card is in the GY.
      const place = extra ? 'summoned' : first.destroy ? 'destroyed' : first.action === 'summon' && /\bin face-down Defense Position\b/i.test(first.effect?.text || '') && !/\bor face-down Defense Position\b/i.test(first.effect?.text || '') ? 'set' : PLACE[first.action];
      // "its effects are negated" (Instant Contact while "Elemental HERO Neos" is not there): the Summoned step does nothing.
      if (place === 'summoned' && /\b(?:its|their) effects (?:are|is) negated\b|\bnegate (?:its|their) effects\b|\bwith (?:its|their) effects negated\b/i.test(first.effect?.text || '') || forbidsStep(step, first)) continue;
      // The starter Normal Summoned (or Summoned by itself) stays on the field, unless its effect takes it away: it may
      // pay the step's cost. An effect "During the End Phase" (Kuribandit, Watch Cat) leaves no Main Phase: the step can
      // then only use an effect that starts by itself (Summoned, sent, banished), a Quick Effect or a Quick-Play Spell.
      const others = card.card_type === 'Monster' && (opening.normal || (first.where || []).some(need => need === 'field' || need.startsWith('summon'))) && !/\b(?:Tribute|banish|send|discard|shuffle|return|reveal) this card\b/i.test(first.effect?.text || '') ? [card] : [];
      const late = /\bEnd Phase\b/i.test(first.effect?.condition || '');
      // "You cannot Summon other monsters the turn you activate this card" (Dark Magic Curtain) after the line Summoned.
      const summoned = { normal: !!opening.normal, special: !!extra || /\bSpecial Summon/i.test(first.effect?.text || '') || !!others.length && !opening.normal };
      const barred = indexedText(step).barred ??= (step.card_type === 'Monster' ? '' : quoteText(step.effect)).match(/\byou cannot (Normal Summon\/Set or Special Summon|Special Summon|Normal Summon|Summon)(?: other)? monsters?\b[^.]*?\bthe turn you activate this (?:card|effect)\b(?!,?\s*except)/i)?.[1] || '';
      if (/^Summon|or Special/i.test(barred) ? summoned.normal || summoned.special : /^Special/i.test(barred) ? summoned.special : /^Normal/i.test(barred) && summoned.normal) continue;
      // The step's effect that gets the card, not another of its effects.
      for (const next of accessPhrases(step, target)) {
        if (fetchRank(target, next) === Infinity) continue;
        if (late && !(/^\s*(?:If|When)\b/i.test(next.effect?.condition || '') && !/\bMain Phase\b/i.test(next.effect?.condition || '') || /\(Quick Effect\)/i.test(next.effect?.condition || '') || step.card_type === 'Spell' && step.type === 'Quick-Play' && place === 'hand')) continue;
        const use = effectUse(step, next, place, summon, !opening.normal && !late, material, others);
        // A generic step counts only through the line's Extra Deck Summon or its destruction.
        if (!use || generic && !extra && !use.destroyed) continue;
        // A line by chance comes after the sure ones, and says what has to go your way.
        const chance = chanceOf(first.effect) || chanceOf(next.effect), total = rank + (chance ? CHANCE_STEP : 0);
        if (total < best.rank) best = { rank: total, how: { move: extra ? 'summon' : first.destroy ? 'destroy' : 'get', self: use.destroyed === 'self', chance, action: next.action } };
        if (!chance) break;
      }
    }
    return best;
  }
  // Where a card must be for an effect to work, from its condition and its text: any of 'summon:normal',
  // 'summon:special', 'summon:<procedure>', 'summon:hand' / 'summon:gy' (Special Summoned from there), 'field',
  // 'hand', 'gy', 'banished', 'pendulum', 'card' (a Spell/Trap in the hand or Set), 'destroyed' (by a card effect,
  // anywhere), 'destroyed:field' (on the field) or 'never': it needs more than the step (destroyed by battle or by
  // the opponent, flipped, Tributed, sent from the field) or waits a turn.
  function effectNeeds(card, { condition, text, pendulum }) {
    if (pendulum) return ['pendulum'];
    if (/\bexcept the turn (?:this card|it) was sent to the (?:GY|Graveyard)\b|\bduring (?:the|your) next Standby Phase\b/i.test(`${condition} ${text}`)) return ['never'];
    // "If this card is destroyed by card effect", "If this card on the field is destroyed by battle or card effect",
    // "If this card is Normal or Special Summoned, or destroyed by card effect": the line may destroy it.
    const destroyed = condition.match(/\bthis (?:face-up )?card (?:((?:in|on) the (?:field|Monster Zone)|in your possession) )?(?:is |was )?(?:(?:Normal|Special|Flip|Tribute)\b[^,:]*?\bSummoned,? or )?destroyed\b([^:]*)/i);
    const destroyable = destroyed && !/\bopponent\b|\bin your possession\b/i.test(destroyed[0]) && !(/\bby battle\b/i.test(destroyed[2]) && !/\beffects?\b/i.test(destroyed[2]));
    const rest = destroyable ? condition.replace(destroyed[0], ' ') : condition;
    // "If this Fusion Summoned card is destroyed", "If this Synchro Summoned card is sent to the GY as Synchro Material",
    // "If this Set card ... has left the field", "If an Effect Monster(s) is Special Summoned to a zone(s) this card
    // points to", "When your opponent Special Summons a monster": more than the line does (unless "this card is Link
    // Summoned, or ..." gives another way: Cyberse Contract Witch).
    if (!/\bthis card is\b[^:]*?\bSummoned\b/i.test(rest) && /\b(?:a|an|another|other|1|one|your|your opponent's)\b[^:]*?\bmonsters?(?:\(s\))? (?:is|are) (?:(?:Normal|Special|Tribute|Flip|Ritual|Fusion|Synchro|Xyz|Link|Pendulum) )?Summoned\b|\b(?:you|your opponent|a player) (?:(?:Normal|Special|Tribute|Ritual|Fusion|Synchro|Xyz|Link|Pendulum) )?Summons?\b/i.test(rest)) return ['never'];
    if (/^\s*FLIP\b/i.test(condition) || destroyed && !destroyable && !/\bSummoned\b/i.test(destroyed[0]) || /\bthis (?:(?:Normal|Tribute|Special|Ritual|Fusion|Synchro|Xyz|Link|Pendulum) Summoned|Set) card\b/i.test(condition) || /\bthis card (?:is |was |has )?(?:destroyed|Tributed|flipped|detached|returned|targeted|used as|attacked|attacks|battles|leaves the field|left the field|destroys)\b|\bthis (?:face-up )?card (?:is |was )?(?:sent|banished|removed) from the (?:field|Monster Zone)\b|\bthis (?:face-up )?card (?:in|on) the (?:field|Monster Zone) (?:leaves|is destroyed)\b/i.test(rest)) return ['never'];
    const needs = new Set(), summoned = condition.match(/\bthis card (?:is|was) ((?:(?:Normal|Special|Tribute|Flip|Ritual|Fusion|Synchro|Xyz|Link|Pendulum),? (?:or |and(?:\/or)? )?)*)Summoned\b(?: from (?:your |the )?((?:hand|GY|Graveyard|Deck|Extra Deck|banishment)(?:,? (?:or |and(?:\/or)? )?(?:hand|GY|Graveyard|Deck|Extra Deck|banishment))*))?/i);
    if (summoned) {
      const kinds = summoned[1].match(/\w+/g)?.filter(word => !/^(?:or|and)$/i.test(word)).map(word => word.toLowerCase()) || ['normal', 'special'], from = String(summoned[2] || '');
      for (const kind of kinds) {
        if (kind === 'normal') needs.add('summon:normal');
        else if (kind === 'special') {
          if (!from || /deck/i.test(from)) needs.add('summon:special');
          if (/hand/i.test(from)) needs.add('summon:hand');
          if (/GY|Graveyard/i.test(from)) needs.add('summon:gy');
        }
        else if (!['tribute', 'flip'].includes(kind)) needs.add(`summon:${kind}`);
      }
    }
    if (destroyable) needs.add(destroyed[1] ? 'destroyed:field' : 'destroyed');
    const all = `${condition} ${text}`;
    for (const match of all.matchAll(/\bthis card (?:is )?(?:in|from) (?:your |the )?((?:hand|GY|Graveyard|banishment)(?:,? (?:or |and(?:\/or)? )?(?:hand|GY|Graveyard|banishment))*)/gi))
      for (const place of match[1].match(/hand|GY|Graveyard|banishment/gi)) needs.add(/^hand$/i.test(place) ? 'hand' : /^banishment$/i.test(place) ? 'banished' : 'gy');
    if (/\b(?:discard|reveal) this card\b|\bthis card is added to (?:your|the) hand\b/i.test(all)) needs.add('hand');
    const sent = condition.match(/\bthis card is (?:sent|discarded) (?:from (?:the |your )?([\w ,/]+?) )?to the (?:GY|Graveyard)\b/i);
    if (sent && (!sent[1] || /deck/i.test(sent[1]))) needs.add('gy');
    if (/\bthis card is (?:currently )?banished\b|\bthis banished card\b/i.test(condition)) needs.add('banished');
    if (!needs.size) needs.add(summoned || sent ? 'never' : card.card_type === 'Monster' ? 'field' : 'card');
    return [...needs];
  }
  // "You can only use 1 "X" effect per turn": one effect of the card in a turn.
  const onlyOneEffect = card => indexedText(card).oneEffect ??= /\bYou can only use 1 (?:"+[^"]+"+ effect|of (?:the (?:following|preceding|above)|these|this card's|its) effects(?: of "+[^"]+"+)?) per turn\b/i.test(quoteText(card.effect + ' ' + (card.pendulum_effect || '')));
  // From the hand, a monster reaches the field by its Normal Summon or by Special Summoning itself.
  // Without Tributing, or a Trap activated from the hand, when the line meets the condition before it ("If you control no
  // monsters", "If your opponent has 2 or more cards in their hand"; not "If your opponent controls a monster", nor "If
  // your LP are 1000 or less").
  const permitted = (card, words) => [...quoteText(card.effect).matchAll(new RegExp(String.raw`(?:^|[.:\n]\s*)([^.:\n]*?)\b(?:you can |can be )?${words}`, 'gi'))]
    .some(match => !match[1].replace(/\byour opponent has (?:\d+|two) or more cards in (?:their|his or her) hand\b/gi, ' ').replace(LINE_CONDITION, ' ').trim());
  // Playtest (2026-11-04): "needs a Tribute Summon" on Nervedo, whose text names no Tribute, read as a reader error. It
  // comes from the Level (10, in the hand), so the need says so: "a Tribute Summon (Level 10: 2 Tributes)". The card's
  // own count wins ("Requires 3 Tributes to Normal Summon").
  function tributeSummon(card) {
    const level = Number(card.level), own = String(card.effect || '').match(/\bRequires (\d) Tributes? to Normal Summon\b/i);
    const count = own ? Number(own[1]) : level >= 7 ? 2 : level >= 5 ? 1 : 0;
    return count && level ? `a Tribute Summon (Level ${level}: ${count} Tribute${count > 1 ? 's' : ''})` : 'a Tribute Summon';
  }
  const normalSummonable = card => card.card_type === 'Monster' && !extraDeckMonster(card) && !summonRule(card).noNormal && (Number(card.level) <= 4 || permitted(card, 'Normal Summon this card without Tributing'));
  // A Trap is activated from the hand only when its text says so; a Quick-Play Spell or Trap Set this turn waits; a
  // Ritual Spell needs its Ritual Monster in the hand.
  const activatable = (card, place) => card.card_type === 'Spell' && card.type === 'Ritual' ? false : card.card_type === 'Trap' ? place === 'hand' && permitted(card, '(?:activate this card from your hand|activated from your hand)')
    : !(card.card_type === 'Spell' && card.type === 'Quick-Play' && place === 'set');
  // How a monster Special Summons itself from the hand or the GY: 'procedure' (a Summoning procedure, not an
  // effect), 'effect', or ''. Its costs and conditions are not checked.
  function selfSummon(card) {
    const entry = indexedText(card);
    if (entry.selfSummon) return entry.selfSummon;
    const self = { hand: '', gy: '' };
    const set = (places, how) => { for (const place of String(places).match(/hand|GY|Graveyard/gi) || []) { const key = /hand/i.test(place) ? 'hand' : 'gy'; if (self[key] !== 'procedure') self[key] = how; } };
    // Only what a one-card line can do: not "send 1 face-up LIGHT Normal Monster you control to the Graveyard; Special
    // Summon this card from your hand or Graveyard" (Ignoble Knight of Black Laundsallyn), nor "by having exactly 5 DARK
    // monsters in your GY" (Umbramirage the Elemental Lord).
    for (const effect of new Set(cardClauses(card).effects)) {
      if (effect.pendulum || !lineAlone(card, effect)) continue;
      const text = effect.text;
      for (const match of text.matchAll(/\bSpecial Summon this card\b[^.;]*?\bfrom your ((?:hand|GY|Graveyard)(?:,? (?:or |and(?:\/or)? )?(?:hand|GY|Graveyard))*)/gi)) set(match[1], 'effect');
      for (const match of text.matchAll(/\bthis card is in your ((?:hand|GY|Graveyard)(?:,? (?:or |and(?:\/or)? )?(?:hand|GY|Graveyard))*)[^.]*?:[^.]*?\bSpecial Summon (?:it|this card)\b/gi)) set(match[1], 'effect');
      for (const match of text.matchAll(/\b(?:Must (?:first )?be Special Summoned|(?:You can )?Special Summon this card) \(from your ((?:hand|GY|Graveyard)(?:,? (?:or |and(?:\/or)? )?(?:hand|GY|Graveyard))*)\)/gi)) set(match[1], 'procedure');
    }
    return entry.selfSummon = self;
  }
  // How a card destroys itself with one of its effects: "destroy this card", or "destroy 1 <cards> you control /
  // on the field / in your hand or face-up field" that it fits itself, not "1 other ...". Each: { effect, where,
  // field, hand: where it can be when destroyed, summonsItself: "Special Summon this card ..., then destroy 1 card you control" }.
  function selfDestroys(card) {
    const entry = indexedText(card);
    if (entry.selfDestroys) return entry.selfDestroys;
    const { names, clauses, effects } = cardClauses(card), ways = [];
    const place = /(?:1|one|up to \d+|\d+) (?!other\b)(.*?)\s*(you control|on the field|in your ((?:hand|Deck|face-up field|field)(?:,? (?:or |and )?(?:hand|Deck|face-up field|field))*))\b/i.source;
    clauses.forEach((clause, i) => {
      // "Target 1 monster you control; destroy it" may target itself (Scrap Raptor).
      const match = clause.match(new RegExp(String.raw`\bdestroy (?:this card|${place})`, 'i')) ||
        /^\s*destroy (?:it|that (?:target|card|monster))\b/i.test(clause) && effects[i - 1] === effects[i] && clauses[i - 1].match(new RegExp(String.raw`\btarget ${place}`, 'i'));
      // "If the equipped monster would be destroyed ..., destroy this card instead" replaces a destruction.
      if (!match || effects[i].pendulum || /\binstead\b|\bwould be destroyed\b/i.test(effects[i].text)) return;
      const kind = String(match[1] || '').trim(), generic = /^(?:face-up )?(cards?|monsters?)$/i.exec(kind), phrase = kind && !generic && fetchPhrase(kind, names);
      if (kind && (generic ? /^monster/i.test(generic[1]) && card.card_type !== 'Monster' : !phrase || fetchRank(card, phrase, true) === Infinity)) return;
      const where = effectNeeds(card, effects[i]), zones = String(match[3] || '');
      if (where.some(need => need === 'never' || need.startsWith('destroyed'))) return;
      ways.push({ effect: effects[i], where, field: !match[3] || /field/i.test(zones), hand: /hand/i.test(zones), summonsItself: /\bSpecial Summon this card\b/i.test(effects[i].text) });
    });
    return entry.selfDestroys = ways;
  }
  // "If this card is destroyed by card effect while it has a "DoomZ" monster ... as material".
  const materialCondition = /\bwhile it has (.+?) as (?:an? )?(?:Xyz )?materials?\b/i;
  // One-card lines (user, 2026-10-30): a Starter reaches the card on its own, from a hand with only that card, the
  // Normal Summon free, an empty field and GY, and an opponent who has done nothing yet. Can this effect be used so?
  // Its condition may only say when (your turn) and where the card is (effectNeeds reads that); a condition this list
  // does not know counts as not met ("While this card is equipped", "If you control a "K9" monster", "if your
  // opponent has activated ..."). Its cost and targets (before the semicolon) may only be the card itself.
  const LINE_CONDITION = new RegExp([
    String.raw`\(Quick Effect\)`, String.raw`\bonce per (?:turn|Chain)\b`, String.raw`\bonce while this card is face-up on the field\b`,
    String.raw`\bduring (?:your|the|each|either player's) (?:Main Phase(?: 1| 2)?|turn|End Phase)\b`, String.raw`\(except during the Damage Step\)`, String.raw`\bthis turn\b`,
    // True for the starter in the hand; for the step, it assumes the starter is not a monster left on the field.
    String.raw`\byou control no (?:face-up )?(?:monsters|cards)\b`,
    String.raw`\b(?:(?:is |was )?(?:sent|discarded) (?:from (?:the |your )?(?:hand|Deck|field)(?: or (?:hand|Deck|field))? )?to (?:the |your )?(?:GY|Graveyard))\b`,
    String.raw`\bthis (?:face-up |Set )?card(?: (?:in|on|from) (?:your |the )?(?:hand|field|GY|Graveyard|Monster Zone|Pendulum Zone|Spell & Trap Zone|Deck))? (?:is |was |has been )?(?:(?:Normal|Special|Tribute|Flip|Ritual|Fusion|Synchro|Xyz|Link|Pendulum)(?:,? (?:or |and(?:\/or)? )?|\/))*(?:Summoned|sent|discarded|banished|destroyed|added|activated|revealed|Set|in your (?:hand|GY|Graveyard|Pendulum Zone)|in (?:the )?(?:GY|Graveyard))\b(?: (?:from|to|by|in|on) (?:your |the |a )?(?:hand|field|GY|Graveyard|Deck|Extra Deck|banishment|Monster Zone|card effects?|battle or card effects?|battle)| face-up)*`,
    // "If this card is Fusion Summoned or flipped face-up" (Master of Ham): where it is, which effectNeeds reads.
    String.raw`\bflipped(?: face-up)?\b`, materialCondition.source,
    // A coin or a die decides it: a line by chance (chanceOf).
    String.raw`\bthe result is (?:Heads|Tails|[^,:]*\d[^,:]*)|\byou call(?:ed)? it right\b`, String.raw`\b(?:if|when|while|you can|you may|and|or|then|also)\b`, String.raw`[,\s]+`
  ].join('|'), 'gi');
  const COST_VERB = String.raw`discard|tribute|send|banish|shuffle|return|reveal|detach|remove|target|select|destroy|excavate|equip|attach`;
  const COST_OBJECT = new RegExp(String.raw`\b(${COST_VERB})\w*\s+(?:up to\s+)?(\d+|a|an|one|two|three|all|any number of|your entire|your whole|both)\b((?:(?!\s+and\s+(?:${COST_VERB})\b)[^;])*?)(?=\s+and\s+(?:${COST_VERB})\b|,(?!\s*except\b)|;|$)`, 'gi');
  // others: the line's other monsters on the field (the Normal Summoned starter), which may pay a cost ("Tribute 1
  // Spellcaster monster": Magician's Rod → Illusion Magic) or meet "If you control a ... monster".
  function lineAlone(card, effect, others = []) {
    const entry = indexedText(card), seen = entry.alone ||= new Map();
    if (!others.length && seen.has(effect)) return seen.get(effect);
    // What works alone works with the starter too; with it, once per effect and starter.
    if (others.length) {
      if (!/\byou control no\b/i.test(effect.condition) && lineAlone(card, effect)) return true;
      const withOthers = entry.aloneWith ||= new Map(), key = others.map(other => other.id).join(','), known = withOthers.get(effect) || withOthers.set(effect, new Map()).get(effect);
      if (!known.has(key)) known.set(key, lineAloneWith(card, effect, others));
      return known.get(key);
    }
    const ok = lineAloneWith(card, effect, []);
    seen.set(effect, ok);
    return ok;
  }
  function lineAloneWith(card, effect, others) { return !aloneReason(card, effect, others); }
  // Why an effect does not work in a one-card line, as printed ('' when it works): its condition, what it counts, its cost.
  function aloneReason(card, effect, others = []) {
    const names = cardClauses(card).names, fitsKind = (other, kind) => { const generic = /^(?:face-up )?(cards?|monsters?)$/i.exec(kind); return generic ? !/^monster/i.test(generic[1]) || other.card_type === 'Monster' : (phrase => !!phrase && fetchRank(other, phrase, true) < Infinity)(fetchPhrase(kind, names)); };
    // "destroyed by the effect of a "Scrap" card" when it is one itself (Scrap Raptor destroys itself).
    const by = effect.condition.match(/\bby the effect of an? "§(\d+)§" (?:card|monster)\b/i), ownKind = by && indexedText(card).name.some(name => namePart(name, normalize(names[by[1]] || '')));
    const condition = (ownKind ? effect.condition.replace(by[0], ' ') : effect.condition).replace(/\byou control (?:a|an|1) ((?:face-up )?[^,:]*?(?:monster|card))\b/gi, (all, kind) => others.some(other => fitsKind(other, kind)) ? ' ' : all);
    // "If you control no monsters" is no longer true once the starter is on the field.
    const residue = (others.length ? condition.replace(/\byou control no (?:face-up )?(?:monsters|cards)\b/gi, ' OTHER ') : condition).replace(LINE_CONDITION, ' ').replace(/[()]/g, ' ').trim(), effects = [...new Set(cardClauses(card).effects)], next = effects[effects.indexOf(effect) + 1];
    // Not with "There must be another face-up "Madolche" monster on the field to activate and to resolve this effect"
    // (the next sentence), nor when the card is activated "only if" or "by targeting" something the line does not have,
    // nor for "up to the number of Spell Cards activated after this card's resolution" (but "the number of Rock monsters
    // you control +5"), "then discard 1 card", or a Ritual Summon (its Tributes).
    const only = card.card_type !== 'Monster' && effects.find(other => /^Activate (?:this card )?(?:only|by)\b/i.test(other.text));
    // A bullet's cost is in its own text, after the header; a bullet that "Effect Monsters you control gain" is another
    // monster's effect.
    const own = effect.own ?? effect.text, ownCondition = effect.own ? own.match(/^([^;]*?):/)?.[1] || '' : effect.condition.trim();
    const granted = effect.own !== undefined && /\bgains? this effect\b/i.test(effect.text.slice(0, effect.text.length - own.length));
    // A condition that is not met is named with what else is missing ("If you control a Dragon monster: Discard 2 cards").
    const reasons = residue ? [effect.condition] : [], also = reason => [...reasons, reason].join('; ');
    if (granted) return also('a monster that grants it this effect');
    if (/^There must be\b/i.test(next?.text || '')) return also(next.text);
    const counts = effect.text.match(/\bnumber of\b[^.;]*\b(?:activated|you control|in your (?:GY|Graveyard|hand)|on the field|your opponent)\b(?!\s*\+\s*\d)|\bnumber of [\w-]+ Counters?\b|\bthen discard (?:1|\d+) cards?\b|\bRitual Summon\b(?! this card\b)|\beffect that Ritual Summons\b/i);
    if (counts) return also(/Ritual Summon/i.test(counts[0]) ? 'monsters to Tribute for a Ritual Summon' : /^number/i.test(counts[0]) ? `the ${counts[0]}` : 'a card to discard');
    if (only && only.text.replace(/^Activate (?:this card )?(?:only|by)\b/i, ' ').replace(LINE_CONDITION, ' ').replace(/\b(?:by|during)\b/gi, ' ').trim()) return also(only.text);
    // The cost and targets: after the condition, before the semicolon; in an older text, before ", then" or "and if you
    // do" ("Shuffle 3 LIGHT monsters from your hand into the Deck, then add ..."), or what comes before the Deck's
    // card ("select 1 face-up "Scrap" monster you control, except this card, destroy it, and send 1 Tuner monster from
    // your Deck": Scrap Hunter); a procedure's whole sentence ("by having exactly 5 DARK monsters in your GY").
    const from = ownCondition ? own.indexOf(ownCondition) + ownCondition.length + 1 : 0, body = own.slice(Math.max(from, 0)), semicolon = body.indexOf(';');
    const then = body.match(/^(.*?),?\s*(?:and if you do|then)\b/i), deck = body.search(/\b(?:from|of) (?:your|the) (?:Main |Extra )?Deck\b/i);
    const before = deck > 0 ? body.slice(0, deck).match(/^(.*)(?:,\s*(?:and\s+)?|\s+and\s+)/i)?.[1] || '' : '';
    const cost = semicolon >= 0 ? body.slice(0, semicolon) : /\bSpecial Summon(?:ed)? (?:this card )?\(from your\b/i.test(body) ? body : then && (deck < 0 || then[1].length < deck) ? then[1] : before;
    // A bullet shares its header's cost ("Pay 1000 LP; activate 1 of these effects").
    const header = effect.own !== undefined ? effect.text.slice(0, effect.text.length - own.length).split(';').slice(0, -1).join(';') : '';
    if (cost || header) {
      const needs = effectNeeds(card, effect), inHand = needs.includes('hand'), onField = needs.some(need => need === 'field' || need.startsWith('summon'));
      // "pay 1000 LP", "detach 1 material from this card", "Tribute this card"; "Tribute 1 "Noble Knight" monster" that it
      // is, from where it is: not "discard 1 DARK monster" for an effect used on the field (Dark Grepher), nor "Tribute 1
      // "Magician Girl" monster, except "Lemon Magician Girl"", nor "except this card".
      let rest = `${header} ${cost}`.replace(/\bthis (?:face-up )?card(?: (?:in|from) your hand)?\b/gi, 'ITSELF').replace(/\bpay (?:\d+|half your) (?:LP|Life Points)\b/gi, ' ').replace(/\b(?:detach|remove) (?:1|\d+) (?:Xyz )?materials? from ITSELF\b/gi, ' ');
      rest = rest.replace(COST_OBJECT, (all, verb, count, object) => {
        // Cards from the Deck are there ("send any number of Equip Spells ... from your Deck to the GY": Isolde), but the
        // face-up Extra Deck is empty ("Banish 5 face-up Pendulum Monsters from your Extra Deck": Pendulum Pendant).
        if (/\b(?:from|in) your (?:Main |Extra )?Deck\b/i.test(object) && !/\bopponent\b/i.test(object)) return /\bface-up\b/i.test(object) && /\bExtra Deck\b/i.test(object) ? ' OTHER ' : ' ';
        // The line's GY and banishment are empty.
        if (/\b(?:in|from) (?:your|either) (?:GY|Graveyard)\b|\bbanish(?:ed|ment)\b/i.test(object)) return ' OTHER ';
        const hand = /^(?:discard|reveal)/i.test(verb) || /\b(?:in|from) your hand\b/i.test(object), field = !hand && (/^(?:tribute|target|select|destroy|detach)/i.test(verb) || /\byou control\b|\b(?:on|from) the field\b/i.test(object));
        const where = hand ? inHand : field ? onField : inHand || onField;
        const kind = object.replace(/,?\s*except\b.*$/i, '').replace(/\b(?:you control|on the field|in your (?:hand|GY|Graveyard)|from your (?:hand|field|GY|Graveyard))\b.*$/i, '').trim();
        const own = /\bexcept ITSELF\b/.test(object) || new RegExp(String.raw`\bexcept "§(?:${names.map((name, i) => normalize(name) === normalize(card.name) ? i : -1).filter(i => i >= 0).join('|') || 'x'})§"`).test(object);
        const single = /^(?:1|a|an|one)$/i.test(count) && !/\bother\b/i.test(object) && kind;
        // "target 1 monster you control" (Scrap Raptor): a bare kind, which the phrase reader leaves out.
        return single && (where && !own && fitsKind(card, kind) || !hand && others.some(other => fitsKind(other, kind))) ? ' ' : ' OTHER ';
      });
      // "discard this card and 1 Spell": another card with the card itself.
      if (/\bCounters?\b/i.test(`${header} ${cost}`) || /\bOTHER\b|\bITSELF and (?:up to )?(?:\d+|a|an|one|two)\b|\byou control\b|\bopponent\b|\bin your (?:hand|GY|Graveyard)\b|(?<!ITSELF )\bfrom your (?:GY|Graveyard)\b/i.test(rest)) return also(`${header} ${cost}`.replace(/\s+/g, ' ').trim());
    }
    return reasons.join('; ');
  }
  // A line that works by chance (user, 2026-10-30: shown, with when it works): '' or what has to go your way.
  function chanceOf(effect) {
    // "If the result is Heads: ..." follows its "Toss a coin." sentence.
    const result = String(effect?.condition || '').match(/\bthe result is (Heads|Tails|[^,:]*\d[^,:]*)|\byou call(?:ed)? it right\b/i);
    if (result) return /^(?:Heads|Tails)$/i.test(result[1] || '') ? `if the coin lands ${result[1]}` : result[1] ? `if the die shows ${result[1].trim()}` : 'if you call the coin toss right';
    const text = effect?.text || '', top = text.match(/\b(?:excavate|look at) the top (\d+) cards?\b/i);
    if (top) return `if it is in the top ${top[1]} card${top[1] === '1' ? '' : 's'}`;
    if (/\bexcavat/i.test(text)) return 'if it is among the excavated cards';
    const coin = text.match(/\b(?:Toss|Flip) a coin\b[^.]*?(?:\.\s*)?(?:If (?:the result is )?(Heads|Tails)|(call it right|call it))/i);
    if (coin) return coin[1] ? `if the coin lands ${coin[1]}` : 'if you call the coin toss right';
    const die = text.match(/\broll a (?:six-sided )?die\b[^.]*?(?:\.\s*)?[^.]*?\bIf (?:the result is|you roll) ([^,:;.]+)/i);
    if (die) return `if the die shows ${die[1].trim()}`;
    if (/\broll a (?:six-sided )?die\b/i.test(text)) return 'on the right die roll';
    if (/\brandom\b/i.test(text)) return 'if the random pick goes your way';
    return '';
  }
  // Can the card use this phrase's effect from that place? summon: the kind of Special Summon that put it there;
  // normal: the turn's Normal Summon is still free; material: the line's monster it has as material. Null, or
  // { normal, destroyed } when the use takes the Normal Summon or needs the card destroyed (by the starter or itself).
  function effectUse(card, phrase, place, summon, normal, material = null, others = []) {
    if (!phrase.effect) return { normal: false };
    if (phrase.dependent && onlyOneEffect(card) || !lineAlone(card, phrase.effect, others) || phrase.when && phrase.when.replace(LINE_CONDITION, ' ').trim()) return null;
    const needs = phrase.where ||= effectNeeds(card, phrase.effect), monster = card.card_type === 'Monster';
    // An Xyz Monster Special Summoned without material cannot detach any.
    if (place === 'summoned' && summon !== 'xyz' && !material && String(card.monster_color).includes('Xyz') && /\bdetach\b/i.test(phrase.effect.text)) return null;
    const has = phrase.effect.condition.match(materialCondition);
    if (has && !(material && fetchRank(material, fetchPhrase(has[1], cardClauses(card).names) || {}, true) < Infinity)) return null;
    // Destroyed in the Deck by the starter, a card is in the GY.
    if (place === 'destroyed') return needs.includes('destroyed') ? { normal: false, destroyed: 'starter' } : needs.includes('gy') ? { normal: false } : null;
    // From the hand or the GY, a monster may Special Summon itself (an effect counts against "1 effect per turn").
    const self = monster && ['hand', 'gy'].includes(place) && selfSummon(card)[place], selfOk = self === 'procedure' || self === 'effect' && !onlyOneEffect(card);
    if (needs.some(need => need === place || need === 'card' && !monster && ['hand', 'set'].includes(place) && activatable(card, place) || need === 'pendulum' && card.pendulum && ['hand', 'set'].includes(place) ||
      place === 'summoned' && ['field', 'summon:special', `summon:${summon}`].includes(need) || selfOk && ['field', 'summon:special', `summon:${place}`].includes(need))) return { normal: false };
    if (normal && place === 'hand' && normalSummonable(card) && needs.some(need => ['field', 'summon:normal'].includes(need))) return { normal: true };
    const destroyed = needs.find(need => need.startsWith('destroyed'));
    return destroyed ? destroysItself(card, phrase, destroyed, place, summon, normal) : null;
  }
  // An effect that needs the card destroyed works when another of its effects destroys it, where the card then is:
  // on the field once Summoned (or Set), else still in the hand. Not for a card that allows 1 effect per turn, nor
  // for "destroyed by card effect, except "<its own name>"".
  function destroysItself(card, phrase, need, place, summon, normal) {
    if (onlyOneEffect(card) || /\bdestroyed\b[^:]*?\bexcept "§\d+§"/i.test(phrase.effect.condition)) return null;
    for (const way of selfDestroys(card)) {
      if (way.effect === phrase.effect) continue;
      const use = effectUse(card, way, place, summon, normal);
      const field = use && (way.summonsItself || !way.where.includes(place));
      if (use && (field ? way.field : need === 'destroyed' && place === 'hand' && way.hand)) return { normal: use.normal, destroyed: 'self', setupEffect: way.effect };
    }
    return null;
  }
  // A dedicated Starters worker loads the same reader up to this point. No UI or timers in that realm.
  if (typeof document === 'undefined') {
    globalThis.starterReader = { setAccessActions, accessActions, accessPhrases, bridgeActions, fetchRank, fetchPhrase,
      cardClauses, effectUse, chanceOf, lineSummons, summonsAlone, allowsSummon, forbidsStep, PLACE, onlyOneEffect,
      resolvesToGY, normalSummonable, selfSummon, extraDeckMonster, materialLine, materialRecipe, materialTotalsFit,
      assignMaterials, listedBy, effectNeeds };
    return;
  }
  // Archetype support: cards outside an archetype, ranked by the share of its monsters they can search or
  // summon (Access). Shown from 2 monsters and a quarter of them.
  function archetypeMembers(name) {
    const key = normalize(name), cards = Array.isArray(window.Cards) ? window.Cards : [], seen = new Set();
    return cards.filter(card => card.card_type === 'Monster' && !card.rush && !card.custom && !seen.has(card.name) && indexedText(card).name.some(n => namePart(n, key)) && seen.add(card.name));
  }
  function supportRank(card, name, members) {
    if (!members.length || indexedText(card).name.some(n => namePart(n, normalize(name)))) return Infinity;
    let reached = 0;
    for (const member of members) if (relatedRank(card, member, 'access') < Infinity) reached++;
    return reached >= 2 && reached / members.length >= 0.25 ? 1 - reached / members.length : Infinity;
  }
  // Card-text links: the phrase around a link, read like the reverse search, becomes the search. The
  // clicked name, card kind, frame, Spell/Trap property, Attributes, Types, Level, ATK/DEF and "non-"
  // exclusions all apply: "Level 5 or higher monster (LIGHT or DARK, Pyro or Aqua)", 'non-Warrior
  // "Vanquish Soul" monster'. offset: where the link starts in the text. Null when nothing is read.
  const actionWord = /\b(?:adds?|(?:special|normal|tribute|ritual|fusion|synchro|xyz|link) summons?|summons?|sets?|places?|sends?|targets?|destroys?|banish(?:es)?|returns?|reveals?|discard(?:s|ing)?|tribut(?:e|es|ing)|shuffles?|equips?|attach(?:es)?|excavates?|controls?|have|has|using|becomes?|declares?|choose|look at|activates?|takes?|treats?|makes?|apply)\b/gi;
  function phraseRequest(raw, offset) {
    const text = String(raw ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'"), names = [];
    let masked = '', at = -1, cursor = 0, clicked = -1;
    for (const match of quoteMatches(text)) {
      if (at < 0 && offset < match.index) at = masked.length + offset - cursor;
      masked += text.slice(cursor, match.index);
      const index = names.push(match[1]) - 1;
      if (at < 0 && offset < match.index + match[0].length) { at = masked.length + 1; clicked = index; }
      masked += `"§${index}§"`; cursor = match.index + match[0].length;
    }
    if (at < 0) at = masked.length + offset - cursor;
    masked += text.slice(cursor);
    // The clause, then the object around the link (as in fetchClauses), read from the last verb before it.
    const around = (start, end, separator) => {
      let from = start;
      for (const match of masked.slice(start, end).matchAll(separator)) { const s0 = start + match.index; if (s0 >= at) return [from, s0]; from = s0 + match[0].length; }
      return [from, end];
    };
    let [start, end] = around(0, masked.length, /\b(?:while|if|unless)\b|[.;:\n●]+|\s+\+\s+|,\s*(?:and\s+)?(?:if you do|then)\b|\bthen\b|,\s*but\b|,\s*also\b|,\s*(?:and\s+)?(?=(?:(?:you|your opponent) can )?(?:add|Special Summon|Set|send|banish)\b)|,\s*(?=(?:you|your opponent|neither player) (?:can only|cannot|can't)\b)|\s+or,\s+(?=if\b)/gi);
    // A link inside a material bracket reads that bracket's objects separately.
    const open = masked.lastIndexOf('(', at), close = masked.indexOf(')', at);
    if (open >= start && close >= at && close < end && !masked.slice(open + 1, at).includes(')') && /\b(?:and|or)\s+\d+\s/i.test(masked.slice(open, close))) { start = open + 1; end = close; }
    // Objects also appear without counts: "a Synchro Monster and a non-Synchro monster".
    const groupStart = start;
    for (const match of masked.slice(groupStart, end).matchAll(/(?:\s+(?:and\/or|and)\s+|,\s*(?:and\/or\s+)?)(?=(?:(?:an?|no)\s+)?(?:"§\d+§"\s+)?(?:Level \d+(?: or (?:lower|higher|less|more))?\s+)?(?:non-)?(?:[A-Z][\w-]*(?:\s+[A-Z][\w-]*)?\s+)*(?:monsters?|Monsters?|Tuners?|Spells?|Traps?)\b)/g)) {
      const boundary = groupStart + match.index;
      if (/"§\d+§"[,]?\s*$/.test(masked.slice(start, boundary)) && /^\s*"§\d+§"/.test(masked.slice(boundary + match[0].length))) continue;
      if (!objectNoun.test(masked.slice(start, boundary))) continue;
      if (boundary < at) start = boundary + match[0].length; else { end = boundary; break; }
    }
    const clauseStart = start, parts = splitObjects(masked.slice(start, end));
    const part = parts.find(item => at - clauseStart >= item.start && at - clauseStart <= item.end) || parts[0];
    start = clauseStart + part.start; end = clauseStart + part.end;
    let head = start;
    for (const match of masked.slice(start, Math.max(start, at)).matchAll(actionWord)) {
      if (/^Set$/i.test(match[0]) && masked[start + match.index - 1] === '/') continue;
      // "monsters you control with 1200 ATK": control is a qualifier, not a new object.
      if (/^(?:controls?|have|has)$/i.test(match[0]) && objectNoun.test(masked.slice(start, start + match.index))) continue;
      head = start + match.index;
    }
    for (const match of masked.slice(at, end).matchAll(actionWord)) {
      if (/^Set$/i.test(match[0]) && masked[at + match.index - 1] === '/') continue;
      const before = masked.slice(at, at + match.index);
      if (/(?:[,;]\s*(?:(?:and|or)\s+)?(?:you can\s+)?|\b(?:to|and)\s+)$/i.test(before)) { end = at + match.index; break; }
    }
    const relationStart = head;
    for (const match of masked.slice(relationStart, end).matchAll(/\b(?:with|by)\s+(?=(?:non-)?(?:[A-Z][\w-]*\s+)*(?:[Mm]onster|Spell|Trap) effects\b)|\b(?:by battle with|with)\s+(?=(?:an?|all|1)\s+"§\d+§"\s+(?:Equip )?Spell)|\bby battle with\s+(?:an?\s+)?|\bto\s+(?=\d+\s+(?:(?:Rank|Level|Link)[- ]\d+ |"§\d+§"))|\bto (?:that|a|an|1)\s+(?:(?:face-up|appropriate) )?(?=(?:[A-Z][\w-]*\s+)*(?:monsters?|Monsters?))|,?\s+(?:by (?:banishing|sending|tributing|shuffling|returning|using|revealing|placing)|using)\s+|\bto (?:your |a )?zones?(?:\(s\))? (?:that )?(?:a |an )?|\b(?:number of|for each)\s+|\bwith (?:effects of|(?:non-)?[A-Z][\w-]* monster effects)\b|\bas (?=(?:Level|Rank|Link)[- ])|\b(?:listed|mentioned) on (?:that|the)\s+|\bfor the Tribute Summon of (?:an?|1)\s+|\bas well as\s+|\bup to (?:its|their)\s+|\bthe total (?:Levels?|Link Ratings?) of (?:the|your)\s+|\b(?:as|than|equals?(?: to)?) (?:1 of )?(?:the Level of )?(?:those|that|the) (?:destroyed |returned )?|,\s+(?=(?:monsters?|cards?) (?:your|you|cannot))|,\s+(?=(?:Level|Rank|Link)[ -]\d+|"§\d+§"\s+(?:monsters?|Monsters?))/g)) {
      const boundary = relationStart + match.index;
      if (boundary < at) head = boundary + match[0].length; else { end = boundary; break; }
    }
    const noun = masked.slice(at, end).match(/\b(?:monsters?|Monsters?|Tuners?|Spells?|Traps?|cards?)\b/);
    if (noun) {
      const after = at + noun.index + noun[0].length;
      const predicate = masked.slice(after, end).match(/^(?:\s+(?:you control|on the field|in (?:the |your )?(?:GY|Graveyard)|and|or))*\s+(?:is|are|becomes?|gains?|loses?|cannot(?! be Normal Summoned))\b|,\s*(?=(?:this card|it|they|that monster)\b)/i);
      if (predicate) end = after + predicate.index;
    }
    const shared = part.text.slice(part.end - part.start); // the noun borrowed from the next object, if any
    const leading = masked.slice(head).match(/^\s*(\w+) summons?\b/i);
    const direct = !/\b(?:this card|except|using|substitute|that uses)\b|,/.test(masked.slice(head, at)) && !(clicked >= 0 && /\bwith\b/.test(masked.slice(head, at)));
    const descriptions = splitDescriptions(masked.slice(head, end));
    const description = descriptions.find(part => at - head >= part.start && at - head <= part.end) || descriptions[0];
    const phrase = fetchPhrase(resolveMentions(description.text + shared, masked.slice(clauseStart, head)), names, leading && direct ? summonFrame(leading[1]) : '', false, false);
    if (!phrase) return null;
    if (leading && direct && !phrase.kinds && !phrase.refs.some(ref => ref.kinds?.some(kind => kind !== 'Monster')) && !/\bas (?:an? )?(?:Normal|Effect) Monsters?\b/i.test(description.text)) phrase.kinds = ['Monster'];
    if (leading && direct && /^(?:normal|tribute)$/i.test(leading[1])) phrase.normal = 'yes';
    // A Deck / hand description cannot include a card confined to the Extra Deck.
    const source = (description.text + shared).replace(/\bthat (?:was|were) Special Summoned[^]*/i, ''), main = mainDeckSource.test(source), extra = extraDeckSource.test(source);
    if (!/\b(?:GY|Graveyard|banished|banishment|field)\b/i.test(source)) {
      if (!extra && (main || /\bfrom (?:your|the) hand\b/i.test(source))) phrase.deck = 'main';
      else if (extra && !main) phrase.deck = /\bface-up Extra Deck\b/i.test(source) ? 'face-up extra' : 'extra';
    }
    const location = source.match(/\b(?:from|in)\s+([^.;]*?)(?=\b(?:to|with|that|whose|except|using|by)\b|$)/i)?.[1];
    if (location) {
      phrase.places = [];
      if (/\b(?<!Extra )Deck\b/i.test(location)) phrase.places.push('deck');
      if (/\bExtra Deck\b/i.test(location)) phrase.places.push('extra');
      if (/\bhand\b/i.test(location)) phrase.places.push('hand');
      if (/\b(?:GY|Graveyard)\b/i.test(location)) phrase.places.push('gy');
      if (/\bfield\b/i.test(location)) phrase.places.push('field');
      if (/\bbanish(?:ed|ment)\b/i.test(location)) phrase.places.push('banished');
    } else if (/\byou control\b|\bon the field\b/i.test(source)) phrase.places = ['field'];
    const ref = phrase.refs.find(r => r.index === clicked) || (clicked < 0 && phrase.refs.length === 1 && phrase.refs[0].mode !== 'exact' ? phrase.refs[0] : null);
    return requestFromPhrase(phrase, ref, masked.slice(head, end).replace(/"§(\d+)§"/g, (m, n) => `"${names[n]}"`).replace(/\s+/g, ' ').trim());
  }
  // A read phrase as constructor filters (and, for duels, the phrase itself): ref is the name searched.
  function requestFromPhrase(phrase, ref, label = '') {
    if (phrase.alternatives) return { text: '', field: 'name', cardTypes: [], frames: [], stProperties: [], attributes: [], types: [], abilities: [], stats: null, not: {}, phrase, label };
    const own = ref?.mode === 'member' ? null : ref, kinds = own?.kinds || phrase.kinds, frames = [...new Set([...(own?.frames || []), ...phrase.frames])];
    const properties = [...(own?.properties || []), ...phrase.properties], typeNames = monsterTypes().names;
    const not = { attribute: [], type: [], monster_color: [], ability: [], spell_trap: [] };
    for (const word of phrase.not) {
      const type = typeNames.find(name => name.toLowerCase() === word), frame = FRAMES.find(name => name.toLowerCase() === word);
      if (ATTRIBUTES.includes(word.toUpperCase())) not.attribute.push(word.toUpperCase()); else if (type) not.type.push(type);
      else {
        if (frame || word === 'token') not.monster_color.push(frame || 'Token');
        const ability = ['Tuner', ...ABILITIES].find(name => name.toLowerCase() === word);
        if (ability) not.ability.push(ability);
        for (const kind of kinds || []) for (const property of PROPERTIES[kind] || []) if (property.toLowerCase() === word) not.spell_trap.push(`${kind}:${property}`);
      }
    }
    const tuner = phrase.tuner || !!own?.tuner;
    if (phrase.needs === 'level' || phrase.stats.level) not.monster_color.push(...['Xyz', 'Link'].filter(frame => !frames.includes(frame)));
    if (phrase.stats.rank || phrase.needs === 'rank') frames.push(...(frames.includes('Xyz') ? [] : ['Xyz']));
    if (phrase.stats.link || phrase.needs === 'link') frames.push(...(frames.includes('Link') ? [] : ['Link']));
    const alternatives = Object.values(phrase.scaleAlternatives || {});
    const scale = phrase.stats.level || phrase.stats.rank || phrase.stats.link || (alternatives.length ? [
      alternatives.some(([low]) => low === '') ? '' : String(Math.min(...alternatives.map(([low]) => Number(low)))),
      alternatives.some(([, high]) => high === '') ? '' : String(Math.max(...alternatives.map(([, high]) => Number(high))))] : null), stats = { ...phrase.stats };
    delete stats.rank; delete stats.link; if (scale) stats.level = scale;
    if (phrase.statAlternatives) for (const key of ['atk', 'def']) { const values = phrase.statAlternatives.map(part => part[key][0]); if (!values.includes('?')) stats[key] = [String(Math.min(...values)), String(Math.max(...values))]; }
    const abilities = [...new Set([...(tuner ? ['Tuner'] : []), ...phrase.abilities, ...(own?.abilities || [])])];
    const monsterOnly = frames.length || abilities.length || phrase.relation || phrase.attributes.length || phrase.types.length || Object.keys(phrase.stats).length || tuner || Object.values(not).some(list => list.length);
    const cardTypes = kinds || (monsterOnly ? ['Monster'] : []);
    // A property limits only its own card type: "Quick-Play Spell or Trap" keeps every Trap.
    const stProperties = properties.length ? cardTypes.filter(type => PROPERTIES[type]).flatMap(type => {
      const own = properties.filter(property => property.startsWith(type + ':'));
      return own.length ? own : PROPERTIES[type].map(property => `${type}:${property}`);
    }) : [];
    return { text: ref?.label || '', field: ['mention', 'member'].includes(ref?.mode) ? 'effect' : 'name', cardTypes, frames, stProperties,
      attributes: phrase.attributes, types: [...new Set([...phrase.types, ...(own?.types || [])])], abilities, statRelation: phrase.relation === 'eq' ? 'eq' : '', stats: Object.keys(stats).length ? stats : null,
      not, phrase: { ...phrase, refs: ref ? [ref] : phrase.refs.filter(ref => ref.mode !== 'exact') }, label: label.length > 70 ? label.slice(0, 69) + '…' : label };
  }
  function inRange(value, low, high) {
    if (low === '' && high === '') return true;
    if (low === '?' || high === '?') return value === '?' && [low, high].every(v => v === '' || v === '?');
    if (value == null || value === '?' || !Number.isFinite(Number(value))) return false;
    return (low === '' || Number(value) >= Number(low)) && (high === '' || Number(value) <= Number(high));
  }
  const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  // The catalog in name order, ranked once per catalog (comparing names with the collator in every sort of a whole search was
  // 21 ms of a 143 ms task on entering the Deck Constructor); made in idle time once the catalog is there.
  let nameRank = null, nameRankFor = null, nameRankAsked = false;
  function nameRanks() {
    const cards = window.Cards;
    if (!Array.isArray(cards)) return null;
    if (nameRankFor !== cards || nameRank?.size !== cards.length) { nameRank = new Map([...cards].sort((a, b) => names.compare(a.name, b.name) || Number(a.id) - Number(b.id)).map((card, i) => [card, i])); nameRankFor = cards; }
    return nameRank;
  }
  function compareCards(a, b, order, descending) {
    const ranks = nameRankFor === window.Cards ? nameRank : null, ra = ranks?.get(a), rb = ranks?.get(b);
    const byName = ra != null && rb != null ? ra - rb : names.compare(a.name, b.name) || Number(a.id) - Number(b.id);
    if (order === 'Alpha') return descending ? -byName : byName;
    function value(card) {
      if (order === 'Date') return card.tcg_date || null;
      const key = { ATK: 'atk', DEF: 'def', LVL: 'level' }[order], raw = card[key];
      if (card.card_type !== 'Monster' || (order === 'DEF' || order === 'LVL') && card.monster_color === 'Link' ||
          raw == null || String(raw).trim() === '' || !Number.isFinite(Number(raw))) return null;
      return Number(raw);
    }
    const av = value(a), bv = value(b);
    // Unknown stats and unreleased dates stay last in either direction; zero is a real value.
    if (av === null || bv === null) return av === bv ? byName : av === null ? 1 : -1;
    return (av < bv ? -1 : av > bv ? 1 : 0) * (descending ? -1 : 1) || byName;
  }
  function matches(card, q, env) {
    const describeHit = q.described?.active && env.describeFound?.get(card);
    if (describeHit?.rank === Infinity) return false;
    const pool = Number(q.pool || 0), selected = (key, predicate) => (!q[key]?.length || q[key].some(predicate)) && !q[key + 'Not']?.some(predicate);
    if (!card.name || card.hidden == 1 && (pool !== 9 || !env.favorites.includes(card.id))) return false;
    if (pool === 0 && (card.rush || card.card_type === 'Skill' || !env.legal(card))) return false;
    if ([4, 5, 6, 9].includes(pool) && !env.pools[pool]?.includes(card.id)) return false;
    if (pool === 7 && !card.rush || pool === 8 && card.card_type !== 'Skill') return false;
    const text = indexedText(card);
    if (!indexedMatch(text.name, q.nameTerms || terms(q.name, q.nameMode), q.nameMode) ||
        !indexedMatch(text.effect, q.effectTerms || terms(q.effect, q.effectMode), q.effectMode)) return false;
    if (!selected('card_type', v => card.card_type === v) ||
        !selected('monster_color', v => v === 'Pendulum' ? card.pendulum : v === 'Effect' ? effectMonster(card) : String(card.monster_color).includes(v)) ||
        !selected('type', v => card.type === v) ||
        !selected('spell_trap', v => v === `${card.card_type}:${card.type}`) ||
        !selected('ability', v => v === 'Flip' ? !!Number(card.flip) || String(card.ability).includes('Flip') : String(card.ability).includes(v)) ||
        !selected('attribute', v => card.attribute === v)) return false;
    for (const key of ['level', 'atk', 'def', 'scale']) {
      const [low, high] = q[key] || ['', ''];
      if (low === '' && high === '') continue;
      if (card.card_type !== 'Monster' || key === 'scale' && !card.pendulum || !inRange(card[key], low, high)) return false;
    }
    if (q.pendulum && !card.pendulum || q.tcg && !card.tcg || q.ocg && !card.ocg) return false;
    if (!selected('limit', v => env.limit(card, pool, Number(v)))) return false;
    if (q.category?.length && !q.category.some(v => categoriesOf(card).has(v))) return false;
    if (!statMatch(card, q)) return false;
    if (q.phrase && !fitsPhrase(card, q.phrase)) return false;
    if (q.arrows?.some((on, i) => on && card.arrows?.[i] !== '1')) return false;
    if (q.described?.active) {
      const hit = describeHit || describeRank(card, q.described);
      if (hit.rank === Infinity) return false;
      env.describeHits?.set(card, hit);
    }
    if (q.fetches) {
      let rank;
      // env.fetchFound: the ranks a search's slices worked out (fetchRanksTask).
      if (env.fetchMode === 'starters' || env.fetchMode === 'ideas') { const found = env.deckFound?.get(card.name) || env.fetchFound?.get(card) || (env.fetchMode === 'ideas' ? ideaRank(card, env.fetchTarget, env.starterVia || [], env.ideaVia || []) : starterRank(card, env.fetchTarget, env.starterVia || [])); rank = found.rank; if (found.how) { env.starterSteps?.set(card, found.via || null); env.starterHow?.set(card, found.how); } }
      else if (env.fetchMode === 'support') rank = supportRank(card, env.supportName, env.supportMembers || []);
      else rank = env.fetchFound?.has(card) ? env.fetchFound.get(card) : relatedRank(card, env.fetchTarget, env.fetchMode);
      env.fetchRanks?.set(card, rank); if (rank === Infinity) return false;
    }
    if (q.lab) { const rank = labRank(card, env.lab); env.labRanks?.set(card, rank); if (rank === Infinity) return false; }
    if (!q.pointsEnabled) return true;
    // Genesys format: Link and Pendulum Monsters are not legal, so the points filter leaves them out (user, 2026-11-09).
    if (card.card_type === 'Monster' && (String(card.monster_color).includes('Link') || !!card.pendulum)) return false;
    return inRange(env.points(card), ...q.points);
  }
  const element = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  let clearSearch = () => {}, syncFetch = () => {}, syncLab = () => {};
  // Search history: the last 10 distinct queries. A card-text link records the query it replaces,
  // so Back returns to it; typed searches are recorded once they settle.
  const HISTORY_SIZE = 10;
  let history = [], historyTimer, historyUI = null, restoringHistory = false;
  // The search's own fields; the Access choices (⚙) are a preference, not part of a search.
  const FIELD_NODES = 'input:not(.dblite-access-options input,.dblite-genesys-announced input),select';
  function queryState() {
    const fieldsRoot = ui?.querySelector('.dblite-builder-fields');
    if (!fieldsRoot) return null;
    return [...fieldsRoot.querySelectorAll(FIELD_NODES)].map(node => node.type === 'checkbox' ? (node.dataset.exclude ? 'exclude' : node.checked) : node.value);
  }
  const blankState = state => !state || state.every((value, i) => {
    const node = [...ui.querySelector('.dblite-builder-fields').querySelectorAll(FIELD_NODES)][i];
    return value === false || value === '' || node?.tagName === 'SELECT' && value === node.options[0]?.value;
  });
  // History label: every condition of the current search, e.g. 'Name “Artmage” · Monster · Level ≥7',
  // and the card whose overview link started it ('· from Artmage Diactorus').
  function describeState(origin = '') {
    const q = read(), parts = [], label = node => node.parentElement?.textContent.trim();
    const reverse = reverseOf(q.fetches), target = reverse && reverse.mode !== 'support' && catalogCard(reverse.id);
    if (reverse?.mode === 'support') parts.push(`Support for “${reverse.id}”`);
    else if (target) parts.push(reverse.mode === 'synergy' ? `Synergy with “${target.name}”` : reverse.mode === 'starters' ? `Starters for “${target.name}”` : reverse.mode === 'ideas' ? `Ideas for “${target.name}”` : `Access to “${target.name}”`);
    const lab = labOf(q.lab);
    if (lab) parts.push(lab.mode === 'deck' ? `Made from your Main Deck (${lab.materials.length} monsters)` : `${lab.mode === 'includes' ? 'With' : 'Made from'} ${lab.materials.map(m => `“${m.name}”`).join(' + ')}`);
    if (q.describe.trim()) parts.push(`“${q.describe.trim()}”`);
    if (q.name) parts.push(`Name “${q.name}”`);
    if (q.effect) parts.push(`Text “${q.effect}”`);
    if (q.phrase?.normal) parts.push(q.phrase.normal === 'no' ? 'Cannot be Normal Summoned/Set' : 'Can be Normal Summoned/Set');
    if (q.phrase?.textHas?.length) parts.push(...q.phrase.textHas.map(word => word.startsWith('counter:') ? word.slice(8) + ' Counter' : word === 'coin' ? 'Coin toss' : 'Die roll'));
    if (q.phrase?.relation === 'ne') parts.push('ATK ≠ DEF');
    if (q.phrase?.deck) parts.push(q.phrase.deck === 'main' ? 'Main Deck' : q.phrase.deck === 'extra' ? 'Extra Deck' : 'Face-up Extra Deck');
    if (q.phrase?.numberRange) parts.push(`${q.phrase.numberRange.prefix || 'Number'} ${q.phrase.numberRange.low}–${q.phrase.numberRange.high}`);
    for (const inputs of Object.values(multis)) {
      const on = inputs.filter(n => n.checked && !n.dataset.exclude).map(label);
      if (on.length) parts.push(on.join(' or '));
      parts.push(...inputs.filter(n => n.dataset.exclude).map(n => 'not ' + label(n)));
    }
    const rangeNames = { level: 'Level', atk: 'ATK', def: 'DEF', scale: 'Scale', points: 'Points' };
    for (const [key, inputs] of Object.entries(ranges)) {
      const [low, high] = inputs.map(n => n.value.trim());
      if (low === '' && high === '' || key === 'points' && !q.pointsEnabled) continue;
      parts.push(`${rangeNames[key] || key} ${low === high ? low : low === '' ? '≤' + high : high === '' ? '≥' + low : low + '–' + high}`);
    }
    for (const key of ['pendulum', 'tcg', 'ocg']) if (q[key]) parts.push(label(controls[key]));
    const arrows = controls.arrows.filter(n => n.checked).map(label).join('');
    if (arrows) parts.push(`Arrows ${arrows}`);
    const optionText = node => node.selectedOptions?.[0]?.textContent || node.value;
    if (q.statRelation) parts.push(optionText(controls.statRelation));
    if (q.statExpr && q.statValue) parts.push(`${optionText(controls.statExpr)} ${optionText(controls.statCompare)} ${q.statValue}`);
    if (controls.pool.selectedIndex > 0) parts.push(optionText(controls.pool));
    const words = parts.join(' · ') || 'All cards';
    return origin ? `${words} · from ${origin}` : words;
  }
  function recordQuery(now = false, origin = '') {
    clearTimeout(historyTimer);
    if (restoringHistory || !ui) return;
    const save = () => {
      const state = queryState();
      if (blankState(state) || history.some(entry => JSON.stringify(entry.state) === JSON.stringify(state))) return;
      history.push({ state, label: describeState(origin), page });
      if (history.length > HISTORY_SIZE) history.shift();
      renderHistory();
    };
    if (now) save(); else historyTimer = setTimeout(save, 1200);
  }
  function restoreQuery(entry) {
    const nodes = [...ui.querySelector('.dblite-builder-fields').querySelectorAll(FIELD_NODES)];
    restoringHistory = true;
    try {
      entry.state.forEach((value, i) => {
        const node = nodes[i]; if (!node) return;
        if (node.type === 'checkbox') { if (filterState(node) !== filterState(value)) setFilter(node, filterState(value)); }
        else node.value = value;
      });
      // A search in slices keeps the page for when it ends (fetchReady).
      run(); if (fetchJob) fetchJob.page = entry.page || 1; else { page = entry.page || 1; render(); }
    } finally { restoringHistory = false; }
    renderHistory();
  }
  // Back steps to the query recorded before the current one (history stays in time order).
  function goBack() {
    const current = JSON.stringify(queryState()), index = history.findIndex(entry => JSON.stringify(entry.state) === current);
    const entry = history[(index < 0 ? history.length : index) - 1];
    if (entry) restoreQuery(entry);
  }
  function renderHistory() {
    if (!historyUI) return;
    const { back, recent } = historyUI, current = JSON.stringify(queryState());
    back.disabled = history.findIndex(entry => JSON.stringify(entry.state) === current) === 0 || !history.some(entry => JSON.stringify(entry.state) !== current);
    recent.replaceChildren(Object.assign(element('option', `Recent (${history.length})`), { value: '' }));
    [...history].reverse().forEach((entry, i) => {
      const option = element('option', entry.label.length > 90 ? entry.label.slice(0, 89) + '…' : entry.label); option.title = entry.label;
      option.value = String(history.length - 1 - i); recent.append(option);
    });
    recent.disabled = !history.length; recent.value = '';
  }
  const filterState = node => typeof node === 'string' ? node : node === true ? 'include' : !node ? '' : node.dataset?.exclude ? 'exclude' : node.checked ? 'include' : '';
  function setFilter(input, state) {
    input.checked = !!state;
    if (state === 'exclude') input.dataset.exclude = '1'; else delete input.dataset.exclude;
    input.dispatchEvent(new Event('change'));
  }
  // Card preview links: search a name (or a description for "mentions") with every condition read from
  // the phrase around it (phraseRequest): card types, frames, Spell/Trap properties, Attributes, Types,
  // abilities, Level / ATK / DEF ranges, and exclusions (not: { type, attribute, monster_color, ability }).
  // Conditions without a matching search control travel with the query and its history.
  function linkConditions(phrase) {
    if (!phrase) return null;
    if (phrase.alternatives) return phrase;
    const stats = Object.fromEntries(Object.entries(phrase.stats || {}).filter(([, bounds]) => bounds.includes('?')));
    if (!phrase.normal && !phrase.deck && !phrase.mentionedOn?.refs && !phrase.places?.length && !phrase.scaleParity && !phrase.numberRange && !phrase.statAlternatives && !phrase.refs?.length && !phrase.excluded?.length && !phrase.textHas?.length && !phrase.values && !phrase.scaleAlternatives && phrase.relation !== 'ne' && !Object.keys(stats).length) return null;
    const refs = phrase.refs.map(ref => ref.mode === 'member' ? ref : ({ ...ref, kinds: null, frames: [], properties: [], tuner: false, abilities: [] }));
    return { refs, kinds: null, frames: [], properties: [], tuner: false, abilities: [], attributes: [], types: [], not: [], excluded: phrase.excluded,
      normal: phrase.normal, deck: phrase.deck, mentionedOn: phrase.mentionedOn?.refs ? phrase.mentionedOn : undefined, places: phrase.places, scaleParity: phrase.scaleParity, numberRange: phrase.numberRange, statAlternatives: phrase.statAlternatives, textHas: phrase.textHas || [], relation: phrase.relation === 'ne' ? 'ne' : '', stats, values: phrase.values, scaleAlternatives: phrase.scaleAlternatives };
  }
  function searchFor({ text = '', field = 'name', cardTypes = [], stats = null, frames = [], stProperties = [], attributes = [], types = [], abilities = [], not = {}, statRelation = '', phrase = null, origin = '' } = {}) {
    const conditions = !!statRelation || [cardTypes, frames, stProperties, attributes, types, abilities, ...Object.values(not || {})].some(list => list?.length);
    if (!ui || !active || window.currentLabel !== 'deck_constructor' || !text && !stats && !conditions) return false;
    recordQuery(true);
    clearSearch();
    controls.phrase.value = JSON.stringify(linkConditions(phrase));
    if (text) controls[field === 'effect' ? 'effect' : 'name'].value = text;
    // '?' stats cannot be typed into the numeric bounds; those searches only set the card type.
    for (const [key, bounds] of Object.entries(stats || {})) if (ranges[key] && Array.isArray(bounds) && !bounds.includes('?')) ranges[key].forEach((input, i) => { input.value = bounds[i] ?? ''; });
    // Older requests name one Type / Attribute next to the stats ("Cyberse monster with 2300 ATK").
    const pick = (key, include, exclude = []) => { for (const input of multis[key] || []) setFilter(input, include.includes(input.value) ? 'include' : exclude.includes(input.value) ? 'exclude' : ''); };
    pick('card_type', cardTypes); pick('monster_color', frames, not?.monster_color); pick('spell_trap', stProperties, not?.spell_trap); pick('ability', abilities, not?.ability);
    pick('attribute', [...attributes, ...(stats?.attribute ? [stats.attribute] : [])], not?.attribute);
    pick('type', [...types, ...(stats?.type ? [stats.type] : [])], not?.type);
    if (statRelation) controls.statRelation.value = statRelation;
    run(); recordQuery(true, origin); return true;
  }
  // Card overview links: Access (the cards that add or summon this card from its Deck) and Synergy (see relatedRank).
  // The search before a list opened from the card overview (Access, Starters, Ideas, Support): × on the list brings it back,
  // its fields, results and page (playtest F5, user's pick for 0.9.3, 2026-11-12: closing Starters after a Name search showed
  // every card). opened: the list's own state, so a search changed while the list is open is kept and only the list goes.
  let fetchReturn = null;
  function openReverse(value) {
    const before = queryState(), opened = fetchReturn && JSON.stringify(before) === fetchReturn.opened;
    // From one list to another, × still goes back to the search before the first.
    if (!opened) fetchReturn = { state: before, page };
    recordQuery(true);
    clearSearch();
    controls.fetches.value = value;
    run(); recordQuery(true);
    fetchReturn.opened = JSON.stringify(queryState());
    return true;
  }
  // × on the list: the search from before it, if nothing else changed meanwhile; else only the list goes.
  function closeReverse() {
    const back = fetchReturn && JSON.stringify(queryState()) === fetchReturn.opened && fetchReturn;
    fetchReturn = null;
    if (back && !blankState(back.state)) { restoreQuery(back); return; }
    controls.fetches.value = ''; run();
  }
  function searchFetchers(id, name, mode = 'access') {
    if (!SYNERGY_ENABLED && mode === 'synergy') return false;
    const target = catalogCard(id, name);
    if (!ui || !active || window.currentLabel !== 'deck_constructor' || !target) return false;
    return openReverse(`${['synergy', 'starters', 'ideas'].includes(mode) ? mode : 'access'}:${target.id}`);
  }
  // Card overview link: generic and other support for an archetype.
  function searchSupport(name) {
    if (!ui || !active || window.currentLabel !== 'deck_constructor' || !name) return false;
    return openReverse(`support:${encodeURIComponent(name)}`);
  }
  // Card overview link: cards that fill what a Summon Lab result still needs.
  function searchNeed(id) {
    if (!SUMMON_LAB_ENABLED) return false;
    const card = catalogCard(id), needs = card && labNeeds(card, labOf(controls.lab?.value));
    if (!needs?.request) return false;
    return searchFor({ ...needs.request, origin: card.name });
  }
  // Card overview links of a Lab result's breakdown: the cards one way of filling an Any slot takes ('fit'),
  // or the cards that fill what that way still needs ('need').
  function searchLabWay(id, slot, way, part = 'fit') {
    if (!SUMMON_LAB_ENABLED) return false;
    const card = catalogCard(id), found = card && labDetail(card, labOf(controls.lab?.value))?.slots[slot]?.ways[way];
    const request = part === 'need' ? found?.needs?.request : found?.request;
    return request ? searchFor({ ...request, origin: card.name }) : false;
  }
  let ui, query, results = [], page = 1, gridSize = 'm', layout = 'tall', descending = false, lastGenesys, active = false, wasConstructor = false, debounce;
  const controls = {}, multis = {}, ranges = {};
  let practicePlan = null, soloButton, soloGear, soloSettingsPanel;
  let soloSettings = { handCount: 5, stackCount: 0, ordered: false };
  try {
    const saved = JSON.parse(localStorage.getItem('dbetter-solo-settings'));
    for (const key of ['handCount', 'stackCount']) if (Number.isInteger(saved?.[key]) && saved[key] >= 0 && saved[key] <= 60) soloSettings[key] = saved[key];
    soloSettings.ordered = saved?.ordered === true;
  } catch {}
  // aria-expanded is written only when it changes: the constructor tick closes these menus every time outside the constructor.
  const collapsed = button => { if (button && button.getAttribute('aria-expanded') !== 'false') button.setAttribute('aria-expanded', 'false'); };
  function closeSoloSettings() { soloSettingsPanel?.remove(); soloSettingsPanel = null; collapsed(soloGear); }
  function showSoloSettings() {
    if (soloSettingsPanel) { closeSoloSettings(); return; }
    const panel = soloSettingsPanel = element('section', '', 'dblite-solo-settings');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Solo settings'); soloGear.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close Solo settings'); close.onclick = () => { closeSoloSettings(); soloGear.focus(); };
    header.append(element('strong', 'Solo settings'), close); panel.append(header);
    const hint = element('p');
    const save = () => {
      try { localStorage.setItem('dbetter-solo-settings', JSON.stringify(soloSettings)); } catch {}
      hint.textContent = soloSettings.ordered ? 'Hand: the first cards in constructor order. Stack: the next cards, kept in that order on top.' : 'Hand: random cards. Stack: the first cards in constructor order, reserved before drawing your hand.';
      soloGear.title = `${soloSettings.handCount} in hand · ${soloSettings.ordered ? 'constructor order' : 'random'} · ${soloSettings.stackCount} on top`;
    };
    for (const [key, text] of [['handCount', 'Cards in hand'], ['stackCount', 'Cards stacked on top']]) {
      const label = element('label', text), input = element('input'); input.type = 'number'; input.min = '0'; input.max = '60'; input.step = '1'; input.value = soloSettings[key]; input.setAttribute('aria-label', text);
      input.onchange = () => { if (input.validity.valid && Number.isInteger(input.valueAsNumber)) soloSettings[key] = input.valueAsNumber; else input.value = soloSettings[key]; save(); };
      label.append(input); panel.append(label);
    }
    const label = element('label', '', 'dblite-solo-order'), ordered = element('input'); ordered.type = 'checkbox'; ordered.checked = soloSettings.ordered;
    ordered.onchange = () => { soloSettings.ordered = ordered.checked; save(); };
    label.append(ordered, document.createTextNode('Use constructor order')); panel.append(label, hint); save();
    for (const type of ['keydown','keyup','mousedown','click']) panel.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeSoloSettings(); soloGear.focus(); } });
    document.body.append(panel);
    const r = soloGear.getBoundingClientRect(); panel.style.left = Math.max(8, Math.min(r.right, innerWidth - 288)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - panel.offsetHeight - 8)) + 'px';
    panel.querySelector('input').focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (soloSettingsPanel && !soloSettingsPanel.contains(e.target) && e.target !== soloGear) closeSoloSettings(); });
  // ⤢ under the overview: the sizes of the overview, its picture and text, and of the search; the deck takes the rest.
  let overviewButton, overviewPanel;
  function closeOverviewSettings() { overviewPanel?.remove(); overviewPanel = null; collapsed(overviewButton); }
  function showOverviewSettings() {
    if (overviewPanel) { closeOverviewSettings(); return; }
    const panel = overviewPanel = element('section', '', 'dblite-solo-settings dblite-overview-settings');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Overview, search and deck sizes'); overviewButton.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close sizes'); close.onclick = () => { closeOverviewSettings(); overviewButton.focus(); };
    header.append(element('strong', 'Sizes'), close); panel.append(header);
    const rows = [], deck = element('p'), sync = () => { for (const row of rows) row(); deck.textContent = `Deck: ${Math.round(deckScale(currentWidth()) * 100)}% of its size. It shrinks to make room for the overview and the search. Saved on this device.`; };
    const add = (label, min, max, get, set) => {
      const row = element('label', '', 'dblite-size-row'), caption = element('span', label), output = element('output'), input = element('input');
      input.type = 'range'; input.step = '5'; input.setAttribute('aria-label', label);
      rows.push(() => { input.min = String(min()); input.max = String(Math.max(min(), max())); input.value = String(get()); output.textContent = `${input.value}%`; input.setAttribute('aria-valuetext', output.textContent); });
      input.oninput = () => { set(input.valueAsNumber); sync(); };
      caption.append(' ', output); row.append(caption, input); panel.append(row);
    };
    add('Card overview width', () => 100, () => Math.floor(100 + (DECK_ROOM - searchExtra()) / 2), () => Math.round(100 + overviewExtra() / 2), value => setOverviewSize('width', (value - 100) * 2));
    add('Card picture', () => OVERVIEW_RANGE.picture[0], () => OVERVIEW_RANGE.picture[1], () => overviewSize.picture, value => setOverviewSize('picture', value));
    add('Card text', () => OVERVIEW_RANGE.text[0], () => OVERVIEW_RANGE.text[1], () => overviewSize.text, value => setOverviewSize('text', value));
    if (ui) add('Card search width', () => 100, () => Math.floor(100 * widthLimits().max / baseWidth()), () => Math.round(100 * currentWidth() / baseWidth()), value => setSearchWidth(value <= 100 ? null : baseWidth() * value / 100, true));
    const reset = element('button', 'Reset'); reset.type = 'button';
    reset.onclick = () => { for (const key of Object.keys(OVERVIEW_DEFAULT)) setOverviewSize(key, OVERVIEW_DEFAULT[key]); if (ui) setSearchWidth(null, true); sync(); };
    panel.append(deck, reset); sync();
    for (const type of ['keydown','keyup','mousedown','click']) panel.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeOverviewSettings(); overviewButton.focus(); } });
    document.body.append(panel);
    const r = overviewButton.getBoundingClientRect(); panel.style.left = Math.max(8, Math.min(r.right + 8, innerWidth - 288)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top - 120, innerHeight - panel.offsetHeight - 8)) + 'px';
    panel.querySelector('input').focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (overviewPanel && !overviewPanel.contains(e.target) && e.target !== overviewButton) closeOverviewSettings(); });
  // Phones (user, 2026-10-28: the deck buttons were "way too small", about 2 mm tall at the phone's scale): the deck
  // list, Save and Exit get rows about twice as tall, and the rest move to a "⋯ Deck" menu of full-size buttons that
  // press DuelingBook's own ones. Solo keeps its row, taller too (touch.js).
  const DECK_MENU = [['#import_btn', 'Import Deck'], ['#export_btn', 'Export Deck'], ['#clear_btn', ''], ['.default_btn', 'Set as Default'],
    ['#new_btn', 'New Deck'], ['#rename_btn', 'Rename Deck'], ['#delete_btn', 'Delete Deck'], ['#save_as_btn', 'Save Deck As']];
  const PHONE_PLACES = { '#decklist_cb,.decklists_btn': [506, 3, 200, 30], '#save_btn': [544, 3, 76, 34], '.room_exit_btn': [544, 145, 58, 34] };
  let deckMenuButton = null, deckMenu = null;
  const phoneLayout = () => document.documentElement.classList.contains('dbetter-phone');
  // A panel opened from the menu (its own button hidden on a phone) opens beside the menu button.
  const anchorRect = button => (button?.offsetParent || !deckMenuButton?.isConnected ? button : deckMenuButton).getBoundingClientRect();
  function closeDeckMenu() { deckMenu?.remove(); deckMenu = null; collapsed(deckMenuButton); }
  function openDeckMenu(root) {
    if (deckMenu) { closeDeckMenu(); return; }
    deckMenu = element('section', '', 'dblite-deck-menu'); deckMenu.setAttribute('role', 'dialog'); deckMenu.setAttribute('aria-label', 'Deck');
    const head = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.onclick = closeDeckMenu;
    head.append(element('strong', window.deck?.data || 'Deck'), close);
    const grid = element('div', '', 'dblite-deck-menu-grid');
    for (const [selector, label] of DECK_MENU) {
      const native = root.querySelector(selector);
      if (!native || getComputedStyle(native).display === 'none' && !native.classList.contains('dblite-deck-grouped')) continue;
      // Clear Deck becomes Undo after a clear: show DuelingBook's current label.
      const item = element('button', label || native.value || 'Clear Deck'); item.type = 'button'; item.disabled = !!native.disabled;
      item.onclick = () => { closeDeckMenu(); native.click(); };
      grid.append(item);
    }
    // Phones: the deck's quick chat (💬) and the opening odds (🎲) live here too.
    for (const [button, label, open] of [[deckChatButton, '💬 Quick chat', showDeckChat], [oddsButton, '🎲 Opening odds', showOdds], [sidingButton, '⇄ Siding patterns', showSiding], [historyButton, '🕘 Deck history', showHistory]]) {
      if (!button?.isConnected) continue;
      const item = element('button', label); item.type = 'button'; item.onclick = () => { closeDeckMenu(); open(); };
      grid.append(item);
    }
    deckMenu.append(head, grid);
    for (const type of ['mousedown', 'pointerdown', 'click', 'keydown']) deckMenu.addEventListener(type, event => { event.stopPropagation(); if (type === 'keydown' && event.key === 'Escape') closeDeckMenu(); });
    document.body.append(deckMenu); deckMenuButton.setAttribute('aria-expanded', 'true');
  }
  document.addEventListener('pointerdown', event => { if (deckMenu && !deckMenu.contains(event.target) && event.target !== deckMenuButton) closeDeckMenu(); }, true);
  function compactControls(root) {
    if (!root) return;
    const rows = [ ['#import_btn', '#export_btn'], ['#clear_btn', '.default_btn'], ['#decklist_cb,.decklists_btn'], ['#new_btn', '#rename_btn'], ['#delete_btn', '#save_btn'], ['#save_as_btn', '.room_exit_btn'] ];
    const phone = phoneLayout();
    rows.forEach((row, i) => row.forEach((selector, j) => root.querySelectorAll(selector).forEach(input => {
      const proxy = window.jQuery(input).data('proxy');
      const place = phone ? PHONE_PLACES[selector] : null, grouped = phone && !place;
      const [top, left, width, height] = place || [487 + i * 21, j ? 105 : 3, row.length === 1 ? 200 : 98, 18];
      for (const node of [input, proxy?.[0], proxy?.data?.('proxy')?.[0]].filter(Boolean)) {
        // classList.add rewrites the class attribute even when the class is present; on Firefox for
        // Android that reopens an open <select> picker, so this per-tick pass only adds missing classes.
        if (!node.classList.contains('dblite-deck-control')) node.classList.toggle('dblite-deck-control', true);
        if (input.id === 'decklist_cb' && !node.classList.contains('dblite-deck-select')) node.classList.toggle('dblite-deck-select', true);
        if (node.classList.contains('dblite-deck-grouped') !== grouped) node.classList.toggle('dblite-deck-grouped', grouped);
        for (const [key,value] of Object.entries({ top, left, width, height })) {
          const next = value + 'px'; if (node.style.getPropertyValue('--dblite-control-' + key) !== next) node.style.setProperty('--dblite-control-' + key, next);
        }
      }
    })));
    for (const button of [deckChatButton, oddsButton, sidingButton, historyButton]) if (button && button.hidden !== phone) button.hidden = phone;
    if (phone && !deckMenuButton?.isConnected) {
      deckMenuButton = element('button', '⋯ Deck', 'dblite-deck-more'); deckMenuButton.type = 'button';
      deckMenuButton.title = 'Import, export, clear, set as default, new, rename, delete, save as'; deckMenuButton.setAttribute('aria-haspopup', 'dialog'); deckMenuButton.setAttribute('aria-expanded', 'false');
      deckMenuButton.onclick = event => { event.stopPropagation(); openDeckMenu(root); };
      root.append(deckMenuButton);
    } else if (!phone && deckMenuButton) { deckMenuButton.remove(); deckMenuButton = null; closeDeckMenu(); }
  }
  // Quick chat messages for this deck (one per line, up to 8), shown first in the duel chat wheel.
  // Stored by deck name in this browser.
  const DECK_CHAT_KEY = 'dbetter-deck-chat';
  function deckChat() { try { return JSON.parse(localStorage.getItem(DECK_CHAT_KEY) || '{}') || {}; } catch { return {}; } }
  let deckChatPanel = null, deckChatButton = null;
  function closeDeckChat() { deckChatPanel?.remove(); deckChatPanel = null; deckChatButton?.setAttribute('aria-expanded', 'false'); }
  function showDeckChat() {
    if (deckChatPanel) { closeDeckChat(); return; }
    const name = window.deck?.data; if (!name) return;
    closeSoloSettings();
    const panel = deckChatPanel = element('section', '', 'dblite-solo-settings dblite-deck-chat');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Quick chat for this deck'); deckChatButton.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close quick chat'); close.onclick = () => { closeDeckChat(); deckChatButton.focus(); };
    header.append(element('strong', 'Quick chat · ' + name), close); panel.append(header);
    const area = element('textarea'); area.rows = 8; area.maxLength = 8 * 41; area.setAttribute('aria-label', 'Messages for this deck, one per line');
    area.placeholder = 'One message per line, e.g.\nmy chain\nresponse?\ngo ahead';
    area.value = (deckChat()[name] || []).join('\n');
    Object.assign(area.style, { width: '100%', resize: 'vertical', padding: '6px', background: 'var(--ssp-input)', color: 'inherit', border: '1px solid var(--ssp-line)', borderRadius: '4px', font: '13px/1.35 system-ui' });
    const hint = element('p', 'Shown first in the 💬 chat wheel when you duel with this deck, then your general messages (Spellspeed’s All settings, from its toolbar button). Up to 8 in all; 40 characters each.');
    const save = () => {
      const all = deckChat(), list = [...new Set(area.value.split('\n').map(text => text.replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean))].slice(0, 8);
      if (list.length) all[name] = list; else delete all[name];
      try { localStorage.setItem(DECK_CHAT_KEY, JSON.stringify(all)); } catch { /* Kept for this page. */ }
    };
    area.addEventListener('input', save);
    panel.append(area, hint);
    for (const type of ['keydown', 'keyup', 'mousedown', 'click']) panel.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeDeckChat(); deckChatButton.focus(); } });
    document.body.append(panel);
    const r = anchorRect(deckChatButton); panel.style.left = Math.max(8, Math.min(r.right, innerWidth - 288)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - panel.offsetHeight - 8)) + 'px';
    area.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (deckChatPanel && !deckChatPanel.contains(e.target) && e.target !== deckChatButton) closeDeckChat(); });
  // Opening odds: how stable the deck in the constructor is. Cards get roles (Starter, Non-engine, Brick,
  // Normal Summon), kept per deck in this browser. The core measure is plays: the most separate starts a hand
  // makes (a Starter alone, a 🔗 Starter with one of its partners, which that play uses; at most one play needs
  // the Normal Summon). Every chance is exact multivariate hypergeometric arithmetic over the Main Deck: 5 cards
  // going first, 6 going second. A condition asks for at least n plays, and at least / exactly / at most n cards
  // of the other roles; one card fills one need.
  const ODDS_KEY = 'dbetter-deck-odds';
  // A card's roles carry over between decks: the last roles (and partners) set on it in any deck.
  const CARD_ROLES_KEY = 'dbetter-card-roles';
  // [key, name, plural, letter, what it means]
  const ODDS_ROLES = [
    ['starters', 'Starter', 'Starters', 'S', 'Starter: one play on its own (with 🔗: together with one of its partners)'],
    ['handtraps', 'Non-engine', 'Non-engine', 'NE', 'Non-engine: a hand trap or board breaker, it stops or breaks the opponent\'s plays'],
    ['bricks', 'Brick', 'Bricks', 'B', 'Brick: bad to open (dead alone, or a copy you never want twice)'],
    ['normals', 'Normal Summon', 'Normal Summons', 'NS', 'Normal Summon: its play uses your one Normal Summon of the turn (only one such play counts)'],
  ];
  const ODDS_BUILT_IN = [
    ['starter', [['starters', 'min', 1]]],
    ['two', [['starters', 'min', 2]]],
    ['trap', [['handtraps', 'min', 1]]],
    ['starter-trap', [['starters', 'min', 1], ['handtraps', 'min', 1]]],
    ['clean', [['bricks', 'max', 0]]],
    ['starter-clean', [['starters', 'min', 1], ['bricks', 'max', 0]]],
    // Two cards that both want the Normal Summon: only one of them plays.
    ['normal-clash', [['normals', 'min', 2]]],
  ];
  // Monsters and Traps used from the hand on the opponent's turn: Ash Blossom, Maxx "C", Effect Veiler, Nibiru,
  // Infinite Impermanence.
  // Monsters whose play is their Normal Summon ("If this card is Normal Summoned: You can add ...").
  const NORMAL_SUMMON_TEXT = /(?:if|when) this card is Normal Summoned/i;
  const HAND_TRAP_TEXT = /\(Quick Effect\)[^.]*?(?:discard this card|send this card from your hand|reveal this card in your hand|banish this card from your hand|Special Summon this card from your hand)|during (?:your opponent's|either player's) turn[^.]*?(?:discard this card|send this card from your hand)|activate this card from your hand/i;
  let oddsPanel = null, oddsButton = null;
  function oddsMarks() { try { return JSON.parse(localStorage.getItem(ODDS_KEY) || '{}') || {}; } catch { return {}; } }
  function mainDeck() {
    const list = Array.isArray(window.deck_filled_arr) ? window.deck_filled_arr : [];
    return list.map(card => { const data = card?.data?.() || {}; return catalogCard(data.id, data.name) || (data.name ? data : null); }).filter(Boolean);
  }
  function choose(n, k) { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }
  // Hand of `hand` cards from `size`: starter-only a, extender-only b, both c (one card fills one role).
  function openingOdds(size, a, b, c, hand) {
    const d = size - a - b - c, total = choose(size, hand);
    let starter = 0, combo = 0;
    for (let x = 0; x <= Math.min(a, hand); x++) for (let y = 0; y <= Math.min(b, hand - x); y++) for (let z = 0; z <= Math.min(c, hand - x - y); z++) {
      const w = hand - x - y - z; if (w > d) continue;
      const ways = choose(a, x) * choose(b, y) * choose(c, z) * choose(d, w);
      if (x + z >= 1) starter += ways;
      if (x + z >= 1 && y + z >= 1 && x + y + z >= 2) combo += ways;
    }
    return total ? { starter: starter / total, combo: combo / total, brick: 1 - starter / total, expected: hand * (a + c) / size } : null;
  }
  // classes: cards that share the same roles, [{ roles: [key, ...], n }]; the rest of the `size` cards have none.
  // A two-card starter's class has combo (it starts only with a card of a class whose partnerOf lists that combo,
  // a card of its own).
  // rules: lists of [role, 'min' | 'max' | 'exact', n]. Returns each rule list's chance for a hand of `hand`
  // (null when the hand or the classes do not fit the deck), from every split of the hand over the classes.
  // Results are kept: the same deck split, hand and rules give the same chances (the score, each row,
  // each −1/+1 copy and deck size reuse them).
  const chanceCache = new Map();
  // Every hand is listed (exact) up to 65,000 hands; beyond, the chances are estimated from 20,000 random hands
  // (the same seed every time) and the result says so (result.sampled). Decided by the deck alone, never by time,
  // so a deck always gets the same answer. Measured 0.1–1.6 µs a hand (Node, 2026-11-10): at most about 105 ms.
  // The user's deck with five 🔗 Starters peaks at 62,434 hands and stays exact; 20 different 🔗 Starters with
  // their own partners reach 3.8 million hands (7.6 s when listed).
  const ODDS_EXACT_HANDS = 65000, ODDS_SAMPLED_HANDS = 20000;
  function handChances(classes, size, hand, rules) {
    const key = JSON.stringify([classes, size, hand, rules]), kept = chanceCache.get(key);
    if (kept) return kept;
    const result = countChances(classes, size, hand, rules);
    // Kept small: the keys are long, and a big cache made the page pause to free memory.
    if (chanceCache.size > 3000) chanceCache.clear();
    chanceCache.set(key, result); return result;
  }
  // Binomials up to 64 cards, worked out once.
  const BINOMIALS = (() => { const t = []; for (let n = 0; n <= 64; n++) { t[n] = [1]; for (let k = 1; k <= n; k++) t[n][k] = t[n - 1][k - 1] + (k < n ? t[n - 1][k] : 0); } return t; })();
  const binomial = (n, k) => k < 0 || k > n ? 0 : n <= 64 ? BINOMIALS[n][k] : choose(n, k);
  function countChances(classes, size, hand, rules) {
    const bits = Object.fromEntries(ODDS_ROLES.map(([key], i) => [key, 1 << i])), STARTER = bits.starters, NORMAL = bits.normals;
    if (!(size > 0) || hand < 0 || hand > size) return rules.map(() => null);
    // Each rule once: its "at most" limits, every set of its "at least" needs (Hall's condition), and the needs one by one.
    const compiled = new Map(), index = rules.map(rule => {
      const key = JSON.stringify(rule); if (compiled.has(key)) return compiled.get(key).at;
      const maxes = [], needs = [];
      for (const [role, op, n] of rule) {
        const bit = bits[role] || 0;
        if (op === 'max' || op === 'exact') maxes.push([bit, n]);
        if ((op === 'min' || op === 'exact') && n > 0) needs.push([bit, n]);
      }
      const unions = new Map();
      for (let m = 1; m < 1 << needs.length; m++) { let union = 0, want = 0; needs.forEach(([bit, n], i) => { if (m >> i & 1) { union |= bit; want += n; } }); unions.set(union, Math.max(want, unions.get(union) || 0)); }
      compiled.set(key, { at: compiled.size, maxes, hall: [...unions], flat: needs.flatMap(([bit, n]) => Array(n).fill(bit)), needMask: needs.reduce((m, [bit]) => m | bit, 0), known: new Map() });
      return compiled.get(key).at;
    });
    // Only the roles these rules ask about tell cards apart; two-card starters only when a rule needs a Starter.
    // Cards alike for these rules are counted as one group (with "2+ Starters and 1+ Extender", hand traps and
    // Bricks are just other cards), so fewer hands need checking.
    const pairing = [...compiled.values()].some(c => c.needMask & STARTER);
    // Plays need the Normal Summon role too: only one play may use it.
    const asked = [...compiled.values()].reduce((m, c) => c.maxes.reduce((x, [bit]) => x | bit, m | c.needMask), 0) | (pairing ? NORMAL : 0);
    const merged = new Map(); let counted = 0;
    for (const c of classes) {
      if (!(c.n > 0)) continue; counted += c.n;
      const mask = [...new Set(c.roles)].reduce((m, role) => m | (bits[role] || 0), 0) & asked;
      const combo = pairing && c.combo != null && mask & STARTER ? c.combo : null, partnerOf = pairing && c.partnerOf?.length ? c.partnerOf : null;
      // A two-card starter counts as a Starter only with a partner: "plain" leaves that role out.
      const key = mask + '|' + combo + '|' + partnerOf;
      // "plain" leaves out the Starter role where a play is not sure: a 🔗 Starter, or one using the Normal Summon.
      const capped = pairing && mask & STARTER && mask & NORMAL ? true : false;
      const group = merged.get(key) || merged.set(key, { n: 0, mask, plain: combo != null || capped ? mask & ~STARTER : mask, capped, ...combo != null ? { combo } : {}, ...partnerOf ? { partnerOf } : {} }).get(key);
      group.n += c.n;
    }
    const filler = size - counted;
    if (filler < 0) return rules.map(() => null);
    const blank = merged.get('0|null|null') || merged.set('0|null|null', { n: 0, mask: 0, plain: 0 }).get('0|null|null');
    blank.n += filler;
    // The group of other cards goes last.
    merged.delete('0|null|null');
    const groups = [...merged.values(), blank];
    const paired = groups.some(g => g.combo != null || g.capped);
    const checks = [...compiled.values()];
    // Only the role sets the rules ask about are counted in each hand.
    const used = [...new Set(checks.flatMap(c => [...c.maxes.map(([bit]) => bit), ...c.hall.map(([union]) => union)]))], slot = new Map(used.map((u, i) => [u, i]));
    for (const c of checks) { c.limits = c.maxes.map(([bit, n]) => [slot.get(bit), n]); c.wants = c.hall.map(([union, want]) => [slot.get(union), want]); }
    for (const g of groups) { g.hits = used.flatMap((u, i) => g.mask & u ? [i] : []); g.plainHits = used.flatMap((u, i) => g.plain & u ? [i] : []); }
    const hits = checks.map(() => 0), taken = groups.map(() => 0), inHand = [];
    const hold = new Int32Array(used.length), holdPlain = new Int32Array(used.length);
    const hall = (counts, wants) => { for (let i = 0; i < wants.length; i++) if (counts[wants[i][0]] < wants[i][1]) return false; return true; };
    // The few hands the two quick checks cannot settle: give each need its own card, and each two-card starter a partner.
    const assign = c => {
      const cards = []; for (const i of inHand) for (let k = 0; k < taken[i]; k++) cards.push(groups[i]);
      const used = cards.map(() => false); let summoned = false;
      const fill = k => {
        if (k === c.flat.length) return true;
        const bit = c.flat[k], tried = new Set();
        for (let i = 0; i < cards.length; i++) {
          const card = cards[i]; if (used[i] || tried.has(card) || !(card.mask & bit)) continue;
          // One play per turn may use the Normal Summon.
          const summon = bit === STARTER && card.capped; if (summon && summoned) continue;
          tried.add(card); used[i] = true; if (summon) summoned = true;
          if (bit === STARTER && card.combo != null) {
            const partners = new Set();
            for (let j = 0; j < cards.length; j++) {
              if (used[j] || partners.has(cards[j]) || !cards[j].partnerOf?.includes(card.combo)) continue;
              partners.add(cards[j]); used[j] = true; if (fill(k + 1)) return true; used[j] = false;
            }
          } else if (fill(k + 1)) return true;
          used[i] = false; if (summon) summoned = false;
        }
        return false;
      };
      return fill(0);
    };
    const count = (g, t) => {
      for (let i = 0; i < g.hits.length; i++) hold[g.hits[i]] += t;
      if (paired) for (let i = 0; i < g.plainHits.length; i++) holdPlain[g.plainHits[i]] += t;
    };
    // The search's answer depends only on the cards in hand that matter to the rule: two-card starters, partners,
    // and cards with a role it needs. Each such hand is searched once.
    const settle = c => {
      let key = 0;
      for (let h = 0; h < inHand.length; h++) { const i = inHand[h], g = groups[i]; if (g.combo != null || g.partnerOf || g.capped || g.mask & c.needMask) key = key * 141 + i * 7 + taken[i]; }
      let ok = c.known.get(key); if (ok === undefined) c.known.set(key, ok = assign(c));
      return ok;
    };
    // When every rule is "at least n plays" (the plays table), each hand's number of plays is worked out once:
    // between the sure plays and every Starter in hand, searched from the top, kept per hand of relevant cards.
    const playsOnly = paired && checks.every(c => !c.maxes.length && c.flat.length && c.flat.every(bit => bit === STARTER));
    const starterSlot = slot.get(STARTER), playsKnown = new Map();
    // The most separate starts in this hand: each Starter card used or not, a 🔗 one with a partner it uses up,
    // at most one using the Normal Summon; stops early when the cards left cannot beat the best found.
    const mostPlays = floor => {
      const cards = []; for (const i of inHand) for (let k = 0; k < taken[i]; k++) cards.push(groups[i]);
      const used = cards.map(() => false); let best = floor, summoned = false;
      const starts = cards.map((card, i) => card.mask & STARTER ? i : -1).filter(i => i >= 0);
      const walkStarts = (at, plays) => {
        if (plays > best) best = plays;
        if (at === starts.length || plays + starts.length - at <= best) return;
        const i = starts[at], card = cards[i];
        if (!used[i] && !(card.capped && summoned)) {
          used[i] = true; if (card.capped) summoned = true;
          if (card.combo != null) {
            const partners = new Set();
            for (let j = 0; j < cards.length; j++) {
              if (used[j] || partners.has(cards[j]) || !cards[j].partnerOf?.includes(card.combo)) continue;
              partners.add(cards[j]); used[j] = true; walkStarts(at + 1, plays + 1); used[j] = false;
            }
          } else walkStarts(at + 1, plays + 1);
          used[i] = false; if (card.capped) summoned = false;
        }
        walkStarts(at + 1, plays);
      };
      walkStarts(0, 0);
      return best;
    };
    const playsIn = () => {
      const most = hold[starterSlot], sure = holdPlain[starterSlot];
      if (most === sure) return most;
      let key = 0;
      for (let h = 0; h < inHand.length; h++) { const i = inHand[h], g = groups[i]; if (g.mask & STARTER || g.partnerOf) key = key * 141 + i * 7 + taken[i]; }
      let plays = playsKnown.get(key);
      if (plays === undefined) playsKnown.set(key, plays = mostPlays(sure));
      return plays;
    };
    const leaf = ways => {
      if (playsOnly) { const plays = playsIn(); for (let r = 0; r < checks.length; r++) if (plays >= checks[r].flat.length) hits[r] += ways; return; }
      for (let r = 0; r < checks.length; r++) {
        const c = checks[r]; let ok = true;
        for (let i = 0; i < c.limits.length; i++) if (hold[c.limits[i][0]] > c.limits[i][1]) { ok = false; break; }
        // Necessary: two-card starters counted as plain Starters. Enough: two-card starters not counted as Starters.
        if (ok) ok = hall(hold, c.wants) && (!paired || hall(holdPlain, c.wants) || settle(c));
        if (ok) hits[r] += ways;
      }
    };
    const last = groups.length - 1;
    const walk = (i, left, ways) => {
      const g = groups[i];
      if (i === last) {
        if (left > g.n) return;
        taken[i] = left; if (left) { inHand.push(i); count(g, left); }
        leaf(ways * binomial(g.n, left));
        if (left) { inHand.pop(); count(g, -left); } taken[i] = 0; return;
      }
      const top = Math.min(g.n, left);
      for (let k = 0; k <= top; k++) {
        taken[i] = k; if (k) { inHand.push(i); count(g, k); }
        walk(i + 1, left - k, ways * binomial(g.n, k));
        if (k) { inHand.pop(); count(g, -k); }
      }
      taken[i] = 0;
    };
    const sample = () => {
      let seed = 0x2545F491;
      const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const pool = []; groups.forEach((g, i) => { for (let k = 0; k < g.n; k++) pool.push(i); });
      for (let n = 0; n < ODDS_SAMPLED_HANDS; n++) {
        for (let k = 0; k < hand; k++) { const j = k + Math.floor(random() * (pool.length - k)); [pool[k], pool[j]] = [pool[j], pool[k]]; taken[pool[k]]++; }
        for (let i = 0; i < groups.length; i++) if (taken[i]) { inHand.push(i); count(groups[i], taken[i]); }
        leaf(1);
        for (const i of inHand) { count(groups[i], -taken[i]); taken[i] = 0; }
        inHand.length = 0;
      }
      const estimate = index.map(at => hits[at] / ODDS_SAMPLED_HANDS); estimate.sampled = ODDS_SAMPLED_HANDS;
      return estimate;
    };
    // How many hands listing would take (counted, not listed).
    let splits = [1];
    for (const g of groups) { const next = []; for (let t = 0; t <= hand; t++) { let sum = 0; for (let k = 0; k <= Math.min(g.n, t); k++) sum += splits[t - k] || 0; next[t] = sum; } splits = next; }
    if (splits[hand] > ODDS_EXACT_HANDS) return sample();
    walk(0, hand, 1);
    const total = binomial(size, hand);
    return index.map(at => hits[at] / total);
  }
  // entries: [{ name, n }]; own: the deck's marks. Cards that play the same part make one class: the same
  // roles, the same two-card combo (own.pairs: a starter → the cards it needs one of) and partners of the
  // same combos. So "Nervedo needs any Spell/Trap" adds two or three classes, not one per Spell.
  function oddsClasses(entries, own) {
    const byKey = new Map(), pairs = own.pairs || {}, here = new Set(entries.map(e => e.name));
    const rolesOf = name => ODDS_ROLES.map(([key]) => key).filter(key => own[key]?.includes(name));
    // A starter's combo: its roles and the partners in this deck (none left: a starter that never starts).
    const comboOf = name => own.starters?.includes(name) && pairs[name]?.length ? rolesOf(name).join() + '>' + pairs[name].filter(p => here.has(p)).sort().join('|') : null;
    const combos = new Map();
    for (const { name } of entries) { const combo = comboOf(name); if (combo != null) for (const p of pairs[name]) if (here.has(p)) (combos.get(p) || combos.set(p, new Set()).get(p)).add(combo); }
    for (const { name, n } of entries) {
      const roles = rolesOf(name), combo = comboOf(name), partnerOf = [...combos.get(name) || []].sort();
      if (!(n > 0) || !roles.length && !partnerOf.length) continue;
      const key = roles.join() + '#' + (combo ?? '') + '#' + partnerOf.join('&');
      const item = byKey.get(key) || byKey.set(key, { roles, n: 0, ...combo != null ? { combo } : {}, ...partnerOf.length ? { partnerOf } : {} }).get(key);
      item.n += n;
    }
    return [...byKey.values()];
  }
  // Board breakers: an effect that destroys, banishes, returns, negates, sends, shuffles, Tributes or takes what the
  // opponent controls, or clears cards from the field (Lightning Storm, Dark Ruler No More, Evenly Matched, Kaiju,
  // Called by the Grave, Hey, Space Trunade!).
  const BOARD_BREAKER_TEXT = /\b(?:destroy|banish|return|negate|send|shuffle|tribut|take control|change control|gain control)\w*\b[^.;]*?\b(?:your opponent (?:currently )?controls|your opponent's (?:field|side of the field|monsters?|cards?|GY|Graveyard|Main Monster Zones?)|on your opponent's field|(?:cards?|monsters?|Spell\/Trap(?: Cards?)?|Spells?|Traps?) (?:on|from) the field)\b|\b(?:your opponent (?:currently )?controls|your opponent's (?:field|monsters?|cards?|GY|Graveyard)|(?:Spell\/Trap(?: Cards?)?|Spells?|Traps?) (?:on|from) the field)\b[^.]*?\b(?:destroy|banish|return|negate|shuffle|take control|change control|gain control)\w*\b|\byour opponent must (?:banish|send|return|shuffle|destroy)\b|\bfrom either field as (?:Fusion )?Material\b|\bFusion Summon\b[^.]*\busing monsters from either field\b/i;
  // What a 🔗 Starter needs, in the card's words, when it is one more card: "If you control an "Artmage", "DoomZ", or
  // "Elfnote" card", "If a "Power Patron" card is on the field", "discard 1 Spell/Trap", "reveal 1 "Artmage" monster in
  // your hand", "Tribute 1 Fairy monster". The quoted names and the kind decide which deck cards fill it; null when the
  // need is something else (a monster banished, a card in the GY, a Summon by the opponent).
  function partnerNeed(need) {
    const text = String(need || '').replace(/[“”]/g, '"').trim();
    if (!text || /;/.test(text) || /\b(?:GY|Graveyard|banished|Summoned|opponent|Extra Deck|Pendulum Zone|destroyed|Damage Step)\b/i.test(text)) return null;
    // A card to have or to pay with, counted: not "a Tribute Summon" or "its Special Summon".
    const shape = text.match(/\byou control\b|\b(?:is|are) on the field\b|\bon your field\b|\b(?:discard|reveal|tribute|send)\s+(?:\d+|a|an|one)\b(?!\s+(?:Tribute|Normal|Special)?\s*Summon)/i);
    if (!shape) return null;
    const after = text.slice(shape.index), kind = (text.match(/\b(Spell\/Trap|Spell|Trap|monster|card)s?\b(?![^"]*")/gi) || []).pop()?.toLowerCase() || 'card';
    const names = [...text.matchAll(/"([^"]+)"/g)].map(match => normalize(match[1]));
    const fits = card => (!names.length || indexedText(card).name.some(name => names.some(part => name === part || namePart(name, part))) || archetypesOf(card).some(name => names.includes(normalize(name))))
      && (kind === 'card' || kind === 'monster' ? kind === 'card' || card.card_type === 'Monster' : kind === 'spell/trap' ? ['Spell', 'Trap'].includes(card.card_type) : card.card_type.toLowerCase() === kind)
      && (!/\bnon-/i.test(after));
    return { fits, any: !names.length && kind === 'card' };
  }
  // Suggested roles for the cards of a deck (user, 2026-11-11: fewer wrong Starters, 🔗 partners, board breakers,
  // Bricks and more Normal Summon plays), read by the same engine as Access and Starters:
  // - Starter: it gets another card of this deck on its own from the opening hand, as a one-card Starter does (only it
  //   in hand, empty field and GY, opponent idle; no line by chance). A Continuous or Field Spell counts as on the field
  //   once activated ("Once, while this card is face-up on the field, during your Main Phase: add ...");
  // - 🔗 Starter: its effect that gets a deck card needs one more card, and the deck has cards that fill the need (read
  //   by the engine with that card present, or from the need's words); a need any card fills is a plain Starter;
  // - Normal Summon: its play needs the card's Normal Summon (or "If this card is Normal Summoned");
  // - Non-engine: a hand trap or a board breaker outside the deck's own archetypes;
  // - Brick: a monster with none of these that cannot reach the field from the hand (no Normal Summon, no Special Summon
  //   of itself, no Pendulum Zone), and no partner of a 🔗 Starter.
  // Not read: plays through "added to the Extra Deck face-up" (Power Patron), a monster banished, cards in the GY. Returns
  // { starters, handtraps, bricks, normals: [names], pairs: { name: [partner names] }, why: { name: reason } }.
  function suggestOddsRoles(cards, lines = []) {
    // Suggest always reads every default action, independently of the player's Access settings.
    const previous = { main: accessActions.main, extra: accessActions.extra };
    accessActions.main = new Set(ACCESS_DEFAULT.main); accessActions.extra = new Set(ACCESS_DEFAULT.extra);
    try {
      const unique = [...new Map(cards.filter(card => card?.name).map(card => [card.name, card])).values()];
      const copies = name => cards.filter(card => card?.name === name).length;
      const out = { starters: [], handtraps: [], bricks: [], normals: [], pairs: {}, why: {} };
      const reasons = new Map(unique.map(card => [card.name, {}])), lineNotes = new Map();
      const archetypeCount = new Map();
      for (const card of unique) for (const name of archetypesOf(card)) archetypeCount.set(name, (archetypeCount.get(name) || 0) + 1);
      const engine = card => archetypesOf(card).some(name => archetypeCount.get(name) >= 3);
      const quotesDeck = card => {
        const own = indexedText(card).name, archetypes = archetypesOf(card).map(normalize);
        const quoted = [...quoteText(`${card.effect || ''}\n${card.pendulum_effect || ''}`).matchAll(/"([^"]+)"/g)].map(m => normalize(m[1]))
          .filter(name => !own.includes(name) && !archetypes.includes(name));
        return unique.some(other => other.name !== card.name && quoted.some(part => indexedText(other).name.some(name => name === part || namePart(name, part)) || archetypesOf(other).some(name => normalize(name) === part)));
      };
      const partnered = new Set();
      const onField = card => card.card_type === 'Spell' && ['Continuous', 'Field'].includes(card.type);
      const fieldOnly = need => !String(need).replace(/\b(?:Once,?\s*)?while this card is face-up on the field\b|\bduring your Main Phase\b|\bonce per turn\b/gi, ' ').replace(/[\s,.:;]+/g, '');
      // The target must have its own effect as a Continuous Spell, rather than place another monster there.
      const starterPlay = (target, phrase) => !(target.card_type === 'Monster' && phrase.action === 'set' && /\bplace\b[^.;]*\bSpell (?:&|and) Trap Zone\b/i.test(phrase.clause || phrase.effect?.text || '') && !/\b(?:if|while) this card[^.;:]*\b(?:treated as|as|is) a Continuous Spell\b/i.test(target.effect || ''));
      const actionText = ({ target, phrase }) => ({ add: `adds ${target.name}`, summon: `Special Summons ${target.name}`, set: `Sets ${target.name}`, send: `sends ${target.name} to the GY`, banish: `banishes ${target.name}` })[phrase.action];
      for (const card of unique) {
        if (extraDeckMonster(card) || card.card_type === 'Skill') continue;
        const text = `${card.effect || ''} ${card.pendulum_effect || ''}`, why = reasons.get(card.name);
        // Its Normal Summon is the play: a Summon trigger, a Normal Summoned/Set card, or a Tribute Summon.
        if (card.card_type === 'Monster' && (NORMAL_SUMMON_TEXT.test(card.effect || '') || /\bthis Normal Summoned(?:\/Set)? card\b|\bTribute Summon this card\b/i.test(card.effect || ''))) {
          out.normals.push(card.name);
          why.normals = NORMAL_SUMMON_TEXT.test(card.effect || '') ? 'NS: has an effect when Normal Summoned' : 'NS: its play needs the Normal Summon';
        }
        const targets = unique.filter(target => target.name !== card.name && target.card_type !== 'Skill');
        const ways = targets.flatMap(target => accessPhrases(card, target).filter(phrase => starterPlay(target, phrase) && fetchRank(target, phrase) < Infinity && summonsAlone(phrase, target) && !chanceOf(phrase.effect)).map(phrase => ({ target, phrase })));
        let sure = null, onceActive = false;
        for (const target of targets) {
          const found = directRank(card, target, phrase => starterPlay(target, phrase));
          if (found.rank < Infinity && !found.how?.chance) { sure = { target, phrase: { action: found.how.action } }; break; }
        }
        if (!sure && onField(card)) { sure = ways.find(({ phrase }) => fieldOnly(effectNeed(card, phrase, 'hand', '', true))); onceActive = !!sure; }
        const partners = new Set(); let anyCard = null, partnerWay = null;
        const selfCost = card.card_type === 'Monster' && (card.effect || '').match(/\bSpecial Summon this card \(from your hand\)[^.]*?\bby (sending|discarding|banishing|revealing|Tributing|returning) (1|one|a|an) ([^.;]*?)(?:\s+(?:from|in|to)\b|[.;,])/i);
        if (!sure) for (const way of ways) {
          const { phrase } = way;
          const said = effectNeed(card, phrase, 'hand', '', true), own = selfCost && /\bSummon/i.test(said) ? partnerNeed(`${selfCost[1].replace(/ing$/, '').replace(/^send$/i, 'send').replace(/^Tribut$/i, 'Tribute')} 1 ${selfCost[3]}`) : null;
          const need = own || partnerNeed(said);
          if (need?.any) { anyCard = way; break; }
          for (const other of unique) {
            if (other.name === card.name && copies(card.name) < 2 || partners.has(other.name) || extraDeckMonster(other)) continue;
            if (effectUse(card, phrase, 'hand', '', true, null, [other]) || need?.fits(other)) { partners.add(other.name); partnerWay ||= way; }
          }
        }
        if (sure || anyCard) {
          out.starters.push(card.name);
          why.starters = sure ? `S: ${onceActive ? 'once active, ' : ''}${actionText(sure)}` : `S: with any other card to pay for it, gets ${anyCard.target.name}`;
          // Its play needs the Normal Summon when no access effect works without it.
          const uses = ways.map(({ phrase }) => effectUse(card, phrase, 'hand', '', true)).filter(Boolean);
          if (uses.length && uses.every(use => use.normal) && !out.normals.includes(card.name)) { out.normals.push(card.name); why.normals = 'NS: its play needs the Normal Summon'; }
          continue;
        }
        if (partners.size) {
          out.starters.push(card.name); out.pairs[card.name] = [...partners];
          why.starters = `🔗 S: gets ${partnerWay.target.name} with one of its partners`;
          for (const name of partners) partnered.add(name);
          continue;
        }
        if (!quotesDeck(card)) {
          if (card.card_type !== 'Spell' && HAND_TRAP_TEXT.test(text)) { out.handtraps.push(card.name); why.handtraps = 'NE: hand trap'; }
          else if (!engine(card) && BOARD_BREAKER_TEXT.test(text)) { out.handtraps.push(card.name); why.handtraps = "NE: removes or negates your opponent's cards"; }
        }
      }
      // A saved line's opening cards: printed ids of its opening hand that a step uses from the hand. A step names a card
      // by printed id only, so steps on one card (revealed, then Summoned) and on another copy look the same: a printed
      // id counts as one card, or as many as one step uses at once (2 copies discarded together), up to the copies in
      // the opening hand. Known limit: a copy drawn or added later with an opening card's id counts as that card.
      const starts = new Set(['Normal Summon', 'Set monster', 'SS ATK', 'SS DEF', 'Activate ST', 'Activate Field Spell', 'Activate Field Spell 2', 'Activate Pendulum Left', 'Activate Pendulum Right']);
      for (const line of lines) {
        if (!Array.isArray(line?.hand) || !Array.isArray(line?.steps)) continue;
        const refs = step => [...Object.values(step.c || {}), ...(step.cs || []), ...(step.o || []).map(o => o.r)];
        const inHand = new Map(), most = new Map(), names = new Map(); let starterId = null;
        for (const id of line.hand) inHand.set(id, (inHand.get(id) || 0) + 1);
        for (const step of line.steps) {
          const here = new Map();
          for (const ref of refs(step)) if (ref?.f === 'hand' && inHand.has(ref.i)) { here.set(ref.i, (here.get(ref.i) || 0) + 1); names.set(ref.i, ref.n); if (starterId == null && starts.has(step.p)) starterId = ref.i; }
          for (const [id, n] of here) most.set(id, Math.min(inHand.get(id), Math.max(most.get(id) || 0, n)));
        }
        // Its steps also name Extra Deck monsters, Tokens and Deck cards: only its opening cards must be in this Main Deck.
        if ([...names.values()].some(n => !reasons.has(n))) continue;
        const used = []; let starter = null;
        for (const [id, n] of most) for (let k = 0; k < n; k++) { const opening = { name: names.get(id) }; used.push(opening); if (id === starterId && !starter) starter = opening; }
        if (used.length >= 3) {
          for (const [i, card] of used.entries()) {
            const note = `in your line “${line.name}” with ${used.filter((_, j) => j !== i).map(c => c.name).join(', ')}`;
            const notes = lineNotes.get(card.name) || []; if (!notes.includes(note)) notes.push(note); lineNotes.set(card.name, notes);
          }
          continue;
        }
        if (!starter) continue;
        const name = starter.name, why = reasons.get(name);
        if (used.length === 1) {
          if (!out.starters.includes(name)) out.starters.push(name);
          delete out.pairs[name]; why.starters = `S: starts your line “${line.name}”`;
        } else if (used.length === 2 && !(out.starters.includes(name) && !out.pairs[name]?.length)) {
          const partner = used.find(c => c !== starter).name;
          if (!out.starters.includes(name)) out.starters.push(name);
          out.pairs[name] = [...new Set([...(out.pairs[name] || []), partner])]; partnered.add(partner);
          why.starters = `🔗 S: your line “${line.name}” uses it with ${partner}`;
        } else continue;
        out.handtraps = out.handtraps.filter(n => n !== name); delete why.handtraps;
      }
      // Partners as the pairs stand now: a later one-card line may have made a 🔗 Starter a plain one.
      const roled = new Set([...out.starters, ...out.handtraps, ...Object.values(out.pairs).flat()]);
      const handEffect = /\b(?:if|while) this card is in your hand\b|\bthis card (?:is )?in your hand(?: or (?:GY|Graveyard))?\b|\bdiscard this card\b|\b(?:send|banish|reveal|Tribute|shuffle|return) this card (?:from|in) your hand\b|\bthis card in your hand or (?:GY|Graveyard)\b/i;
      for (const card of unique) {
        if (roled.has(card.name) || card.card_type !== 'Monster' || extraDeckMonster(card) || card.pendulum || handEffect.test(`${card.effect || ''} ${card.pendulum_effect || ''}`)) continue;
        if (!normalSummonable(card) && !selfSummon(card).hand) { out.bricks.push(card.name); reasons.get(card.name).bricks = "B: a monster that can't reach the field from the hand"; }
      }
      for (const card of unique) out.why[card.name] = [...ODDS_ROLES.map(([key]) => reasons.get(card.name)[key]).filter(Boolean), ...(lineNotes.get(card.name) || [])].join(' · ');
      return out;
    } finally {
      accessActions.main = previous.main; accessActions.extra = previous.extra;
    }
  }
  function ruleText(rule) {
    // "1+ play and 1+ play" is "2+ plays": at-least parts of one role add up.
    const parts = [];
    for (const [role, op, n] of rule) { const same = op === 'min' && parts.find(p => p[0] === role && p[1] === 'min'); if (same) same[2] += n; else parts.push([role, op, n]); }
    return parts.map(([role, op, n]) => {
      if (role === 'starters' && op === 'min') return n === 1 ? '1+ play' : `${n}+ plays`;
      const [, one, many] = ODDS_ROLES.find(([key]) => key === role) || [role, role, role];
      if (op === 'max') return n ? `at most ${n} ${n === 1 ? one : many}` : `no ${one}`;
      if (op === 'exact') return `exactly ${n} ${n === 1 ? one : many}`;
      return n === 1 ? `1+ ${one}` : `${n}+ ${many}`;
    }).join(' and ').replace(/^./, c => c.toUpperCase());
  }
  const oddsGrade = p => p >= .95 ? [5, 'very stable'] : p >= .9 ? [4, 'stable'] : p >= .8 ? [3, 'fair'] : p >= .65 ? [2, 'shaky'] : [1, 'bricky'];
  // oddsUnresize: lets the open menu's resize listener and its pending placement go (audit, 2026-11-28: kept until the next resize).
  let oddsWatch = null, oddsUnresize = null;
  function closeOdds() {
    oddsWatch?.(); oddsWatch = null; oddsUnresize?.(); oddsUnresize = null;
    oddsPanel?.remove(); oddsPanel = null; oddsButton?.setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.dblite-odds-badge').forEach(n => n.remove());
    document.getElementById('deck_constructor')?.classList.remove('dblite-odds-open');
  }
  // The menu takes the place of the search panel (its search and results), so the deck stays in view;
  // without one (narrow windows) it opens beside the button. Phones dock too (user, 2026-11-11: opened
  // beside the button, the menu covered the Main Deck); their search column is about 316 × 388 px.
  function oddsDock() {
    const search = document.querySelector('#deck_constructor .dblite-builder-search'), results = document.querySelector('#deck_constructor .dblite-results-bg');
    const rects = [search, results].filter(n => n?.offsetParent).map(n => n.getBoundingClientRect()).filter(r => r.width > 0);
    if (!rects.length) return null;
    const left = Math.min(...rects.map(r => r.left)), top = Math.min(...rects.map(r => r.top)), right = Math.max(...rects.map(r => r.right)), bottom = Math.max(...rects.map(r => r.bottom));
    const least = phoneLayout() ? 280 : 360;
    return right - left >= least && bottom - top >= least ? { left, top, width: right - left, height: bottom - top } : null;
  }
  function placeOdds(panel) {
    const dock = oddsDock();
    panel.classList.toggle('dblite-odds-docked', !!dock);
    if (dock) {
      const left = Math.max(8, dock.left), top = Math.max(8, dock.top), right = Math.min(innerWidth - 8, dock.left + dock.width), bottom = Math.min(innerHeight - 8, dock.top + dock.height);
      Object.assign(panel.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' }); return;
    }
    Object.assign(panel.style, { width: '', height: '' });
    const r = anchorRect(oddsButton), width = panel.offsetWidth || 460;
    panel.style.left = Math.max(8, Math.min(r.right, innerWidth - width - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - panel.offsetHeight - 8)) + 'px';
  }
  function showOdds() {
    if (oddsPanel) { closeOdds(); return; }
    if (sidingPanel) closeSiding();
    const name = window.deck?.data || 'This deck';
    closeSoloSettings(); closeDeckChat();
    const panel = oddsPanel = element('section', '', 'dblite-solo-settings dblite-odds');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Opening odds'); oddsButton.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close opening odds'); close.onclick = () => { closeOdds(); oddsButton.focus(); };
    header.append(element('strong', 'Opening odds · ' + name), close);
    const score = element('div', '', 'dblite-odds-score'), summary = element('div', '', 'dblite-odds-summary');
    const tools = element('div', '', 'dblite-odds-tools'), suggest = element('button', 'Suggest roles'), clear = element('button', 'Clear roles');
    suggest.type = clear.type = 'button';
    suggest.title = 'Cards you gave roles in other decks keep those roles. For the others, uses this deck\'s saved Combo lines and reads the cards for Starters, Non-engine, Bricks and Normal Summons. Shows why under each card.';
    tools.append(suggest, clear);
    const builder = element('details', '', 'dblite-odds-builder'), list = element('div', '', 'dblite-odds-list'), size = element('p', '', 'dblite-odds-size');
    const sample = element('div', '', 'dblite-odds-sample');
    const section = text => element('h3', text, 'dblite-odds-heading');
    // Two tabs under the score: the odds, and the cards with their roles.
    const tabs = element('div', '', 'dblite-odds-tabs'), oddsTab = element('div', '', 'dblite-odds-pane'), cardsTab = element('div', '', 'dblite-odds-pane');
    tabs.setAttribute('role', 'tablist');
    const tabButtons = [['Odds', oddsTab], ['Cards and roles', cardsTab]].map(([text, pane]) => {
      const button = element('button', text); button.type = 'button'; button.setAttribute('role', 'tab');
      button.onclick = () => { showTab(pane); update(); }; tabs.append(button); return [button, pane];
    });
    const showTab = pane => tabButtons.forEach(([button, p]) => { p.hidden = p !== pane; button.setAttribute('aria-selected', String(p === pane)); });
    const plays = element('div', '', 'dblite-odds-plays');
    oddsTab.append(section('Plays in hand'), plays, section('Conditions'), summary, builder, section('Deck size'), size, section('Sample hand'), sample);
    const cardsHint = element('p', 'S Starter · NE Non-engine (hand trap or board breaker) · B Brick · NS Normal Summon. 🔗 a Starter that needs another card in hand: give it the cards that make it a play. −1 / +1 copy: what one copy fewer or more does to the stability, in points (at 40 cards, −1 swaps that copy for a card without a role; +1 only below 60 cards). The deck shows each card\'s roles while this menu is open.', 'dblite-odds-note');
    const carriedBox = element('div');
    cardsTab.append(tools, cardsHint, carriedBox, list);
    panel.append(header, score, tabs, oddsTab, cardsTab);
    let deck = [], counts = new Map();
    const readDeck = () => { deck = mainDeck(); counts = new Map(); for (const card of deck) counts.set(card.name, { card, n: (counts.get(card.name)?.n || 0) + 1 }); };
    readDeck();
    const marks = oddsMarks(), own = marks[name] ||= {};
    for (const [key] of ODDS_ROLES) own[key] = Array.isArray(own[key]) ? own[key] : [];
    own.pairs = own.pairs && typeof own.pairs === 'object' ? own.pairs : {};
    own.why = own.why && typeof own.why === 'object' && !Array.isArray(own.why) ? own.why : {};
    own.conditions = (Array.isArray(own.conditions) ? own.conditions : []).filter(c => Array.isArray(c?.rule) && c.rule.every(([role, op]) => ODDS_ROLES.some(([key]) => key === role) && (role !== 'starters' || op === 'min')));
    // Cards this deck has its own roles for; the others take the roles they have in your other decks.
    const known = new Set(Array.isArray(own.known) ? own.known : [...ODDS_ROLES.flatMap(([key]) => own[key]), ...Object.keys(own.pairs)]);
    const library = () => { try { return JSON.parse(localStorage.getItem(CARD_ROLES_KEY) || '{}') || {}; } catch { return {}; } };
    const takeFrom = (lib, cardName) => {
      const entry = lib[cardName]; if (!entry) return false;
      for (const [key] of ODDS_ROLES) if (entry.roles?.includes(key) && !own[key].includes(cardName)) own[key] = [...own[key], cardName];
      if (entry.pairs?.length) own.pairs[cardName] = [...entry.pairs];
      return true;
    };
    const save = () => {
      const all = oddsMarks(); for (const cardName of counts.keys()) known.add(cardName);
      own.known = [...known]; all[name] = own;
      try { localStorage.setItem(ODDS_KEY, JSON.stringify(all)); } catch { /* Kept for this page. */ }
    };
    // Roles you set yourself become the card's roles for your other decks.
    const remember = cardName => {
      const lib = library(), roles = ODDS_ROLES.map(([key]) => key).filter(key => own[key].includes(cardName));
      if (roles.length || own.pairs[cardName]) lib[cardName] = { roles, ...own.pairs[cardName] ? { pairs: own.pairs[cardName] } : {} }; else delete lib[cardName];
      try { localStorage.setItem(CARD_ROLES_KEY, JSON.stringify(lib)); } catch { /* This deck keeps them. */ }
    };
    // New cards in the deck take their roles from your other decks.
    const carryOver = () => {
      const lib = library(); let carried = 0;
      for (const cardName of counts.keys()) if (!known.has(cardName) && takeFrom(lib, cardName)) carried++;
      if (carried) { save(); carriedBox.replaceChildren(element('p', `Roles of ${carried} card${carried === 1 ? '' : 's'} taken from your other decks.`, 'dblite-odds-note')); }
    };
    carryOver();
    const pct = value => value == null ? '–' : (value * 100).toFixed(1).replace(/\.0$/, '') + '%';
    const points = value => (value > 0 ? '+' : value < 0 ? '−' : '±') + Math.abs(value * 100).toFixed(1);
    const rules = () => [...ODDS_BUILT_IN.map(([id, rule]) => ({ id, rule })), ...own.conditions.filter(c => Array.isArray(c?.rule) && c.rule.length)];
    const scoreRule = () => rules().find(r => r.id === own.score) || rules()[0];
    const entries = () => [...counts.values()].map(({ card, n }) => ({ name: card.name, n }));
    // The score: the chosen condition, going first and second (the average of both).
    const stability = (list = entries(), extra = 0) => {
      const n = list.reduce((sum, e) => sum + e.n, 0) + extra, classes = oddsClasses(list, own), rule = [scoreRule().rule];
      const five = handChances(classes, n, 5, rule), six = handChances(classes, n, 6, rule), first = five[0], second = six[0];
      return first == null || second == null ? null : { first, second, both: (first + second) / 2, sampled: five.sampled || six.sampled };
    };
    const roleOf = cardName => ODDS_ROLES.filter(([key]) => own[key].includes(cardName));
    // Each card of the deck shows its roles (S, E, H, B, N, 🔗) while the menu is open.
    let badgeCount = 0, badgeScale = '';
    function paintBadges() {
      document.querySelectorAll('.dblite-odds-badge').forEach(n => n.remove()); badgeCount = 0;
      for (const node of document.querySelectorAll('.deck_cards .cardfront')) {
        const cardName = window.jQuery?.(node).data('name'); if (!cardName || !counts.has(cardName)) continue;
        const text = [...roleOf(cardName).map(([, , , letter]) => letter), ...own.pairs[cardName]?.length && own.starters.includes(cardName) ? ['🔗'] : []].join(' ');
        if (!text) continue;
        // DuelingBook draws deck cards large and scales them down: the badge undoes that scale.
        const badge = element('span', text, 'dblite-odds-badge'), m = /matrix\(([^)]+)\)/.exec(getComputedStyle(node).transform)?.[1].split(',').map(Number);
        const sx = m?.[0] > 0 ? m[0] : 1, sy = m?.[3] > 0 ? m[3] : 1; badgeScale = String(sx);
        Object.assign(badge.style, { transform: `scale(${1 / sx}, ${1 / sy})`, left: 2 / sx + 'px', top: 2 / sy + 'px' });
        node.append(badge); badgeCount++;
      }
    }
    // A click shows at once (buttons, badges); the numbers follow once the page has drawn it, one piece at a
    // time: the score (one rule), then what the open tab shows (the table and deck size, or each card's −1/+1),
    // then the rest. A newer click cancels older work.
    let updateRun = 0;
    function update() {
      if (window.DBETTERRebuilding) return;
      const run = ++updateRun, current = () => run === updateRun && oddsPanel === panel;
      paintBadges(); panel.classList.add('dblite-odds-busy', 'dblite-odds-table-busy'); delete panel.dataset.settled;
      for (const row of list.children) if (row.refresh) row.dataset.stale = '';
      const rows = [...list.children].filter(row => row.refresh).map(row => row.refresh), odds = [refreshPlays, refreshTable, refreshSize];
      const tasks = [refreshScore, ...oddsTab.hidden ? [...rows, ...odds] : [...odds, ...rows]];
      const step = () => setTimeout(() => { if (!current()) return; tasks.shift()(); if (tasks.length) step(); else panel.dataset.settled = ''; }, 0);
      requestAnimationFrame(step);
    }
    const roleCount = key => [...counts.values()].reduce((sum, { card, n }) => sum + (own[key].includes(card.name) ? n : 0), 0);
    function refreshScore() {
      const total = deck.length, classes = oddsClasses(entries(), own), chosen = scoreRule();
      score.replaceChildren(); panel.classList.remove('dblite-odds-busy');
      if (!total) { score.textContent = 'Put cards in the Main Deck first.'; summary.replaceChildren(); size.replaceChildren(); return; }
      const now = stability();
      if (!now) { score.append(element('p', `The Main Deck needs at least 6 cards for these odds (now ${total}).`, 'dblite-odds-note')); return; }
      if (!classes.some(c => c.roles.length)) score.append(element('p', 'Mark each card’s role in Cards and roles (S Starter, NE Non-engine, B Brick, NS Normal Summon), or press Suggest roles there.', 'dblite-odds-note'));
      else {
        const [dots, word] = oddsGrade(now.both), big = element('strong', (now.sampled ? '≈' : '') + pct(now.both));
        const meter = element('span', '●'.repeat(dots) + '○'.repeat(5 - dots), 'dblite-odds-dots'); meter.setAttribute('aria-hidden', 'true');
        score.append(big, meter, element('span', `${word} · first ${pct(now.first)} · second ${pct(now.second)}`), element('small', `Stability: the chance of “${ruleText(chosen.rule)}” (★), going first and second.` + (now.sampled ? ` ≈ Estimated from ${now.sampled.toLocaleString('en')} random hands: with this many different 🔗 Starters, listing every hand would freeze the page.` : '')));
        score.dataset.grade = dots;
      }
    }
    function refreshTable() {
      const total = deck.length, classes = oddsClasses(entries(), own), chosen = scoreRule();
      summary.replaceChildren(); panel.classList.remove('dblite-odds-table-busy');
      if (!total) return;
      // Rule by rule: each one then only tells apart the cards it asks about, and each result is kept.
      const shown = rules().filter(item => own.conditions.includes(item) || item.id === 'starter' || !item.rule.some(([role]) => !roleCount(role)));
      const shownPct = result => result[0] == null ? '–' : (result.sampled ? '≈' : '') + pct(result[0]);
      const [firsts, seconds] = [5, 6].map(hand => shown.map(item => shownPct(handChances(classes, total, hand, [item.rule]))));
      const table = element('table'), head = element('tr');
      head.append(element('th', ''), element('th', `${total} cards · ` + ODDS_ROLES.map(([key, one, many]) => { const n = roleCount(key); return `${n} ${n === 1 ? one : many}`.toLowerCase(); }).join(' · ')), element('th', 'First (5)'), element('th', 'Second (6)'));
      table.append(head);
      shown.forEach((item, i) => {
        const custom = own.conditions.includes(item);
        const row = element('tr'), star = element('button', item.id === chosen.id ? '★' : '☆', 'dblite-odds-star'), label = element('td', ruleText(item.rule));
        star.type = 'button'; star.title = 'Use this condition for the stability score'; star.setAttribute('aria-pressed', String(item.id === chosen.id));
        star.onclick = () => { own.score = item.id; save(); update(); };
        const pick = element('td'); pick.append(star);
        if (custom) { const remove = element('button', '×', 'dblite-odds-remove'); remove.type = 'button'; remove.title = 'Remove this condition'; remove.onclick = () => { own.conditions = own.conditions.filter(c => c !== item); if (own.score === item.id) delete own.score; save(); update(); }; label.append(' ', remove); }
        row.append(pick, label, element('td', firsts[i]), element('td', seconds[i]));
        table.append(row);
      });
      summary.append(table);
      const average = ODDS_ROLES.filter(([key]) => roleCount(key)).map(([key, , many]) => `${many} ${(5 * roleCount(key) / total).toFixed(2)} / ${(6 * roleCount(key) / total).toFixed(2)}`);
      if (average.length) summary.append(element('p', 'In hand on average (first / second): ' + average.join(' · '), 'dblite-odds-note'));
    }
    // Plays in hand: 0 (a brick), 1, 2, 3+, and the average, from "at least n plays" for each n.
    function refreshPlays() {
      const total = deck.length; plays.replaceChildren(); if (total < 6) return;
      const classes = oddsClasses(entries(), own);
      const counted = hand => handChances(classes, total, hand, Array.from({ length: hand }, (_, k) => [['starters', 'min', k + 1]]));
      const [five, six] = [counted(5), counted(6)], first = [1, ...five], second = [1, ...six], about = five.sampled || six.sampled ? '≈' : '';
      const table = element('table'), head = element('tr'); head.append(element('th', ''), element('th', 'Plays'), element('th', 'First (5)'), element('th', 'Second (6)')); table.append(head);
      const line = (label, a, b, text = pct) => { const row = element('tr'); row.append(element('td'), element('td', label), element('td', about + text(a)), element('td', about + text(b))); table.append(row); };
      line('No play (brick)', 1 - first[1], 1 - second[1]);
      line('1 play', first[1] - first[2], second[1] - second[2]);
      line('2 plays', first[2] - first[3], second[2] - second[3]);
      line('3+ plays', first[3], second[3]);
      line('Average', first.slice(1).reduce((a, b) => a + b, 0), second.slice(1).reduce((a, b) => a + b, 0), v => v.toFixed(2));
      plays.append(table, element('p', 'A play: a Starter alone, or a 🔗 Starter with one of its partners (that play uses the partner). Only one play may use the Normal Summon.', 'dblite-odds-note'));
    }
    // Deck size: role-less cards are the ones added or cut.
    function refreshSize() {
      const total = deck.length; if (!total) return;
      const blanks = total - oddsClasses(entries(), own).reduce((sum, c) => sum + c.n, 0), sizes = [];
      for (let n = Math.max(40, total - blanks); n <= Math.min(60, Math.max(total + 5, 45)); n++) sizes.push(n);
      const line = sizes.map(n => { const s = stability(entries(), n - total); return s ? `${n}: ${pct(s.both)}` : ''; }).filter(Boolean);
      size.replaceChildren(element('span', line.join(' · ')), element('small', ` Cards without a role added or cut; now ${total}.`));
    }
    let openPicker = null;
    function row({ card, n }) {
      const line = element('div', '', 'dblite-odds-row'), label = element('span', `${n} × ${card.name}`), cut = element('small'), add = element('small');
      const needsLine = element('em', '', 'dblite-odds-needs'), whyLine = element('em', '', 'dblite-odds-why');
      const buttons = ODDS_ROLES.map(([key, , , letter, title]) => {
        const button = element('button', letter); button.type = 'button'; button.title = title; button.dataset.role = key;
        button.onclick = () => { const set = new Set(own[key]); if (set.has(card.name)) set.delete(card.name); else set.add(card.name); own[key] = [...set]; delete own.why[card.name]; save(); remember(card.name); sync(); update(); };
        return button;
      });
      // A two-card starter: pick the cards it needs one of in the hand (another copy of itself included).
      const pair = element('button', '🔗', 'dblite-odds-pair'); pair.type = 'button'; pair.title = 'Starter only with another card in hand: pick the cards it needs one of';
      const picker = element('div', '', 'dblite-odds-picker'); picker.hidden = true;
      const choices = () => [...counts.values()].filter(other => other.card.name !== card.name || other.n > 1).map(other => other.card);
      const setPartners = names => {
        if (names.size) { own.pairs[card.name] = [...names]; if (!own.starters.includes(card.name)) own.starters = [...own.starters, card.name]; } else delete own.pairs[card.name];
        delete own.why[card.name]; save(); remember(card.name); sync(); update(); drawPicker();
      };
      // Whole groups at once: "needs a Spell/Trap", "needs another Artmage monster".
      function drawPicker() {
        const chosen = new Set(own.pairs[card.name] || []), all = choices();
        const groups = [['Spells/Traps', c => /Spell|Trap/.test(c.card_type || '')], ['Monsters', c => /Monster/.test(c.card_type || '')]];
        for (const archetype of archetypesOf(card)) groups.push([`“${archetype}” cards`, c => archetypesOf(c).includes(archetype)], [`“${archetype}” monsters`, c => /Monster/.test(c.card_type || '') && archetypesOf(c).includes(archetype)]);
        const chip = (text, names, cls) => {
          const button = element('button', text, cls); button.type = 'button';
          const on = names.length && names.every(n => chosen.has(n)); button.setAttribute('aria-pressed', String(!!on));
          button.title = names.map(n => n === card.name ? 'another copy' : n).join(', ');
          button.onclick = () => { const next = new Set(chosen); for (const n of names) on ? next.delete(n) : next.add(n); setPartners(next); };
          return button;
        };
        picker.replaceChildren(element('small', `${card.name} starts only with one of these in hand. The partner is used by that play: it does not count as a second start.`));
        for (const [text, test] of groups) { const names = all.filter(test).map(c => c.name); if (names.length) picker.append(chip('All ' + text, names, 'dblite-odds-group')); }
        for (const other of all) picker.append(chip(other.name === card.name ? 'another copy' : other.name, [other.name]));
      }
      pair.onclick = () => {
        if (!picker.hidden) { picker.hidden = true; openPicker = null; return; }
        if (openPicker && openPicker !== picker) openPicker.hidden = true;
        openPicker = picker; picker.hidden = false; drawPicker();
      };
      const sync = () => {
        buttons.forEach(b => b.setAttribute('aria-pressed', String(own[b.dataset.role].includes(card.name))));
        const needs = own.pairs[card.name]?.filter(p => counts.has(p)) || [];
        pair.setAttribute('aria-pressed', String(!!needs.length));
        needsLine.textContent = needs.length ? 'needs 1 of: ' + needs.map(p => p === card.name ? 'another copy' : p).join(', ') + (own.starters.includes(card.name) ? '' : ' (when marked S)') : '';
        needsLine.hidden = !needs.length;
        whyLine.textContent = own.why[card.name] || ''; whyLine.hidden = !whyLine.textContent;
      };
      line.refresh = () => {
        const base = stability(); if (!base) { cut.textContent = add.textContent = ''; delete line.dataset.stale; return; }
        const changed = (d, extra = 0) => stability(entries().map(e => e.name === card.name ? { ...e, n: e.n + d } : e), extra);
        // A deck has 40 to 60 cards: at 40, a copy out is swapped for a card without a role.
        const swap = deck.length <= 40, less = changed(-1, swap ? 1 : 0), more = n < 3 && deck.length < 60 ? changed(1) : null;
        cut.textContent = less ? points(less.both - base.both) : ''; cut.title = less ? (swap ? `One copy swapped for a card without a role: stability ${pct(less.both)}` : `With ${n - 1} (${deck.length - 1} cards): stability ${pct(less.both)}`) : '';
        add.textContent = more ? points(more.both - base.both) : ''; add.title = more ? `With ${n + 1} (${deck.length + 1} cards): stability ${pct(more.both)}` : '';
        for (const [node, value] of [[cut, less], [add, more]]) node.dataset.trend = !value ? '' : value.both - base.both > 5e-4 ? 'up' : value.both - base.both < -5e-4 ? 'down' : '';
        delete line.dataset.stale;
      };
      label.addEventListener('mouseenter', () => { if (typeof window.previewFront === 'function' && window.jQuery) window.previewFront(window.jQuery('<div>').data({ ...card, effect: card.effect || '', pendulum_effect: card.pendulum_effect || '' })); });
      line.append(...buttons, pair, label, cut, add, needsLine, whyLine, picker); sync(); return line;
    }
    function render() {
      const head = element('div', '', 'dblite-odds-row dblite-odds-row-head'); head.append(...ODDS_ROLES.map(([, , , letter]) => element('span', letter)), element('span', '🔗'), element('span', 'Card'), element('span', '−1 copy'), element('span', '+1 copy'));
      openPicker = null; list.replaceChildren(head, ...[...counts.values()].map(row)); renderBuilder(); update();
    }
    // A new condition: up to 4 parts, each at least / exactly / at most n cards of a role.
    function renderBuilder() {
      const parts = [], rowsBox = element('div'), add = element('button', '+ and'), done = element('button', 'Add condition');
      add.type = done.type = 'button';
      const part = () => {
        const line = element('div', '', 'dblite-odds-part'), op = element('select'), n = element('input'), role = element('select');
        for (const [value, text] of [['min', 'at least'], ['exact', 'exactly'], ['max', 'at most']]) op.append(new Option(text, value));
        for (const [key, one] of ODDS_ROLES) role.append(new Option(key === 'starters' ? 'Plays' : one, key));
        n.type = 'number'; n.min = 0; n.max = 6; n.value = 1; op.setAttribute('aria-label', 'How many'); n.setAttribute('aria-label', 'Number of cards'); role.setAttribute('aria-label', 'Role');
        // Plays are counted "at least": a hand with 3 plays also has 2.
        const lock = () => { const plays = role.value === 'starters'; if (plays) op.value = 'min'; op.disabled = plays; };
        role.onchange = lock; lock();
        line.append(op, n, role); rowsBox.append(line); parts.push({ op, n, role }); add.disabled = parts.length >= 4;
      };
      add.onclick = part;
      done.onclick = () => {
        const rule = parts.map(({ op, n, role }) => [role.value, op.value, Math.max(0, Math.min(6, Math.round(Number(n.value)) || 0))]);
        own.conditions.push({ id: 'own-' + Date.now().toString(36), rule }); save(); renderBuilder(); update();
      };
      part();
      const actions = element('div', '', 'dblite-odds-tools'); actions.append(add, done);
      builder.replaceChildren(element('summary', 'Add your own condition'), rowsBox, actions);
    }
    // A random opening hand from the deck, with its roles and whether it meets the score's condition.
    const draw = hand => {
      const pool = [...deck];
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      const cards = pool.slice(0, hand), names = new Map();
      for (const card of cards) names.set(card.name, (names.get(card.name) || 0) + 1);
      const ok = handChances(oddsClasses([...names].map(([n, c]) => ({ name: n, n: c })), own), cards.length, cards.length, [scoreRule().rule])[0] === 1;
      const out = element('ul');
      for (const card of cards) { const item = element('li', card.name); const tags = roleOf(card.name).map(([, , , letter]) => letter).join(' '); if (tags) item.append(element('b', ' ' + tags)); out.append(item); }
      const handClasses = oddsClasses([...names].map(([n, c]) => ({ name: n, n: c })), own); let count = 0;
      while (count < cards.length && handChances(handClasses, cards.length, cards.length, [[['starters', 'min', count + 1]]])[0] === 1) count++;
      sampleResult.replaceChildren(element('p', (ok ? '✓ ' : '✗ ') + (ok ? 'Meets' : 'Misses') + ` “${ruleText(scoreRule().rule)}” · ${count} play${count === 1 ? '' : 's'}`, ok ? 'dblite-odds-ok' : 'dblite-odds-miss'), out);
    };
    const sampleTools = element('div', '', 'dblite-odds-tools'), sampleResult = element('div');
    for (const hand of [5, 6]) { const b = element('button', `Draw ${hand} (${hand === 5 ? 'first' : 'second'})`); b.type = 'button'; b.onclick = () => deck.length >= hand && draw(hand); sampleTools.append(b); }
    sample.append(sampleTools, sampleResult);
    suggest.onclick = () => {
      const cards = [...counts.values()].map(item => item.card), lib = library(), fromDecks = new Set(cards.filter(card => lib[card.name]).map(card => card.name));
      const lines = [];
      try {
        const saved = JSON.parse(localStorage.getItem('dblite-solo-lines') || 'null');
        // This deck's lines, and those saved under "Solo" (a Solo not started from the deck constructor): a line counts
        // only when all its opening cards are in this deck (suggestOddsRoles).
        if (saved?.v === 1) for (const key of new Set([name, 'Solo'])) for (const line of Array.isArray(saved.decks?.[key]) ? saved.decks[key] : []) {
          try { lines.push(window.DBLiteLine?.check ? window.DBLiteLine.check(line) : line); } catch { /* Skip a damaged line. */ }
        }
      } catch { /* Saved lines are optional. */ }
      const read = suggestOddsRoles(deck, lines);
      for (const card of cards) {
        for (const [key] of ODDS_ROLES) own[key] = own[key].filter(n => n !== card.name);
        delete own.pairs[card.name];
        // Your roles from other decks stay; the reason says whether the reading agrees with them.
        if (fromDecks.has(card.name)) {
          takeFrom(lib, card.name);
          const kept = ODDS_ROLES.map(([key]) => key).filter(key => own[key].includes(card.name)), suggested = ODDS_ROLES.map(([key]) => key).filter(key => read[key].includes(card.name));
          const same = kept.join() === suggested.join() && (own.pairs[card.name] || []).slice().sort().join() === (read.pairs[card.name] || []).slice().sort().join();
          own.why[card.name] = same && read.why[card.name] ? read.why[card.name] : same ? '' : 'Your roles from other decks · Suggest would say: ' + (read.why[card.name] || 'no role');
          continue;
        }
        own.why[card.name] = read.why[card.name] || '';
        for (const [key] of ODDS_ROLES) if (read[key].includes(card.name)) own[key].push(card.name);
        if (read.pairs[card.name]) own.pairs[card.name] = read.pairs[card.name];
      }
      save(); render();
    };
    clear.onclick = () => { for (const [key] of ODDS_ROLES) own[key] = []; own.pairs = {}; own.why = {}; save(); render(); };
    render();
    showTab(ODDS_ROLES.some(([key]) => own[key].length) ? oddsTab : cardsTab);
    for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'click', 'wheel']) panel.addEventListener(type, event => { event.stopPropagation(); if (type === 'keydown' && event.key === 'Escape') { event.preventDefault(); closeOdds(); oddsButton.focus(); } });
    document.body.append(panel);
    document.getElementById('deck_constructor')?.classList.add('dblite-odds-open');
    placeOdds(panel);
    let resizing = 0; const onResize = () => { clearTimeout(resizing); if (!document.hidden) resizing = setTimeout(() => { if (!document.hidden && oddsPanel === panel) { placeOdds(panel); queueBuilderRefresh(); } }, 150); };
    addEventListener('resize', onResize); oddsUnresize = () => { clearTimeout(resizing); removeEventListener('resize', onResize); };
    // The menu follows the deck as you build it, and the window as it resizes.
    let seen = deck.map(c => c.name).join('\n');
    oddsWatch = watchDeckPanel(() => {
      if (oddsPanel !== panel) return;
      if (!panel.isConnected || window.currentLabel !== 'deck_constructor' || (window.deck?.data || 'This deck') !== name) { closeOdds(); return; }
      const now = mainDeck().map(c => c.name).join('\n');
      if (now !== seen) { seen = now; readDeck(); carryOver(); render(); }
      else {
        const first = document.querySelector('.deck_cards .dblite-odds-badge')?.parentElement, m = first && /matrix\(([^)]+)\)/.exec(getComputedStyle(first).transform)?.[1].split(',')[0];
        if (document.querySelectorAll('.deck_cards .dblite-odds-badge').length !== badgeCount || first && String(Number(m)) !== badgeScale) paintBadges();
      }
    });
  }
  // A floating menu closes on a click outside it; the docked one stays while you build the deck.
  document.addEventListener('pointerdown', e => { if (oddsPanel && !oddsPanel.classList.contains('dblite-odds-docked') && !oddsPanel.contains(e.target) && e.target !== oddsButton) closeOdds(); });
  function soloControls() {
    const root = document.getElementById('deck_constructor'); if (!root || soloButton) return;
    const wrap = element('div', '', 'dblite-solo-launch'); soloButton = element('button', 'Solo'); soloButton.type = 'button';
    soloButton.title = 'Save this deck if needed and launch Solo Mode';
    soloGear = element('button', '⚙', 'dblite-solo-gear'); soloGear.type = 'button'; soloGear.setAttribute('aria-label', 'Solo settings'); soloGear.setAttribute('aria-expanded', 'false'); soloGear.onclick = showSoloSettings;
    const status = element('output'); status.setAttribute('role', 'status');
    const showStatus = text => { status.textContent = text; soloButton.title = text || 'Save this deck if needed and launch Solo Mode'; };
    soloButton.onclick = () => {
      if (practicePlan || window.currentLabel !== 'deck_constructor') return;
      try { noteDeckPictures(); } catch { /* Only a head start for the duel view. */ }
      const ids = (window.deck_filled_arr || []).map(c => Number(c.data('id')));
      const settings = { ...soloSettings }, needed = (settings.ordered ? settings.handCount : 0) + settings.stackCount;
      if (!ids.length || settings.handCount + settings.stackCount > ids.length || ids.slice(0,needed).some(id=>!id)) { showStatus('Hand and top-deck stack must fit in the Main Deck.'); return; }
      if (typeof window.gotoDuelRoom !== 'function' || typeof window.hostDuel !== 'function') { showStatus('Solo Mode is unavailable here.'); return; }
      closeSoloSettings();
      const plan = practicePlan = { ids: ids.slice(0,needed), settings, mainSize: ids.length, expires: Date.now() + 120000, stage: 'saving', showStatus };
      soloButton.disabled = true; showStatus(window.unsavedChanges ? 'Saving deck…' : 'Starting Solo…');
      const launch = () => {
        if (practicePlan !== plan) return;
        if (Date.now() > plan.expires || window.currentLabel !== 'deck_constructor' || !window.deck?.id) { cancelPractice('Save the deck before launching Solo.'); return; }
        const deckId = window.deck.id;
        plan.stage = 'verifying'; plan.deckId = deckId; plan.deckName = window.deck.data;
        // Native navigation selects and verifies the default deck synchronously.
        // Select this deck from the outset so an outstanding verification response
        // cannot apply the default deck's legality to the constructor deck.
        // DuelingBook picks the deck named default_deck (the last of that name): with two decks of one name, Solo opened
        // the other one and stopped in the Duel Room (user report, 2026-11-15). Other decks of this name get another
        // name in memory for this synchronous call only; their option text comes from their label, not this name.
        const preferred = window.default_deck, twins = new Map();
        for (const other of window.decks || []) if (other && other !== window.deck && other.data === window.deck.data) twins.set(other, other.data);
        try { for (const other of twins.keys()) other.data = '\u0000dblite-other-deck'; window.default_deck = window.deck.data; window.gotoDuelRoom(); }
        finally { window.default_deck = preferred; for (const [other, data] of twins) other.data = data; }
        advancePractice();
      };
      plan.launch = launch;
      if (window.unsavedChanges || !window.deck?.id) {
        if (typeof window.saveDeck !== 'function' || window.callbackAfterSave) { practicePlan = null; soloButton.disabled = false; showStatus('Finish the current save first.'); return; }
        window.callbackAfterSave = launch; window.saveDeck();
      } else launch();
    };
    deckChatButton = element('button', '💬', 'dblite-solo-gear dblite-deck-chat-button'); deckChatButton.type = 'button';
    deckChatButton.setAttribute('aria-label', 'Quick chat messages for this deck'); deckChatButton.title = 'Quick chat messages for this deck'; deckChatButton.setAttribute('aria-expanded', 'false'); deckChatButton.onclick = showDeckChat;
    oddsButton = element('button', '🎲', 'dblite-solo-gear dblite-odds-button'); oddsButton.type = 'button';
    oddsButton.setAttribute('aria-label', 'Opening odds for this deck'); oddsButton.title = 'Opening odds: the chance of opening a starter with this deck'; oddsButton.setAttribute('aria-expanded', 'false'); oddsButton.onclick = showOdds;
    historyButton = element('button', '🕘', 'dblite-solo-gear dblite-history-button'); historyButton.type = 'button';
    historyButton.setAttribute('aria-label', 'Deck history'); historyButton.title = 'Deck history: how this deck changed at each save, kept in this browser only'; historyButton.setAttribute('aria-haspopup', 'dialog'); historyButton.setAttribute('aria-expanded', 'false'); historyButton.onclick = showHistory;
    sidingButton = element('button', '⇄', 'dblite-solo-gear dblite-siding-button'); sidingButton.type = 'button';
    sidingButton.setAttribute('aria-label', 'Siding patterns for this deck'); sidingButton.title = 'Siding patterns: the cards you side in and out for each matchup'; sidingButton.setAttribute('aria-haspopup', 'dialog'); sidingButton.setAttribute('aria-expanded', 'false'); sidingButton.onclick = showSiding;
    overviewButton = element('button', '⤢', 'dblite-solo-gear dblite-overview-button'); overviewButton.type = 'button';
    overviewButton.setAttribute('aria-label', 'Sizes of the card overview, the search and the deck'); overviewButton.title = 'Sizes: a wider card overview, a smaller picture or bigger text; the deck makes room'; overviewButton.setAttribute('aria-expanded', 'false'); overviewButton.onclick = showOverviewSettings;
    // Room for the chat, odds, siding and sizes buttons (inline, so it applies before the stylesheet reloads).
    // Seven in the 200 px row: Solo 44 px, the six others 23 px, 3 px apart.
    wrap.style.setProperty('gap', '3px', 'important');
    soloButton.style.setProperty('width', '44px', 'important'); for (const button of [soloGear, deckChatButton, oddsButton, sidingButton, historyButton, overviewButton]) button.style.setProperty('width', '23px', 'important');
    for (const button of [deckChatButton, oddsButton, sidingButton, historyButton, overviewButton]) button.style.setProperty('font-size', '12px', 'important');
    wrap.append(soloButton, soloGear, deckChatButton, oddsButton, sidingButton, historyButton, overviewButton, status); root.append(wrap); root.classList.toggle('dblite-solo-ready', true);
  }
  function cancelPractice(message) {
    if (window.callbackAfterSave === practicePlan?.launch) window.callbackAfterSave = null;
    practicePlan?.showStatus(message || '');
    practicePlan = null; if (soloButton) soloButton.disabled = false;
  }
  function advancePractice() {
    const plan = practicePlan; if (!plan) return;
    if (Date.now() > plan.expires) { cancelPractice('Solo launch timed out. Try again when the deck is saved.'); return; }
    // Save responses hand the launch callback to the native Message dialog.
    if (plan.stage === 'saving' && window.callbackAfterSave !== plan.launch && window.msg_callback !== plan.launch) { cancelPractice('Deck save stopped before Solo could launch. Try again.'); return; }
    if (plan.stage === 'opening' && !window.hosting && !window.duel_active) { cancelPractice('Solo hosting was cancelled.'); return; }
    if (plan.stage !== 'verifying') return;
    if (window.currentLabel !== 'duel_room' || Number(window.deck?.id) !== Number(plan.deckId)) { cancelPractice('Solo launch stopped because the selected deck changed.'); return; }
    if (!window.deck.legality) return; // Wait for the native Verify deck response.
    // Select through DuelingBook's own index method so its proxy labels show names, not codes,
    // and put the player's Format/Type back once the Solo host request has been sent.
    const $ = window.jQuery, format = $('#host .format_cb'), type = $('#host .type_cb');
    const previous = [format, type].map(select => select.prop('selectedIndex'));
    const choose = (select, value) => { const index = select.find('option').toArray().findIndex(option => option.value === value); if (index < 0) return; if (typeof select.selectedIndex === 'function') select.selectedIndex(index); else select.val(value); };
    choose(format, 'so'); choose(type, 's');
    $('#host .classic_cb,#host .tag_duel_cb').prop('checked', false);
    plan.stage = 'opening'; window.hostDuel();
    [format, type].forEach((select, i) => { if (previous[i] >= 0) { if (typeof select.selectedIndex === 'function') select.selectedIndex(previous[i]); else select.prop('selectedIndex', previous[i]); } });
    if (practicePlan === plan && !window.hosting && !window.duel_active) cancelPractice('DuelingBook could not start Solo. Check its message and try again.');
  }
  const STEP_KEY = 'spellspeed-starter-steps', readerURL = document.currentScript?.src;
  let starterDepth = 2, deckWorker = null, preparedDeck = '', deckCatalog, deckPrints = new Map(), deckRequest, deckToken = 0;
  try { const depth = Number(localStorage.getItem(STEP_KEY)); if ([3, 4].includes(depth)) starterDepth = depth; } catch {}
  const clearDeckRequest = () => { clearTimeout(deckRequest?.timer); deckRequest = null; };
  function stopDeckWorker() {
    clearDeckRequest(); deckWorker?.terminate(); deckWorker = null; preparedDeck = ''; deckCatalog = null; deckPrints = new Map();
  }
  function prepareStarterDeck() {
    const ids = list => (list || []).map(front => Number(front?.data?.('id'))).filter(Boolean).sort((a, b) => a - b);
    const main = ids(window.deck_filled_arr), extra = ids(window.extra_filled_arr);
    if (!main.length) { if (preparedDeck) stopDeckWorker(); return false; }
    const actions = { main: [...accessActions.main], extra: [...accessActions.extra] };
    const key = JSON.stringify([window.cards_fingerprint, main, extra, actions]);
    if (key === preparedDeck && deckCatalog === window.Cards) return false;
    stopDeckWorker();
    preparedDeck = key; deckCatalog = window.Cards;
    const cards = [...new Set([...main, ...extra])].map(id => catalogCard(id)).filter(Boolean);
    deckPrints = new Map(cards.map(c => [c.name, c]));
    if (!readerURL || !window.Worker || cards.length !== new Set([...main, ...extra]).size) return true;
    const canonicalIds = list => list.map(id => deckPrints.get(catalogCard(id).name).id);
    // The page and the extension have different origins. Start a page-owned worker, importing
    // only the two packaged, web-accessible scripts from the constructor's own URL.
    const scripts = [readerURL, new URL('starters-worker.js', readerURL).href].map(url => JSON.stringify(url));
    const address = URL.createObjectURL(new Blob(['self.window=self;importScripts(' + scripts.join(',') + ');'], { type: 'text/javascript' }));
    try {
      const worker = deckWorker = new Worker(address);
      worker.onmessage = ({ data }) => {
        if (data.type !== 'result' || data.token !== deckRequest?.token || worker !== deckWorker || deckRequest.done) return;
        if (Date.now() < deckRequest.deadline) deckRequest.result = data.result;
        if (data.done || Date.now() >= deckRequest.deadline) finishDeckRequest(deckRequest);
      };
      worker.onerror = event => {
        console.warn('Spellspeed Starters worker:', event.message);
        if (worker !== deckWorker) return;
        worker.terminate(); deckWorker = null;
        if (deckRequest) { deckRequest.failed = true; finishDeckRequest(deckRequest); }
      };
      worker.postMessage({ type: 'prepare', key, deck: { cards: [...deckPrints.values()], main: canonicalIds(main), extra: canonicalIds(extra), actions } });
    } catch (error) { console.warn('Spellspeed Starters worker:', error); }
    finally { URL.revokeObjectURL(address); }
    return true;
  }
  function finishDeckRequest(request) {
    if (deckRequest !== request || request.done) return;
    request.done = true; clearTimeout(request.timer); run();
  }
  function requestStarters() {
    const reverse = reverseOf(controls.fetches?.value);
    if (reverse?.mode !== 'starters') { clearDeckRequest(); return; }
    prepareStarterDeck();
    const targetId = deckPrints.get(catalogCard(reverse.id)?.name)?.id;
    if (targetId == null) { clearDeckRequest(); return; }
    if (deckRequest?.result.targetId === targetId && deckRequest.result.requestedDepth === starterDepth) return;
    clearDeckRequest();
    const request = deckRequest = { token: ++deckToken, deadline: Date.now() + 300, done: !deckWorker, failed: !deckWorker,
      result: { targetId, requestedDepth: starterDepth, completedDepth: 0, partial: true, lines: [] } };
    if (!deckWorker) return;
    request.timer = setTimeout(() => finishDeckRequest(request), 300);
    deckWorker.postMessage({ type: 'search', token: request.token, deadline: request.deadline, targetId, depth: starterDepth });
  }
  function deckStarterRanks() {
    if (!deckRequest) return null;
    const found = new Map([...deckPrints.keys()].map(name => [name, { rank: Infinity }]));
    for (const line of deckRequest.result.lines) {
      const name = catalogCard(line.starterId).name, previous = found.get(name);
      if (previous.how) { previous.how.lines.push(line); continue; }
      const first = line.steps[0], last = line.steps.at(-1), via = line.depth > 1 && catalogCard(first.targetId);
      const move = !via ? 'direct' : first.action === 'material' ? 'material' : first.destination === 'destroyed' ? 'destroy' : 'get';
      found.set(name, { rank: (line.depth === 1 ? -10 : line.depth) + (line.certainty === 'chance' ? 30 : 0), via,
        how: { move, lines: [line], kind: first.kind, with: first.helper && catalogCard(first.helper.targetId),
          alone: first.helper && !first.materials.includes(first.sourceCopy), action: last.action,
          self: last.setup === 'destroy self', chance: line.chanceConditions.join(', ') } });
    }
    return found;
  }
  function environment() {
    const ban = window.getBanlist(window.banlists.val()), raw = controls.describe?.value.trim();
    const description = raw ? cachedRanks('describe:' + raw) : null;
    return {
      favorites: window.favorites || [], pools: { 4: window.GoatCards, 5: window.EdisonCards, 6: window.SpeedCards, 9: window.favorites },
      fetchTarget: reverseOf(controls.fetches?.value)?.mode !== 'support' && reverseOf(controls.fetches?.value) ? catalogCard(reverseOf(controls.fetches.value).id) : null,
      ...(() => {
        const reverse = reverseOf(controls.fetches?.value), target = FETCH_MODES.includes(reverse?.mode) && catalogCard(reverse.id);
        const ranks = target && cachedRanks(fetchKey(reverse.mode, target));
        if (reverse?.mode === 'access') return { fetchFound: ranks?.found };
        if (reverse?.mode === 'starters') return { deckFound: deckStarterRanks(), starterVia: ranks?.via || starterVia(target), fetchFound: ranks?.found, starterSteps: new Map(), starterHow: new Map() };
        if (reverse?.mode === 'ideas') return { starterVia: ranks?.via || starterVia(target), ideaVia: ranks?.steps || ideaVia(target), fetchFound: ranks?.found, starterSteps: new Map(), starterHow: new Map() };
        if (reverse?.mode === 'support') return { supportName: reverse.id, supportMembers: archetypeMembers(reverse.id) };
        return {};
      })(),
      fetchMode: reverseOf(controls.fetches?.value)?.mode, fetchRanks: new Map(), lab: labOf(controls.lab?.value), labRanks: new Map(), describeHits: new Map(),
      describeFound: description?.found, describeUsePlayerIndex: description?.usePlayerIndex,
      legal: c => ban.id === 173 || window.getLegality(c.id, c.tcg, c.ocg, c.tcg_date, c.ocg_date, c.card_type === 'Skill' || c.rush) !== 0,
      points: c => window.getPoints(c.id) ?? 0,
      limit: (c, pool, limit) => pool === 7 ? limit === 3 || (c.ocg_limit ?? 3) === limit || c.rush === 2 && limit === 1
        : window.getLimit(c.id, c.tcg_limit ?? 3) === limit || limit === 3 && pool !== 6
    };
  }
  function read() {
    const q = { pool: controls.pool.value, name: controls.name.value, effect: controls.effect.value,
      nameMode: controls.nameMode.value, effectMode: controls.effectMode.value, order: controls.order.value,
      pointsEnabled: !!window.ShowingPoints && controls.pointsEnabled.checked };
    for (const [key, inputs] of Object.entries(multis)) { q[key] = inputs.filter(n => n.checked && !n.dataset.exclude).map(n => n.value); q[key + 'Not'] = inputs.filter(n => n.dataset.exclude).map(n => n.value); }
    for (const [key, inputs] of Object.entries(ranges)) q[key] = inputs.map(n => n.value.trim());
    for (const key of ['pendulum', 'tcg', 'ocg']) q[key] = controls[key].checked;
    q.arrows = controls.arrows.map(n => n.checked);
    q.statRelation = controls.statRelation.value; q.statExpr = controls.statExpr.value;
    q.statCompare = controls.statCompare.value; q.statValue = controls.statValue.value.trim();
    q.fetches = controls.fetches.value; q.lab = controls.lab.value; q.describe = controls.describe.value;
    try { q.phrase = JSON.parse(controls.phrase.value || 'null'); } catch { q.phrase = null; }
    return q;
  }
  function search(keepPage = false) {
    if (!active || !window.cards_fingerprint || !Array.isArray(window.Cards)) return;
    nameRanks();
    query = read();
    query.nameTerms = terms(query.name, query.nameMode); query.effectTerms = terms(query.effect, query.effectMode);
    if (query.pointsEnabled && !window.GenesysCards?.length) { setSearchStatus('Points list is still loading.'); return; }
    query.described = query.describe.trim() ? describeRead(query.describe, environmentCache.describeUsePlayerIndex ?? !!playerIndex()) : null;
    renderDescribe(query.described);
    // One row per card: DuelingBook's catalog has 258 names twice with the same passcode (Fusion Deployment 10631 and 17150),
    // which listed them twice in every search, Starters and Ideas included (playtest F8; 0.9.4).
    const prints = new Set();
    const gone = query.fetches ? removedResults.get(query.fetches) : null;
    results = window.Cards.filter(c => matches(c, query, environmentCache)).filter(c => {
      const key = `${c.name}\u0000${c.serial_number || c.effect || ''}`;
      return !prints.has(key) && prints.add(key) && !gone?.has(String(c.id));
    });
    // Reverse search: the cards that name it first, then its archetype, mentions, and Type / stat searchers.
    // A description: the cards whose effects name what it asks first, then those that fit any card of that kind.
    const rank = query.fetches ? environmentCache.fetchRanks : query.lab ? environmentCache.labRanks : null;
    const hits = query.described?.active && environmentCache.describeHits;
    results.sort((a, b) => (environmentCache.fetchMode === 'starters' ? Number(!!environmentCache.starterHow.get(a)?.chance) - Number(!!environmentCache.starterHow.get(b)?.chance) : 0)
      || (rank ? rank.get(a) - rank.get(b) : 0)
      || (hits ? compareDescribe(a, b, hits.get(a), hits.get(b), query.order, descending, query.described) : compareCards(a, b, query.order, descending)));
    if (query.fetches) syncFetch(results.filter(card => rank.get(card) < ({ support: 0.5, starters: 0, ideas: IDEA_STEP }[reverseOf(query.fetches)?.mode] ?? 3)).length);
    if (query.lab) syncLab(results);
    if (!keepPage) page = 1;
    render();
  }
  // The description's chips; a word still being typed shows faded.
  function renderDescribe(read) {
    const box = controls.describeChips;
    if (!box) return;
    // The box lives in More options: a description brought back (Back, Recent) opens it.
    const more = box.closest('details');
    if (read && more && !more.open) more.open = true;
    const chips = read ? [...read.chips, ...(read.pending ? [{ label: `${read.pending}…`, pending: true, ranges: [] }] : [])] : [];
    box.replaceChildren(...chips.map(chip => {
      const node = element('span', '', ['dblite-describe-chip', chip.concept && 'dblite-describe-concept', chip.plain && 'dblite-describe-plain', chip.pending && 'dblite-describe-pending'].filter(Boolean).join(' '));
      node.append(chip.label);
      node.title = chip.pending ? 'Still typing: it counts once the word is complete' : chip.plain ? 'Not a known word: cards whose name or text has it' : chip.title || '';
      if (chip.ranges.length) {
        const remove = element('button', '×'); remove.type = 'button'; remove.title = 'Take these words out'; remove.setAttribute('aria-label', `Remove ${chip.label}`);
        remove.onclick = () => removeDescribed(chip.ranges); node.append(remove);
      }
      return node;
    }));
    box.hidden = !chips.length;
  }
  function removeDescribed(ranges) {
    let value = controls.describe.value;
    for (const [start, end] of [...ranges].sort((a, b) => b[0] - a[0])) value = value.slice(0, start) + value.slice(end);
    controls.describe.value = value.replace(/\s+/g, ' ').trim(); run();
  }
  let environmentCache, fetchJob = null;
  // Access, Starters, Ideas, Support and Synergy lists: a middle click (the wheel) on a result takes that card out of this
  // list until ↺ brings it back or the page reloads (user, 2026-11-15: "easily remove extra cards").
  const removedResults = new Map(); let removedButton = null;
  document.addEventListener('mousedown', event => {
    if (event.button !== 1 || !active || window.currentLabel !== 'deck_constructor' || !controls.fetches?.value || !reverseOf(controls.fetches.value)) return;
    const node = event.target?.closest?.('#deck_constructor .search_card[data-dblite-result]');
    const index = node ? (window.search_arr || []).findIndex(card => card?.[0] === node) : -1, card = index >= 0 ? window.allCards?.[index] : null;
    if (!card?.id) return;
    // No autoscroll, no DuelingBook press.
    event.preventDefault(); event.stopImmediatePropagation();
    const key = controls.fetches.value, set = removedResults.get(key) || new Set();
    set.add(String(card.id)); removedResults.set(key, set);
    // The same page stays (render keeps it within the pages left).
    const keep = page; run();
    if (keep > 1 && results.length) { page = keep; render(); }
  }, true);
  function run(keepPage, showEarly = false) {
    clearTimeout(debounce); debounce = null;
    if (!active || window.currentLabel !== 'deck_constructor') return;
    requestStarters(); syncFetch(); syncLab();
    if (!fetchReady(showEarly)) return;
    environmentCache = environment(); search(keepPage === true); recordQuery(); renderHistory();
  }
  // An Access, Starters or Ideas search runs now when its ranks are worked out, or fit in the first slice; else the
  // results are cleared, the pager says "Searching… n%", and run() comes again once the slices end (startFetchJob).
  // Another search meanwhile stops them; the same one (a filter typed) waits for them.
  function fetchReady(showEarly) {
    const reverse = reverseOf(controls.fetches?.value), target = FETCH_MODES.includes(reverse?.mode) ? catalogCard(reverse.id) : null;
    // A description's matches first (describeTask), then a reverse search's ranks; each kept like Access's.
    const raw = controls.describe?.value.trim() || '', rankKey = 'describe:' + raw;
    const cached = raw && cachedRanks(rankKey), usePlayerIndex = !!playerIndex();
    const describing = !!raw && (!cached || !showEarly && cached.pendingPlayer && usePlayerIndex);
    const key = describing ? rankKey : target && fetchKey(reverse.mode, target);
    if (fetchJob && (fetchJob.key !== key || fetchJob.stopped)) { fetchJob.cancel(); fetchJob = null; }
    if (!key || !describing && cachedRanks(key) || window.Cards.length < FETCH_SLICED_FROM) return true;
    if (fetchJob) return false;
    const refresh = describing && !!cached && query?.describe.trim() === raw;
    let finished = false;
    const job = startFetchJob(reverse?.mode, target, key, {
      task: describing ? describeTask(raw, usePlayerIndex) : null,
      valid: () => active && window.currentLabel === 'deck_constructor',
      progress: running => { if (!refresh && fetchJob === running) setSearchStatus(searchingText()); },
      done: ended => {
        finished = true;
        if (fetchJob !== ended) return;
        fetchJob = null;
        run(refresh, describing && !usePlayerIndex);
        if (ended.page > 1) { page = ended.page; render(); }
        if (describing && !usePlayerIndex && playerIndex()) setTimeout(refreshDescribe, 0);
      },
      // The catalog changed under it: search again.
      stopped: ended => { if (fetchJob === ended) { fetchJob = null; run(); } }
    });
    if (finished || job.stopped) return finished;
    if (refresh) { fetchJob = job; job.refresh = true; return false; }
    // Meanwhile no result, and no step or need of the last search in the overview.
    fetchJob = job; results = []; environmentCache = undefined; page = 1; render();
    return false;
  }
  const searchingText = () => `Searching… ${Math.floor(100 * fetchJob.state.done / fetchJob.state.total)}%`;
  // Keep the pager's space while a sliced search replaces the result count with its progress.
  function setSearchStatus(count, pages = '') {
    const { countLabel, pageSeparator, pageLabel } = controls;
    if (countLabel.textContent !== count) {
      countLabel.textContent = count;
      if (pages) countLabel.removeAttribute('title'); else countLabel.title = count;
    }
    const separator = pages ? ' · ' : '';
    if (pageSeparator.textContent !== separator) pageSeparator.textContent = separator;
    if (pageLabel.textContent !== pages) pageLabel.textContent = pages;
  }
  const autoColumns = width => Math.max(4, Math.floor((width + 2) / 54));
  // Result card sizes: rows that fit the result area; columns are derived from width.
  // Huge and Giant suit phones, where the scaled stage makes even Very big cards small.
  const SIZE_NAMES = [['xs', 'Very small'], ['s', 'Small'], ['m', 'Medium'], ['l', 'Big'], ['xl', 'Very big'], ['xxl', 'Huge'], ['max', 'Giant']];
  const APP_ROWS = { xs: 13, s: 11, m: 9, l: 7, xl: 5, xxl: 4, max: 2 };
  const SIZE_ROWS = { xs: 7, s: 6, m: 5, l: 4, xl: 3, xxl: 2, max: 1 };
  // Resizable search panel. The panel's right edge stays where the native/adaptive layout
  // puts it; the splitter on its left edge moves the boundary with the deck area, so the
  // panel overlaps the deck instead of moving any native constructor node.
  const WIDTH_KEY = 'dbetter-search-width', MIN_WIDTH = 216, PANEL_LEFT = 798.5, MIN_PANEL_LEFT = 400;
  let searchWidth = null, resizer;
  try { const saved = localStorage.getItem(WIDTH_KEY); if (saved !== null && Number.isFinite(Number(saved)) && saved.trim() !== '') searchWidth = Number(saved); } catch {}
  const baseWidth = () => window.DBLiteLayout?.constructorWidth || MIN_WIDTH;
  const stageScale = () => Number(window.contentScale) > 0 ? Number(window.contentScale) : 1;
  // The deck area (main, side and extra) shrinks together by one scale around the deck's top-left;
  // DuelingBook's drop tests use on-screen rectangles, so scaled drops still land correctly.
  // The card overview widens into the same room from the left (overviewExtra), and the deck moves right by as much.
  const DECK_LEFT = 206, DECK_TOP = 4, DECK_RIGHT = 794, MIN_DECK_SCALE = 0.55, DECK_ROOM = (DECK_RIGHT - DECK_LEFT) * (1 - MIN_DECK_SCALE);
  function widthLimits() {
    const base = baseWidth();
    // Narrowing the search would not give the deck more room, so the panel only widens.
    return { min: base, max: Math.floor(base + DECK_ROOM - overviewExtra()) };
  }
  function deckScale(width) { return Math.max(MIN_DECK_SCALE, 1 - (Math.max(0, width - baseWidth()) + overviewExtra()) / (DECK_RIGHT - DECK_LEFT)); }
  function applyDeckScale(width) {
    const shift = overviewExtra(), scale = searchWidth === null && !shift ? 1 : deckScale(width);
    for (const id of ['deck_bg', 'side_bg', 'extra_bg']) {
      const node = document.getElementById(id) || document.querySelector('#deck_constructor .' + id);
      if (!node) continue;
      if (scale === 1 && !shift) { node.style.removeProperty('transform'); node.style.removeProperty('transform-origin'); }
      else { node.style.setProperty('transform', `${shift ? `translate(${shift}px,0) ` : ''}scale(${scale})`, 'important'); const box = getComputedStyle(node); node.style.setProperty('transform-origin', `${DECK_LEFT - (parseFloat(box.left) || DECK_LEFT)}px ${DECK_TOP - (parseFloat(box.top) || DECK_TOP)}px`, 'important'); }
    }
  }
  // Card overview sizes (user, 2026-10-30: with the Ideas lines under it, the card text got hard to read): the
  // overview widens into the deck's room, the picture can shrink so the text box gets its height, and the text can
  // grow. Saved on this device, like the search width. DuelingBook's nodes stay where they are; a stylesheet moves
  // the text box, and the picture shrinks with the CSS scale and translate properties, which add to its own transform.
  // Nothing is measured on screen while sizing: a class change on the constructor restyles all its cards, which
  // took up to 1.4 s a step with Ideas results shown (live, 2026-10-30).
  const OVERVIEW_KEY = 'dbetter-overview-size', OVERVIEW_DEFAULT = Object.freeze({ width: 0, picture: 100, text: 100 });
  const OVERVIEW_RANGE = { picture: [40, 100], text: [80, 160] }, OVERVIEW_PICTURE = { left: 3, top: 7, width: 199, height: 291 };
  let overviewSize = { ...OVERVIEW_DEFAULT }, overviewStyle = null, overviewKey = '', overviewNative = null, overviewPending = false;
  try {
    const saved = JSON.parse(localStorage.getItem(OVERVIEW_KEY) || 'null');
    for (const key of Object.keys(OVERVIEW_DEFAULT)) if (Number.isFinite(saved?.[key])) overviewSize[key] = saved[key];
  } catch {}
  const overviewExtra = () => Math.max(0, Math.min(DECK_ROOM, overviewSize.width)), searchExtra = () => Math.max(0, currentWidth() - baseWidth());
  const overviewSized = () => Object.keys(OVERVIEW_DEFAULT).some(key => overviewSize[key] !== OVERVIEW_DEFAULT[key]);
  // The picture's box (stage px) from its own styles: DuelingBook scales an 813 x 1185 card front with an inline transform.
  function pictureBox(picture) {
    const style = picture && getComputedStyle(picture), transform = style?.transform || '';
    const [a, d] = (transform.match(/^matrix\(([^,]+),[^,]+,[^,]+,([^,]+),/) || transform.match(/^scale\(([^,)]+)(?:,([^)]+))?\)/) || []).slice(1).map((value, i, all) => Number(value ?? all[0]));
    if (!a || !d) return null;
    const [ox = 0, oy = 0] = (style.transformOrigin || '').split(' ').map(value => parseFloat(value) || 0), left = parseFloat(style.left) || 0, top = parseFloat(style.top) || 0;
    return { left: left + ox * (1 - a), top: top + oy * (1 - d), width: (parseFloat(style.width) || 813) * a, height: (parseFloat(style.height) || 1185) * d, layoutLeft: left, ox, oy, a, d };
  }
  function applyOverview(force = false) {
    // This runs on every tick: with the default sizes, or nothing changed, it reads no layout.
    const sized = overviewSized();
    if (!force && !sized && overviewKey === 'off' && overviewStyle?.isConnected) return;
    const root = document.getElementById('deck_constructor'), text = document.getElementById('preview_txt'), picture = root?.querySelector('#preview');
    // DuelingBook shows and hides the text box and the picture with inline display; only their place and size count.
    const solo = !!root?.classList.contains('dblite-solo-ready'), place = text ? ['left', 'top', 'width', 'height'].map(side => text.style[side]).join() : '';
    const key = sized ? JSON.stringify([overviewSize, solo, place, picture?.style.transform || '']) : 'off';
    // A hidden picture (no card shown yet since the page loaded) may have no computed transform: placed once it shows.
    if (!force && key === overviewKey && overviewStyle?.isConnected && !(overviewPending && picture?.getClientRects().length)) return;
    overviewKey = key;
    if (!overviewStyle) { overviewStyle = element('style'); overviewStyle.id = 'dblite-overview-size'; }
    if (!overviewStyle.isConnected) document.head.append(overviewStyle);
    if (!root || !text || !sized) { root?.classList.toggle('dblite-overview-sized', false); overviewStyle.textContent = ''; return; }
    // DuelingBook's own text box (stage px), read with the sizes off: once, and again when its place or size changes.
    if (overviewNative?.text !== text || overviewNative.solo !== solo || overviewNative.place !== place) {
      root.classList.toggle('dblite-overview-sized', false);
      const box = getComputedStyle(text);
      overviewNative = { text, solo, place, left: parseFloat(box.left) || 3, top: parseFloat(box.top) || 300, width: parseFloat(box.width) || 175, height: parseFloat(box.height) || 152, font: parseFloat(box.fontSize) || 12 };
    }
    const native = overviewNative, art = pictureBox(picture), extra = overviewExtra(), shrink = overviewSize.picture / 100;
    overviewPending = !!picture && !art;
    const freed = (art || OVERVIEW_PICTURE).height * (1 - shrink);
    let css = `html #deck_constructor.dblite-overview-sized #preview_txt{left:${native.left}px!important;top:${native.top - freed}px!important;width:${native.width + extra}px!important;max-width:none!important;height:${native.height + freed}px!important;max-height:none!important;font-size:${native.font * overviewSize.text / 100}px!important}`;
    if (art) {
      // Centred at the top of the wider column: with the scale property around the same origin, the top-left corner stays put once moved by (dx, dy).
      const left = art.left + (art.width + extra - art.width * shrink) / 2, dx = left - art.layoutLeft - art.ox * (1 - shrink * art.a), dy = art.oy * art.d * (shrink - 1);
      css += `html #deck_constructor.dblite-overview-sized #preview{scale:${shrink}!important;translate:${dx}px ${dy}px!important}`;
    }
    overviewStyle.textContent = css;
    root.classList.toggle('dblite-overview-sized', true);
  }
  function setOverviewSize(key, value) {
    if (key === 'width') value = Math.max(0, Math.min(DECK_ROOM - searchExtra(), value));
    else value = Math.max(OVERVIEW_RANGE[key][0], Math.min(OVERVIEW_RANGE[key][1], value));
    overviewSize = { ...overviewSize, [key]: Math.round(value) };
    try { if (overviewSized()) localStorage.setItem(OVERVIEW_KEY, JSON.stringify(overviewSize)); else localStorage.removeItem(OVERVIEW_KEY); } catch {}
    applyOverview(true);
    // A wider overview can narrow a widened search, whose results then lay out again.
    if (key === 'width' && active && wasConstructor) render(); else if (ui) applyWidth(); else applyDeckScale(currentWidth());
  }
  function currentWidth() {
    if (searchWidth === null) return baseWidth();
    const { min, max } = widthLimits(); return Math.min(max, Math.max(min, searchWidth));
  }
  function applyWidth() {
    if (!ui) return;
    const root = document.getElementById('deck_constructor'), width = currentWidth(), { min, max } = widthLimits();
    if (searchWidth === null) { ui.style.removeProperty('width'); ui.style.removeProperty('left'); }
    else { ui.style.setProperty('width', width + 5 + 'px', 'important'); ui.style.setProperty('left', PANEL_LEFT + baseWidth() - width + 'px', 'important'); }
    applyDeckScale(width); applyOverview();
    root?.classList.toggle('dblite-search-resized', searchWidth !== null);
    syncResultBackground();
    if (resizer) { resizer.setAttribute('aria-valuemin', String(min)); resizer.setAttribute('aria-valuemax', String(max)); resizer.setAttribute('aria-valuenow', String(Math.round(width))); }
  }
  // Grey box behind the results grid: from the panel's bottom to the stage bottom, as wide as the panel.
  // (DuelingBook's own .search_bg sits inside the hidden native search, so it cannot be used.)
  // Down to the bottom of DuelingBook's own results box (#search: top 4, height 630.5).
  const NATIVE_RESULTS_BOTTOM = 634.5;
  let resultBackground = null;
  function syncResultBackground() {
    const root = document.getElementById('deck_constructor');
    if (!root || !ui || !active || ui.hidden) { resultBackground?.remove(); return; }
    if (!resultBackground) resultBackground = element('div', '', 'dblite-results-bg');
    const cards = root.querySelector(':scope > .cards');
    if (resultBackground.parentNode !== root || cards && resultBackground.nextSibling !== cards) root.insertBefore(resultBackground, cards || null);
    const panel = getComputedStyle(ui), top = (parseFloat(panel.top) || 4) + (parseFloat(panel.height) || 300);
    for (const [key, value] of [['position', 'absolute'], ['left', panel.left], ['width', panel.width], ['top', top - 1 + 'px'],
      ['height', Math.max(0, NATIVE_RESULTS_BOTTOM - top) + 'px'], ['background', panel.backgroundColor], ['border', panel.border],
      ['border-radius', `0 0 ${panel.borderBottomRightRadius} ${panel.borderBottomLeftRadius}`], ['box-sizing', 'border-box'], ['pointer-events', 'none']])
      resultBackground.style.setProperty(key, value, 'important');
  }
  function setSearchWidth(width, persist) {
    const { min, max } = widthLimits();
    const next = width === null ? null : Math.round(Math.min(max, Math.max(min, width)));
    const changed = next !== searchWidth;
    searchWidth = next;
    if (persist) try { if (searchWidth === null) localStorage.removeItem(WIDTH_KEY); else localStorage.setItem(WIDTH_KEY, String(searchWidth)); } catch {}
    if (changed) { if (active && wasConstructor) render(); else applyWidth(); }
  }
  function buildResizer() {
    const handle = resizer = element('div', '', 'dblite-search-resizer');
    // Right edge of the panel; inline so it works before the stylesheet updates.
    for (const [key, value] of [['position', 'absolute'], ['left', '-5px'], ['right', 'auto'], ['top', '8px'], ['bottom', '8px'], ['width', '8px'], ['cursor', 'ew-resize'], ['z-index', '10']]) handle.style.setProperty(key, value, 'important');
    handle.tabIndex = 0; handle.setAttribute('role', 'separator'); handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize card search'); handle.title = 'Drag to resize the card search · double-click to reset';
    let drag = null;
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      drag = { x: event.clientX, width: currentWidth(), id: event.pointerId };
      try { handle.setPointerCapture(event.pointerId); } catch {}
      handle.classList.toggle('dblite-resizing', true);
    });
    let frame = null;
    const dragWidth = x => drag.width - (x - drag.x) / stageScale();
    handle.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      drag.last = event.clientX;
      if (frame === null && !document.hidden) frame = requestAnimationFrame(() => {
        frame = null;
        if (drag && !document.hidden && window.currentLabel === 'deck_constructor') setSearchWidth(dragWidth(drag.last), false);
      });
    });
    const finish = event => {
      if (!drag || drag.id !== event.pointerId) return;
      if (frame !== null) { cancelAnimationFrame(frame); frame = null; }
      const { id, x, last } = drag;
      const finalX = event.type === 'pointerup' && (last !== undefined || event.clientX !== x) ? event.clientX : last;
      if (!document.hidden && window.currentLabel === 'deck_constructor') {
        if (finalX !== undefined) setSearchWidth(dragWidth(finalX), true);
        else if (searchWidth !== null) setSearchWidth(searchWidth, true);
      }
      drag = null; handle.classList.toggle('dblite-resizing', false);
      try { handle.releasePointerCapture(id); } catch {}
    };
    handle.addEventListener('pointerup', finish); handle.addEventListener('pointercancel', finish); handle.addEventListener('lostpointercapture', finish);
    for (const type of ['mousedown', 'click']) handle.addEventListener(type, event => event.stopPropagation());
    handle.addEventListener('dblclick', event => { event.preventDefault(); event.stopPropagation(); setSearchWidth(null, true); });
    handle.addEventListener('keydown', event => {
      const step = event.shiftKey ? 50 : 10, { min, max } = widthLimits();
      // The handle is the panel's left edge: Left widens (and shrinks the deck), Right narrows.
      const next = { ArrowLeft: currentWidth() + step, ArrowRight: currentWidth() - step, Home: min, End: max }[event.key];
      if (next === undefined && event.key !== 'Enter') return;
      event.preventDefault(); event.stopPropagation();
      setSearchWidth(event.key === 'Enter' ? null : next, true);
    });
    return handle;
  }
  let renderJob = 0;
  // DuelingBook measures a card's texts again and again while it draws it, and each measure had the browser look at the whole
  // page (about 6 ms a card). A card is drawn out of the page instead (0.4 ms), the cards go in together, and their texts are
  // fitted together, by DuelingBook's own steps: one measure for all of them per step. A card's fit is kept for its next time.
  const FIT_LINES = '.name_txt,.name2_txt,.type_txt,.points_txt', textFits = new Map();
  const fitKey = node => [node.className, node.textContent, node.style.height, node.style.fontStyle].join('|');
  function fitTexts(cards) {
    const lines = [], blocks = [];
    for (const card of cards) {
      for (const node of card.querySelectorAll(FIT_LINES)) if (node.textContent && node.style.display !== 'none') lines.push(node);
      const text = card.querySelector('.effect_txt'); if (text?.textContent && text.style.display !== 'none') blocks.push(text);
    }
    const keep = (node, key) => { if (textFits.size > 6000) textFits.clear(); textFits.set(key, { fontSize: node.style.fontSize, lineHeight: node.style.lineHeight, width: node.style.width, transform: node.style.transform, transformOrigin: node.style.transformOrigin }); };
    const known = (node, key) => { const fit = textFits.get(key); if (fit) Object.assign(node.style, fit); return !!fit; };
    // One line: squeezed to its width.
    const newLines = lines.map(node => [node, fitKey(node)]).filter(([node, key]) => !known(node, key)).map(([node, key]) => [node, key, node.clientWidth, node.scrollWidth]);
    for (const [node, key, width, full] of newLines) {
      if (!width) continue;
      if (full > width) { node.style.transform = `scaleX(${width / full})`; node.style.transformOrigin = 'top left'; }
      keep(node, key);
    }
    // The effect: smaller and smaller until it fits (setCardText's sizes).
    const fresh = blocks.map(node => [node, fitKey(node)]).filter(([node, key]) => !known(node, key));
    const over = list => { const sizes = list.map(([node]) => node.scrollHeight > node.clientHeight); return list.filter((item, n) => sizes[n]); };
    const step = (list, style) => { for (const [node] of list) Object.assign(node.style, typeof style === 'function' ? style(node) : style); return over(list); };
    const measured = fresh.filter(([node]) => node.clientHeight);
    let left = over(measured);
    const first = left; left = step(left, { fontSize: '24px', lineHeight: '1.04' });
    left = step(left, { width: '697px', transform: 'matrix(0.98, 0, 0, 1, 0, 0)' });
    left = step(left, { fontSize: '21px', width: '680px', lineHeight: '1', transform: '' });
    left = step(left, { fontSize: '19px' }); left = step(left, { fontSize: '16.5px' });
    for (let n = 0; left.length && n < 14; n++) left = step(left, node => ({ fontSize: `${parseInt(node.style.fontSize) - 1}px` }));
    for (const [node, key] of measured) keep(node, key);
    return first.length;
  }
  function render() {
    if (!active) return;
    applyWidth();
    const available = currentWidth(), shift = baseWidth() - available;
    // Spellspeed's own screens (app.js): a short search panel, so the results start higher and get more rows.
    const partial = !fetchJob && deckRequest?.done && !deckRequest.failed && deckRequest.result.partial;
    const appGridTop = window.DBLiteAppDeck?.gridTop?.();
    const gridTop = appGridTop || 310, gridHeight = 608 - gridTop - (partial ? 22 : 0);
    // Spellspeed's own screen: many cards at once (user, 2026-11-25: "5x5 should be very big already"); fewer rows only while the panel is tall.
    // A card stays at least 30 window px wide.
    const rows = appGridTop ? Math.max(1, Math.min(Math.round((APP_ROWS[gridSize] || 9) * Math.min(1, gridHeight / 480)), Math.floor((gridHeight + 4) / (30 * 1185 / 813 / stageScale() + 4)))) : SIZE_ROWS[gridSize] || 5;
    const rowGap = 4, fitWidth = (gridHeight - (rows - 1) * rowGap) / rows * 813 / 1185;
    // The chosen size sets the rows; a wider search panel adds columns so the grid fills it.
    const columns = Math.max(1, Math.floor((available + 2) / (fitWidth + 2)));
    const size = columns * rows, pages = Math.ceil(results.length / size);
    page = Math.min(Math.max(page, 1), Math.max(pages, 1));
    const cards = results.slice((page - 1) * size, page * size), parent = document.querySelector('#deck_constructor > .cards');
    if (!parent) return;
    const width = Math.min((available - (columns - 1) * 2) / columns, fitWidth);
    const height = width * 1185 / 813, left = 801 + shift + (available - (columns * width + (columns - 1) * 2)) / 2;
    window.search_arr ||= [];
    // Original factory retains preview, drag/drop, favorites and card metadata.
    // Spellspeed's own screens: drawn over a few frames, so typing and clicking are not held up (a newer render takes over).
    const job = ++renderJob, slices = !!appGridTop, count = Math.max(window.search_arr.length, cards.length);
    const draw = from => { if (job !== renderJob || !active) return; const start = performance.now(), done = document.createDocumentFragment(), drawn = []; const put = () => { parent.append(done); if (drawn.length) fitTexts(drawn); }; for (let i = from; i < count; i++) {
      const existing = window.search_arr[i];
      if (!cards[i]) { existing?.detach(); continue; }
      if (slices && i > from && drawn.length >= 14) {
        // What is still to come must not show (or take a click for) the card it had before.
        for (let j = i; j < count; j++) window.search_arr[j]?.[0]?.style.setProperty('display', 'none');
        put(); requestAnimationFrame(() => draw(i)); return;
      }
      const card = existing || (window.search_arr[i] = new window.SearchCard(i));
      card[0].style.display = 'block';
      const ocg = !!document.querySelector('#deck_constructor .ocg_limit_rb')?.checked;
      const renderKey = JSON.stringify([cards[i], ocg, window.banlists.val(), !!window.ShowingPoints]);
      if (card[0].dbliteSearchKey !== renderKey) {
        if (card[0].parentNode) card[0].remove();
        card.initializeAndLimit(cards[i], ocg); drawn.push(card[0]);
        card[0].dbliteSearchKey = renderKey;
      }
      // Native CardFront uses a top-left transform origin in constructor coordinates.
      card.css({ left: left + i % columns * (width + 2), top: gridTop + Math.floor(i / columns) * (height + rowGap),
        transform: `scale(${width / 813})` });
      const how = environmentCache?.fetchMode === 'starters' && environmentCache.starterHow.get(cards[i]);
      if (how) {
        const depth = how.lines?.[0].depth || (how.move === 'direct' ? 1 : 2);
        card[0].style.setProperty('--dblite-step-font', Math.min(170, 8 * 813 / width) + 'px');
        card[0].dataset.starterDepth = depth + (depth === 1 ? ' step' : ' steps');
      } else delete card[0].dataset.starterDepth;
      card[0].dataset.dbliteResult = '1';
      if (card[0].parentNode !== parent) done.append(card[0]);
    } put(); };
    draw(0);
    window.allCards = cards; window.totalCardsSearched = results.length; window.pageNumber = page;
    // Only a search's dim (DuelingBook's searchCards sets awaiting_cards with it). A deck load raises the same dim:
    // hiding it on entering the constructor left the deck list usable ~0.4 s before the load's answer (audit, 2026-11-15).
    // (Not `searching`: DuelingBook's updateCard() sets it and only resend() clears it.)
    const searchDim = !!window.awaiting_cards;
    window.awaiting_cards = false; window.searching = false; if (searchDim) window.hideDim?.();
    // The count and the page apart (the same text), so a look can lay the arrows right beside the page (user, 2026-11-27).
    if (fetchJob && !fetchJob.refresh) setSearchStatus(searchingText());
    else if (deckRequest?.failed) setSearchStatus('Deck Starters unavailable');
    else setSearchStatus(`${results.length} ${results.length === 1 ? 'card' : 'cards'}`, `${pages ? page : 0} / ${pages}`);
    controls.starterTimeout?.remove();
    if (partial && page >= pages) {
      const note = controls.starterTimeout ||= element('small', '', 'dblite-starter-timeout');
      note.textContent = `Searched up to ${deckRequest.result.completedDepth} steps; deeper took too long.`;
      Object.assign(note.style, { left: (801 + shift) + 'px', width: available + 'px', top: (gridTop + Math.ceil(cards.length / columns) * (height + rowGap)) + 'px' });
      parent.append(note);
    }
    controls.previous.disabled = page <= 1; controls.next.disabled = page >= pages;
    document.getElementById('deck_constructor').classList.toggle('dblite-constructor-ready', true);
    // The pages around this one, so turning a page shows its art at once.
    learnImageUrl(cards[0], window.search_arr[0]);
    warmImages([page, page + 1, page - 1, page + 2].filter(n => n >= 1 && n <= pages && n !== page).flatMap(n => results.slice((n - 1) * size, n * size)));
  }
  // Card art is fetched in the background, a few images at a time; DuelingBook serves it cacheable for a
  // year, so the browser (or the Android app's image cache) keeps it. The address is learnt from a shown card.
  let imageTemplate = null, warming = 0;
  const warmed = new Set(), warmQueue = [];
  function learnImageUrl(card, shown) {
    const src = shown?.[0]?.querySelector('img.pic')?.getAttribute('src') || '', id = String(card?.id ?? '');
    if (id && src.includes(`/${id}.`)) imageTemplate = src.replace(`/${id}.`, '/{id}.');
  }
  const imageUrl = card => imageTemplate ? imageTemplate.replace('{id}', encodeURIComponent(card.id)) : `${window.CARD_IMAGES_START || 'https://images.duelingbook.com/low-res/'}${encodeURIComponent(card.id)}.jpg`;
  function warmImages(cards) {
    // The latest pages go first; stale ones beyond 200 images are dropped (and may be fetched again later).
    const fresh = [];
    for (const card of cards) { const url = card?.id != null && window.DBLiteRules?.pageImage(imageUrl(card)); if (url && !warmed.has(url)) { warmed.add(url); fresh.push(url); } }
    warmQueue.unshift(...fresh);
    for (const url of warmQueue.splice(200)) warmed.delete(url);
    while (warming < 4 && warmQueue.length) {
      const image = new Image(); warming++;
      image.onload = image.onerror = () => { warming--; warmImages([]); };
      image.decoding = 'async'; image.src = warmQueue.shift();
    }
  }
  function select(label, entries, key, parent) {
    const wrap = element('label', label), input = element('select'); input.setAttribute('aria-label', label);
    for (const [value, text] of entries) { const option = element('option', text); option.value = value; input.append(option); }
    controls[key] = input; wrap.append(input); parent.append(wrap); return input;
  }
  function multi(label, entries, key, parent) {
    const details = element('details', '', 'dblite-filter'), summary = element('summary'), options = element('div', '', 'dblite-options');
    const name = element('span', label), count = element('span', '', 'dblite-filter-count');
    count.hidden = true; summary.append(name, count);
    // The selection count doubles as a clear button for the whole category.
    count.setAttribute('role', 'button'); count.title = `Clear ${label}`; count.setAttribute('aria-label', `Clear ${label}`);
    count.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      for (const input of multis[key]) if (input.checked) { input.checked = false; delete input.dataset.exclude; input.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    summary.addEventListener('click', () => { for (const sibling of parent.querySelectorAll('details')) if (sibling !== details) sibling.open = false; });
    multis[key] = [];
    // One click includes (✓), a second excludes (✕), a third clears.
    options.title = 'Click: ✓ include · again: ✕ exclude · again: off';
    for (const [value, text] of entries.filter(([value]) => value !== '')) {
      const line = element('label'), input = element('input'); input.type = 'checkbox'; input.value = value;
      input.setAttribute('aria-label', `${label}: ${text}`); line.append(input, element('span', text)); options.append(line); multis[key].push(input);
      input.addEventListener('click', () => {
        if (!input.checked && !input.dataset.exclude) { input.checked = true; input.dataset.exclude = '1'; }
        else if (!input.checked) delete input.dataset.exclude;
      });
      input.addEventListener('change', () => {
        const on = multis[key].filter(n => n.checked), excluded = !!input.dataset.exclude;
        line.classList.toggle('dblite-excluded', excluded); input.setAttribute('aria-label', `${label}: ${excluded ? 'not ' : ''}${text}`);
        count.textContent = String(on.length); count.hidden = !on.length;
        summary.title = on.length ? on.map(n => (n.dataset.exclude ? 'not ' : '') + n.parentElement.textContent).join(', ') : label;
      });
    }
    details.append(summary, options); parent.append(details);
    // The list spans the whole grid, right under its own row (a fixed top put it one row low under the first row and
    // over the third row's buttons: user report, 2026-11-15).
    details.addEventListener('toggle', () => { if (details.open) options.style.top = details.offsetTop + details.offsetHeight + 2 + 'px'; });
  }
  function range(label, key, parent) {
    const wrap = element('label', '', 'dblite-range'), inputs = []; wrap.append(element('span', label, 'dblite-range-title'));
    for (const bound of ['minimum', 'maximum']) {
      const input = element('input'); input.type = 'text'; input.inputMode = 'numeric'; input.placeholder = bound === 'minimum' ? 'Min' : 'Max';
      input.setAttribute('aria-label', `${label} ${bound}`); input.maxLength = 6; inputs.push(input); wrap.append(input);
      input.addEventListener('input', () => { input.value = input.value.replace(key === 'atk' || key === 'def' ? /[^0-9?]/g : /[^0-9]/g, ''); });
      input.addEventListener('change', () => { const other = inputs.find(n => n !== input); if (input.value !== '' && other.value === '') other.value = input.value; });
    }
    ranges[key] = inputs; parent.append(wrap);
  }
  function checkbox(label, key, parent) {
    const wrap = element('label'), input = element('input'); input.type = 'checkbox'; controls[key] = input;
    wrap.append(input, document.createTextNode(label)); parent.append(wrap); return input;
  }
  // Polymerization's artwork, from DuelingBook's own card images.
  function labIcon() {
    const icon = element('span', '', 'dblite-lab-icon'), poly = Array.isArray(window.Cards) && window.Cards.find(c => c.name === 'Polymerization' && !c.rush);
    if (poly) icon.style.backgroundImage = `url("${(window.CARD_IMAGES_START || 'https://images.duelingbook.com/low-res/') + encodeURIComponent(poly.id)}.jpg")`; else icon.textContent = '🌀';
    icon.setAttribute('aria-hidden', 'true'); return icon;
  }
  let labMonsters = null;
  function monsterNames() {
    const cards = Array.isArray(window.Cards) ? window.Cards : [];
    if (labMonsters?.cards !== cards || labMonsters.size !== cards.length) {
      const seen = new Map();
      for (const c of cards) if (c.card_type === 'Monster' && c.name && !c.rush && !c.custom && !seen.has(c.name)) seen.set(c.name, c);
      labMonsters = { cards, size: cards.length, list: [...seen.values()].map(c => ({ card: c, key: normalize(c.name) })) };
    }
    return labMonsters.list;
  }
  // The Summon Lab replaces the filters while open; its result is a search like the others.
  function buildLab(fields, more, fetchRow) {
    const labInput = controls.lab = element('input');
    labInput.type = 'hidden';
    if (!SUMMON_LAB_ENABLED) return;
    const labRow = element('div', '', 'dblite-lab-filter');
    const labLabel = element('span', '', 'dblite-fetch-label'), labEdit = element('button', '✎', 'dblite-lab-edit'), labClear = element('button', '×', 'dblite-fetch-clear');
    labEdit.type = labClear.type = 'button'; labEdit.title = 'Change the materials'; labEdit.setAttribute('aria-label', labEdit.title);
    labClear.title = 'Stop the Summon Lab search'; labClear.setAttribute('aria-label', labClear.title);
    labClear.onclick = () => { cancelJob(); labInput.value = ''; run(); };
    labRow.append(labInput, labLabel, labEdit, labClear); labRow.hidden = true; fields.prepend(labRow);
    const lab = element('section', '', 'dblite-lab'); lab.hidden = true; lab.setAttribute('aria-label', 'Summon Lab');
    // The way back sits first, where a Back button is looked for, and names where it goes (user, 2026-11-11: "‹ Filters"
    // at the right end was hard to find). Esc, Search and Clear go back too.
    const head = element('div', '', 'dblite-lab-head'), back = element('button', '‹ Back to search', 'dblite-lab-back'); back.type = 'button';
    back.title = 'Close the Summon Lab and go back to the card search (Esc)';
    head.append(back, labIcon(), element('strong', 'Summon Lab'), element('span', 'Beta', 'dblite-lab-beta'));
    const help = element('p', 'Pick monsters, or describe one with Any: which Fusion, Synchro, Xyz and Link Monsters can they make?', 'dblite-lab-help');
    help.setAttribute('role', 'status');
    const defaultHelp = help.textContent;
    let job = null;
    const cancelJob = () => { if (job && !job.done) { job.cancel(); help.textContent = defaultHelp; } job = null; };
    const incompleteHelp = element('p', '', 'dblite-lab-help');
    incompleteHelp.hidden = true; incompleteHelp.setAttribute('role', 'status'); labRow.after(incompleteHelp);
    const slots = element('div', '', 'dblite-lab-slots'), add = element('button', '＋ Material', 'dblite-lab-add'), mode = element('select', '', 'dblite-lab-mode'), find = element('button', 'Find', 'dblite-lab-find');
    add.type = find.type = 'button'; mode.setAttribute('aria-label', 'Use the materials');
    for (const [value, text] of [['exact', 'Exactly these'], ['includes', 'These + others'], ['deck', 'From my Main Deck']]) { const option = element('option', text); option.value = value; mode.append(option); }
    mode.title = 'Exactly these: the monsters are all the materials. These + others: they are among the materials. From my Main Deck: what the monsters of your Main Deck can make.';
    // From my Main Deck: no materials to pick; the deck is read when Find is pressed.
    const deckMonsters = () => (Array.isArray(window.deck_filled_arr) ? window.deck_filled_arr : []).map(front => catalogCard(front?.data?.('id'))).filter(card => card?.card_type === 'Monster');
    mode.addEventListener('change', () => {
      const deck = mode.value === 'deck';
      slots.hidden = add.hidden = deck;
      help.textContent = deck ? `Which Fusion, Synchro, Xyz and Link Monsters can the ${deckMonsters().length} monsters of your Main Deck make? Each copy is used once.` : defaultHelp;
    });
    const actions = element('div', '', 'dblite-lab-actions'); actions.append(add, mode, find);
    lab.append(head, help, slots, actions);
    fields.after(lab);
    // Lab typing is not a search: keep it from the panel's own input / change / Enter handling.
    for (const type of ['input', 'change']) lab.addEventListener(type, event => { cancelJob(); event.stopPropagation(); });
    lab.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); find.click(); }
      else if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); back.click(); }
    });
    const shown = () => catalogCard(window.preview?.data?.('id'), document.querySelector('#preview .name_txt')?.textContent.trim());
    // Any monster (user, 2026-10-29; docs/summon-lab-design.md): a material described by what is known about it.
    // What is left unset can be anything; the engine reads the description (labItemValue, labGenericLabel).
    const KINDS = ['Normal', 'Effect', 'Ritual', 'Fusion', 'Synchro', 'Xyz', 'Link', 'Pendulum', 'Token'];
    const ATTRIBUTES = ['DARK', 'LIGHT', 'EARTH', 'WATER', 'FIRE', 'WIND', 'DIVINE'];
    const WHERE = [['', 'Anywhere'], ['hand', 'In the hand'], ['field-up', 'Field, face-up'], ['field-down', 'Field, face-down']];
    const monsterTypes = () => [...new Set((window.Cards || []).filter(c => c.card_type === 'Monster' && !c.rush && !c.custom).map(c => c.type).filter(t => t && t !== 'Proxy'))].sort();
    function anyEditor(spec, changed) {
      const editor = element('div', '', 'dblite-lab-any');
      const caption = text => element('span', text, 'dblite-lab-any-label');
      const chips = (label, values, key) => {
        const group = element('div', '', 'dblite-lab-chips'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', label);
        group.append(caption(label));
        for (const value of values) {
          const chip = element('button', value, 'dblite-lab-chip'), on = () => (spec[key] || []).includes(value);
          chip.type = 'button'; chip.setAttribute('aria-pressed', String(on()));
          chip.onclick = () => {
            const list = new Set(spec[key] || []); if (list.has(value)) list.delete(value); else list.add(value);
            if (list.size) spec[key] = [...list]; else delete spec[key];
            chip.setAttribute('aria-pressed', String(on())); changed();
          };
          group.append(chip);
        }
        return group;
      };
      const choice = (label, options, get, set) => {
        const wrap = element('label', '', 'dblite-lab-any-field'), select = element('select');
        for (const [value, text] of options) { const option = element('option', text); option.value = value; select.append(option); }
        select.value = get(); select.onchange = () => { set(select.value); changed(); };
        wrap.append(caption(label), select); return wrap;
      };
      const range = (label, key, min, max) => {
        const wrap = element('div', '', 'dblite-lab-any-field'), low = element('input'), high = element('input');
        for (const [input, i, hint] of [[low, 0, 'from'], [high, 1, 'to']]) {
          input.type = 'number'; input.min = String(min); input.max = String(max); input.placeholder = hint; input.inputMode = 'numeric';
          input.setAttribute('aria-label', `${label} ${hint}`); input.value = spec[key]?.[i] ?? '';
          input.oninput = () => {
            const [from, to] = [low.value, high.value].map(v => v === '' || !Number.isFinite(Number(v)) ? null : Math.max(min, Math.min(max, Math.round(Number(v)))));
            if (from == null && to == null) delete spec[key]; else spec[key] = [from ?? min, to ?? max];
            changed();
          };
        }
        wrap.append(caption(label), low, element('span', '–', 'dblite-lab-any-dash'), high); return wrap;
      };
      const named = element('label', '', 'dblite-lab-any-field'), archetype = element('input');
      archetype.type = 'search'; archetype.placeholder = 'e.g. Dragonmaid'; archetype.value = spec.archetype || '';
      archetype.oninput = () => { const v = archetype.value.trim(); if (v) spec.archetype = v; else delete spec.archetype; changed(); };
      named.append(caption('Archetype'), archetype);
      editor.append(chips('Kind', KINDS, 'kinds'), chips('Attribute', ATTRIBUTES, 'attributes'),
        choice('Tuner', [['', 'Either'], ['yes', 'Tuner'], ['no', 'Not a Tuner']], () => spec.tuner == null ? '' : spec.tuner ? 'yes' : 'no', v => { if (v) spec.tuner = v === 'yes'; else delete spec.tuner; }),
        choice('Type', [['', 'Any'], ...monsterTypes().map(t => [t, t])], () => spec.types?.[0] || '', v => { if (v) spec.types = [v]; else delete spec.types; }),
        range('Level / Rank', 'level', 0, 13), range('Link Rating', 'link', 1, 6), range('ATK', 'atk', 0, 5000), range('DEF', 'def', 0, 5000),
        named, choice('Where', WHERE, () => spec.where || '', v => { if (v) spec.where = v; else delete spec.where; }));
      return editor;
    }
    function slot(card, generic) {
      const box = element('div', '', 'dblite-lab-slot'), row = element('div', '', 'dblite-lab-slot-row'), input = element('input');
      input.type = 'search'; input.placeholder = 'Monster name'; input.setAttribute('aria-label', 'Material');
      const pick = element('button', '◉', 'dblite-lab-pick'), remove = element('button', '×', 'dblite-lab-remove'), list = element('div', '', 'dblite-lab-suggest');
      pick.type = remove.type = 'button'; pick.title = 'Use the card in the card overview'; pick.setAttribute('aria-label', pick.title);
      remove.title = 'Remove this material'; remove.setAttribute('aria-label', remove.title);
      const kind = element('button', 'Card', 'dblite-lab-kind'), summary = element('button', '', 'dblite-lab-any-summary');
      kind.type = summary.type = 'button'; kind.title = 'A named card, or Any: a monster described by what you know about it'; summary.hidden = true;
      let spec = null, editor = null;
      const describe = () => { cancelJob(); box.dataset.spec = JSON.stringify(spec); summary.textContent = labGenericLabel(spec); summary.title = 'Show or hide the description'; };
      const setGeneric = (on, given) => {
        cancelJob();
        box.classList.toggle('dblite-lab-slot-any', on); kind.textContent = on ? 'Any' : 'Card'; kind.setAttribute('aria-pressed', String(on));
        kind.setAttribute('aria-label', on ? 'Any monster: switch to a named card' : 'Named card: switch to any monster');
        editor?.remove(); editor = null; list.replaceChildren();
        if (on) { spec = { ...(given || {}) }; delete box.dataset.id; editor = anyEditor(spec, describe); box.append(editor); describe(); }
        else { spec = null; delete box.dataset.spec; }
        input.hidden = pick.hidden = on; summary.hidden = !on;
      };
      kind.onclick = () => setGeneric(!spec);
      summary.onclick = () => { if (editor) editor.hidden = !editor.hidden; };
      const set = monster => { cancelJob(); input.value = monster.name; box.dataset.id = String(monster.id); list.replaceChildren(); };
      input.addEventListener('input', () => {
        delete box.dataset.id; list.replaceChildren();
        const query = normalize(input.value).trim(); if (query.length < 2) return;
        const matches = monsterNames().filter(item => item.key.includes(query)).sort((a, b) => b.key.startsWith(query) - a.key.startsWith(query) || a.key.length - b.key.length).slice(0, 6);
        for (const { card: monster } of matches) { const option = element('button', monster.name, 'dblite-lab-option'); option.type = 'button'; option.onclick = () => set(monster); list.append(option); }
      });
      pick.onclick = () => { const card = shown(); if (card?.card_type === 'Monster') set(card); else help.textContent = 'Show a monster in the card overview first (hover it).'; };
      remove.onclick = () => { cancelJob(); if (slots.children.length > 1) box.remove(); };
      row.append(kind, input, summary, pick, remove); box.append(row, list); slots.append(box);
      if (generic) setGeneric(true, generic); else if (card) set(card);
      return box;
    }
    add.onclick = () => { cancelJob(); if (slots.children.length < 6) slot().querySelector('input').focus(); };
    find.onclick = () => {
      cancelJob();
      // A typed name that is no monster stops the search with a message instead of dropping out silently (2026-10-29:
      // "Theorealized Medius" typed without a suggestion, and nothing seemed to happen).
      const named = box => box.dataset.id || monsterNames().find(item => item.key === normalize(box.querySelector('input').value).trim())?.card.id;
      const unknown = [...slots.children].filter(box => !box.dataset.spec && box.querySelector('input').value.trim() && !named(box));
      for (const box of slots.children) box.classList.toggle('dblite-lab-slot-missing', unknown.includes(box));
      if (unknown.length) { help.textContent = `No monster named “${unknown[0].querySelector('input').value.trim()}”: pick one from the suggestions, or use ◉.`; return; }
      const deck = mode.value === 'deck';
      const items = deck ? deckMonsters().map(card => String(card.id)) : [...slots.children].map(box => box.dataset.spec ? labItemValue(JSON.parse(box.dataset.spec)) : named(box)).filter(Boolean);
      if (!items.length) { help.textContent = deck ? 'Your Main Deck has no monsters yet.' : 'Pick at least one monster (type a name, ◉ for the card in the overview, or Any to describe one).'; return; }
      const value = `${mode.value}:${items.join(',')}`;
      job = evaluateLab(value, {
        valid: () => active && window.currentLabel === 'deck_constructor' && lab.isConnected && !lab.hidden,
        cancelled: () => { help.textContent = defaultHelp; },
        progress: (checked, total) => { help.textContent = `Checking ${checked.toLocaleString('en-US')} / ${total.toLocaleString('en-US')}\u2026`; },
        complete: () => {
          recordQuery(true); clearSearch(); labInput.value = value; run(); recordQuery(true);
          // The existing synchronous search reads the completed query's cache.
          lab.hidden = true; fields.hidden = false;
        }
      });
    };
    const open = () => {
      cancelJob();
      fields.hidden = true; lab.hidden = false;
      // Two materials by default; the first is the card in the overview.
      if (!slots.children.length) { const card = shown(); slot(card?.card_type === 'Monster' ? card : null); slot(); }
      // Warm the recipe reader while the player chooses materials. This uses the
      // same slices and cancellation as Find, and leaves the help line unchanged.
      job = evaluateLab('', { valid: () => active && window.currentLabel === 'deck_constructor' && lab.isConnected && !lab.hidden });
      // Not on touch screens: the focus opens the keyboard over most of a phone's screen (pre-launch pass, 2026-10-29).
      if (!document.documentElement.classList.contains('dbetter-touch')) slots.querySelector('input:placeholder-shown')?.focus?.();
    };
    back.onclick = () => { cancelJob(); lab.hidden = true; fields.hidden = false; };
    controls.closeLab = () => { if (!lab.hidden) back.click(); };
    labEdit.onclick = open;
    const opener = element('button', '', 'dblite-lab-open'); opener.type = 'button';
    opener.append(labIcon(), document.createTextNode(' Summon Lab'), element('span', 'Beta', 'dblite-lab-beta'));
    opener.title = 'Pick monsters and see which Fusion, Synchro, Xyz and Link Monsters they can make';
    opener.onclick = open;
    more.querySelector('summary').after(opener);
    syncLab = found => {
      const value = labOf(labInput.value);
      const unchecked = value?.notEvaluated?.size || 0;
      incompleteHelp.hidden = !unchecked;
      incompleteHelp.textContent = unchecked ? `${unchecked} monster${unchecked === 1 ? ' was' : 's were'} not evaluated within the search limit. Narrow the Any slots and try again.` : '';
      help.textContent = unchecked ? incompleteHelp.textContent : 'Pick monsters, or describe one with Any: which Fusion, Synchro, Xyz and Link Monsters can they make?';
      labRow.hidden = !value; if (!value) { labLabel.replaceChildren(); return; }
      const counts = found ? ['Fusion', 'Synchro', 'Xyz', 'Link'].map(kind => [kind, found.filter(c => String(c.monster_color).includes(kind)).length]).filter(([, n]) => n) : [];
      const from = value.mode === 'deck' ? `From your Main Deck (${value.materials.length} monsters)` : `${value.mode === 'includes' ? 'With' : 'From'} ${value.materials.map(m => m.name).join(' + ')}`;
      labLabel.replaceChildren(labIcon(), ` ${from}${counts.length ? ' · ' + counts.map(([kind, n]) => `${n} ${kind}`).join(' · ') : ''}`);
      labRow.title = (value.mode === 'deck' ? 'Extra Deck monsters the monsters of your Main Deck can make, each copy used once; the card overview shows which.' : value.mode === 'includes' ? 'Extra Deck monsters that can use these monsters among their materials.' : 'Extra Deck monsters these monsters can make, using exactly them.') + ' Read from each material line; not rules-complete.';
    };
  }
  function build() {
    const root = document.getElementById('deck_constructor'), native = document.getElementById('search');
    if (!root || !native || typeof window.SearchCard !== 'function') return;
    const options = cls => [...native.querySelectorAll('.' + cls + ' option')].map(o => [o.value, o.textContent]);
    ui = element('section', '', 'dblite-builder-search'); ui.id = 'dblite-builder-search'; ui.setAttribute('aria-label', 'Spellspeed card search');
    // The app sizes result cards from this panel's height. Keep a scrollable row for chips
    // and the match selector's space when Describe hides it, even where the controls wrap.
    const searchStyle = element('style');
    searchStyle.textContent = `
      #deck_constructor.sa-deckon #dblite-builder-search .sa-find .sa-fchips { display:flex; height:calc(var(--sa-u)*28); align-content:flex-start }
      #deck_constructor.sa-deckon #dblite-builder-search .sa-find .sa-mode[hidden] { display:block!important; visibility:hidden }
      /* The filter count fits in the button's trailing padding without widening the button. */
      #deck_constructor.sa-deckon #dblite-builder-search .sa-fbtn i { display:flex; justify-content:center; width:0; min-width:0 }
      #deck_constructor.sa-deckon #dblite-builder-search .dblite-pager-count { flex:1 0 calc(var(--sa-u)*104); min-width:0; overflow:hidden; text-overflow:ellipsis }
      #deck_constructor.sa-deckon #dblite-builder-search .dblite-pager-page { width:7ch; white-space:nowrap }
    `;
    const header = element('div', '', 'dblite-builder-heading'), orientation = element('button');
    orientation.type = 'button'; controls.layout = orientation;
    header.append(element('h2', 'Card search')); ui.append(header);
    const historyBack = element('button', '↶', 'dblite-history-back'); historyBack.type = 'button'; historyBack.title = 'Back to the previous search'; historyBack.setAttribute('aria-label', 'Back to the previous search');
    const recent = element('select', '', 'dblite-history-recent'); recent.setAttribute('aria-label', 'Recent searches'); recent.title = 'Recent searches (last 10)';
    historyBack.onclick = goBack;
    recent.onchange = () => { const entry = history[Number(recent.value)]; if (entry) restoreQuery(entry); };
    for (const [node, width] of [[historyBack, '22px'], [recent, '74px']]) for (const [k, v] of [['width', `var(--dblite-recent-w,${width})`], ['height', 'var(--dblite-recent-h,17px)'], ['min-height', 'var(--dblite-recent-h,17px)'], ['padding', '0 2px'], ['font-size', `var(--dblite-recent-f,${node === historyBack ? '12px' : '9px'})`], ['line-height', '15px']]) node.style.setProperty(k, v, 'important');
    header.append(historyBack, recent); historyUI = { back: historyBack, recent };
    const sizes = select('Card size', SIZE_NAMES, 'grid', header);
    header.append(orientation);
    const fields = element('div', '', 'dblite-builder-fields'); ui.append(fields);
    // Describe search: plain words, each part read shown as a chip (× takes its words out). A beta, in More options
    // beside the Summon Lab (user, 2026-11-02): it reads the card texts literally.
    const describeRow = element('div', '', 'dblite-describe'), describeLine = element('div', '', 'dblite-describe-line'), describe = controls.describe = element('input');
    describe.type = 'search'; describe.placeholder = 'Describe it: revive fire monster, level 4 tuner…'; describe.setAttribute('aria-label', 'Describe the cards (beta)');
    describe.title = 'What the card is and what it does, in plain words: "hand trap", "spellcasters that can search", "negate spell", "level 4 or lower tuner", "search Phara", "-fire", "a card that tributes opponent\'s monster", "pops your own card non target", "board wipe", "board breaker", "kaiju", "spot removal", "backrow removal", "non-destruction removal", "monster negate", "summon negate" or "solemn", "GY hate". Words after an effect say what it acts on. Beta: it reads the card texts literally, so meta senses beyond these words are not understood.';
    describe.spellcheck = false; describe.autocomplete = 'off';
    controls.describeChips = element('div', '', 'dblite-describe-chips'); controls.describeChips.setAttribute('aria-live', 'polite');
    describeLine.append(describe, element('span', 'Beta', 'dblite-lab-beta')); describeRow.append(describeLine, controls.describeChips);
    for (const [label, key] of [['Name', 'name'], ['Description', 'effect']]) {
      const row = element('div', '', 'dblite-search-text'), input = element('input'); input.type = 'search'; input.placeholder = label; input.setAttribute('aria-label', label); controls[key] = input; row.append(input);
      const mode = select(label + ' matching', [['exact', 'Exact'], ['all', '* sep']], key + 'Mode', row);
      mode.title = 'Exact: match the complete text. * sep: separate terms with *; every term must match.';
      // Typing * means separate terms: switch to * sep.
      input.addEventListener('input', () => { if (input.value.includes('*') && mode.value !== 'all') mode.value = 'all'; });
      fields.append(row);
    }
    // Reverse search, started from the card overview: Access or Synergy for one card.
    const fetchRow = element('div', '', 'dblite-fetch-filter'), fetchInput = controls.fetches = element('input');
    fetchInput.type = 'hidden';
    const fetchLabel = element('span', '', 'dblite-fetch-label'), fetchClear = element('button', '×', 'dblite-fetch-clear');
    fetchClear.type = 'button'; fetchClear.title = 'Stop the reverse search'; fetchClear.setAttribute('aria-label', 'Stop the reverse search');
    fetchClear.onclick = () => closeReverse();
    const accessGear = element('button', '⚙', 'dblite-access-gear'); accessGear.type = 'button';
    accessGear.title = 'What counts as Access'; accessGear.setAttribute('aria-label', 'What counts as Access'); accessGear.setAttribute('aria-expanded', 'false');
    const accessOptions = element('div', '', 'dblite-access-options'); accessOptions.hidden = true; accessOptions.setAttribute('role', 'group'); accessOptions.setAttribute('aria-label', 'What counts as Access');
    const accessTitle = element('span', 'Access from the Deck:', 'dblite-access-title'); accessOptions.append(accessTitle);
    // Playtest F7 (0.9.4): the choices also change Starters and Ideas; say so where they are made.
    accessOptions.append(element('span', 'Also used by Starters and Ideas.', 'dblite-access-note'));
    accessOptions.dataset.deck = 'main';
    for (const [action, label] of ACCESS_ACTIONS) {
      const line = element('label'), box = element('input'); box.type = 'checkbox'; box.value = action; box.checked = accessActions.main.has(action);
      box.addEventListener('change', event => {
        event.stopPropagation();
        setAccessActions([...accessOptions.querySelectorAll('input:checked')].map(n => n.value), accessOptions.dataset.deck); run();
      });
      line.append(box, document.createTextNode(' ' + label)); accessOptions.append(line);
    }
    accessGear.onclick = () => { accessOptions.hidden = !accessOptions.hidden; accessGear.setAttribute('aria-expanded', String(!accessOptions.hidden)); };
    const stepsControl = element('span', 'Steps: ', 'dblite-starter-steps');
    stepsControl.setAttribute('role', 'group'); stepsControl.setAttribute('aria-label', 'Starter steps');
    for (const depth of [2, 3, 4]) {
      const button = element('button', String(depth)); button.type = 'button';
      button.setAttribute('aria-pressed', String(starterDepth === depth));
      button.onclick = () => {
        starterDepth = depth;
        try { localStorage.setItem(STEP_KEY, String(depth)); } catch {}
        for (const item of stepsControl.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
        run();
      };
      if (depth !== 2) stepsControl.append(' · ');
      stepsControl.append(button);
    }
    fetchRow.append(fetchInput, fetchLabel, stepsControl, accessGear, fetchClear); fetchRow.hidden = true; fields.prepend(fetchRow); fetchRow.after(accessOptions);
    // Hovering the card's name shows it in the card overview.
    fetchLabel.addEventListener('mouseover', event => {
      const reverse = event.target.closest?.('.dblite-fetch-name') && reverseOf(fetchInput.value), target = reverse && reverse.mode !== 'support' && catalogCard(reverse.id);
      if (target && typeof window.previewFront === 'function' && window.jQuery) window.previewFront(window.jQuery('<div>').data({ ...target, effect: target.effect || '', pendulum_effect: target.pendulum_effect || '' }));
    });
    syncFetch = named => {
      const reverse = reverseOf(fetchInput.value), target = reverse && catalogCard(reverse.id), synergy = reverse?.mode === 'synergy';
      // Starters share Access's ⚙ (user, 2026-10-30): each step of a chain counts what Access counts.
      stepsControl.hidden = reverse?.mode !== 'starters';
      fetchRow.hidden = !reverse; accessGear.hidden = !reverse || !['access', 'starters', 'ideas'].includes(reverse.mode); if (accessGear.hidden) accessOptions.hidden = true;
      const gearTitle = ['starters', 'ideas'].includes(reverse?.mode) ? 'What counts as Access: how a Starter gets the card at its last step' : 'What counts as Access';
      accessGear.title = gearTitle; accessGear.setAttribute('aria-label', gearTitle);
      // The ⚙ choices are those of the target's Deck.
      const deck = target && extraDeckMonster(target) ? 'extra' : 'main';
      if (!accessGear.hidden && accessOptions.dataset.deck !== deck) {
        accessOptions.dataset.deck = deck; accessTitle.textContent = deck === 'extra' ? 'Access from the Extra Deck:' : 'Access from the Deck:';
        for (const box of accessOptions.querySelectorAll('input')) box.checked = accessActions[deck].has(box.value);
      }
      const name = element('span', target?.name || 'unknown card', 'dblite-fetch-name');
      const what = { synergy: 'Synergy with', starters: 'Starters for', ideas: 'Ideas for', support: 'Support for', access: 'Access to' }[reverse?.mode];
      if (reverse?.mode === 'support') name.textContent = reverse.id;
      if (reverse) fetchLabel.replaceChildren(`⤺ ${what} “`, name, `”${named ? ` · ${named} ${{ support: 'reach half its monsters or more', starters: 'on their own first', ideas: named === 1 ? 'Starter first' : 'Starters first' }[reverse.mode] || 'by name first'}` : ''}`); else fetchLabel.replaceChildren();
      // Cards taken out of this list with a middle click (user, 2026-11-15): their count, and a way to bring them back.
      const gone = reverse && removedResults.get(fetchInput.value);
      if (!removedButton) {
        removedButton = element('button', '', 'dblite-fetch-removed'); removedButton.type = 'button';
        removedButton.title = 'Show the cards you took out of this list again'; removedButton.setAttribute('aria-label', removedButton.title);
        removedButton.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); removedResults.delete(fetchInput.value); run(); });
      }
      if (removedButton.previousElementSibling !== fetchLabel) fetchLabel.after(removedButton);
      removedButton.hidden = !gone?.size; removedButton.textContent = gone?.size ? `↺ ${gone.size}` : '';
      if (gone?.size) { removedButton.title = `Show the ${gone.size === 1 ? 'card' : `${gone.size} cards`} you took out of this list again (middle click on a result takes it out)`; removedButton.setAttribute('aria-label', removedButton.title); }
      fetchRow.title = ({ synergy: 'Access, plus cards that add, summon, Set or send this card from anywhere, cards that name it or its archetype, and the cards it names or fetches.',
        starters: 'Start with one Main Deck card and an idle opponent. Steps sets the limit inside your deck. Other cards use the two-step catalog search. Sure lines come first. Hover a result to see the line. The Access gear chooses how the last step gets the card.',
        ideas: 'Ideas: every card that gets this card alone or through one of its searchers, also when it needs more than that one card: a cost, a condition, a trigger, a place. Each result says what it needs. The Starters come first, then the cards that get it but need something, then the two-step lines, searchers of any card of its kind included. Extra Deck monsters too (an Xyz that searches it, or searches a card that gets it), with their own Summon as a need. Each step counts what Access counts: ⚙ changes it.',
        support: 'Cards outside the archetype that can search or summon at least a quarter of its monsters (and at least 2), most first.' }[reverse?.mode]
        || 'Cards whose text takes this card out of its Deck: the Extra Deck for Fusion, Synchro, Xyz and Link Monsters, the Main Deck for the rest. ⚙ chooses what counts (search, Special Summon, Set, send to the GY, banish), separately for Extra Deck monsters.') + ' Read from the card texts; not rules-complete. Middle-click (wheel) a result to take it out of this list.';
    };
    const filters = element('div', '', 'dblite-filter-grid'); fields.append(filters);
    for (const [label, cls, key] of [['Card', 'card_cb', 'card_type'], ['Frame', 'card2_cb', 'monster_color'], ['Ability', 'type2_cb', 'ability'], ['Attribute', 'attrib_cb', 'attribute'], ['Limit', 'limit_cb', 'limit']]) multi(label, options(cls), key, filters);
    // Skill characters, Rush-exclusive types and the editor's Proxy placeholder are not monster types. Nor is "Creator God" here
    // (Holactie's alone): DuelingBook's own constructor does not list it among its Types (its cardChangeE list, client of 2026-11-24).
    const types = [...new Set(window.Cards.filter(c => c.card_type === 'Monster' && !c.rush && !c.custom).map(c => c.type).filter(t => t && t !== 'Proxy' && t !== 'Creator God'))].sort();
    multi('Type', types.map(t => [t, t]), 'type', filters);
    multi('Spell/Trap', [['Spell', ['Normal', 'Continuous', 'Equip', 'Quick-Play', 'Field', 'Ritual']],
      ['Trap', ['Normal', 'Continuous', 'Counter']]].flatMap(([kind, properties]) =>
      properties.map(property => [`${kind}:${property}`, `${kind} \u00b7 ${property}`])), 'spell_trap', filters);
    const closeFilters = () => { for (const details of filters.querySelectorAll('details')) details.open = false; };
    document.addEventListener('pointerdown', event => { if (!filters.contains(event.target)) closeFilters(); });
    filters.addEventListener('keydown', event => { if (event.key === 'Escape') { const current = event.target.closest('details'); closeFilters(); current?.querySelector('summary').focus(); event.stopPropagation(); } });
    const stats = element('div', '', 'dblite-stat-grid'); fields.append(stats);
    for (const [label, key] of [['Level / Rank', 'level'], ['ATK', 'atk'], ['DEF', 'def'], ['Scale', 'scale']]) range(label, key, stats);
    const more = element('details', '', 'dblite-builder-more'); more.append(element('summary', 'More options')); fields.append(more);
    buildLab(fields, more, fetchRow);
    (more.querySelector('.dblite-lab-open') || more.querySelector('summary')).after(describeRow);
    const checks = element('div', '', 'dblite-checks'); more.append(checks);
    for (const key of ['pendulum', 'tcg', 'ocg']) checkbox(key === 'pendulum' ? 'Pendulum' : key.toUpperCase(), key, checks);
    const arrows = element('div', '', 'dblite-checks'); arrows.setAttribute('aria-label', 'Link arrows'); more.append(arrows);
    controls.arrows = ['↖', '↑', '↗', '→', '↘', '↓', '↙', '←'].map((label, i) => checkbox(label, 'arrow' + i, arrows));
    // Effect categories (OR within the filter) and ATK/DEF relations (Monsters only).
    const moreGrid = element('div', '', 'dblite-filter-grid dblite-more-grid'); more.append(moreGrid);
    multi('Effect', effectCategoryLabels, 'category', moreGrid);
    const relation = element('div', '', 'dblite-stat-relation'); more.append(relation);
    select('ATK vs DEF', [['', 'ATK vs DEF'], ['eq', 'ATK = DEF'], ['gt', 'ATK > DEF'], ['lt', 'ATK < DEF']], 'statRelation', relation);
    select('Stat expression', [['', 'Expression'], ['sum', 'ATK + DEF'], ['diff', 'ATK − DEF'], ['rdiff', 'DEF − ATK']], 'statExpr', relation);
    select('Expression comparison', [['eq', '='], ['ge', '≥'], ['le', '≤']], 'statCompare', relation);
    const statInput = controls.statValue = element('input'); statInput.type = 'text'; statInput.inputMode = 'numeric'; statInput.placeholder = 'Value'; statInput.maxLength = 6;
    statInput.setAttribute('aria-label', 'Stat expression value'); relation.append(statInput);
    statInput.addEventListener('input', () => { statInput.value = statInput.value.replace(/[^0-9-]/g, '').replace(/(?!^)-/g, ''); });
    relation.title = 'Monsters only. Unknown (?) stats never match; Link Monsters have no DEF.';
    const closeMore = () => { for (const details of moreGrid.querySelectorAll('details')) details.open = false; };
    document.addEventListener('pointerdown', event => { if (!moreGrid.contains(event.target)) closeMore(); });
    moreGrid.addEventListener('keydown', event => { if (event.key === 'Escape') { const current = event.target.closest('details'); closeMore(); current?.querySelector('summary').focus(); event.stopPropagation(); } });
    // Online custom-card search remains native; official/fixed pools use the local catalog.
    select('Pool', options('custom_cb').filter(([v]) => !['1', '2', '3'].includes(v)), 'pool', more);
    const nativeButton = element('button', 'Custom cards / native search'); nativeButton.type = 'button'; nativeButton.onclick = () => { active = false; root.classList.toggle('dblite-constructor', false); root.classList.toggle('dblite-constructor-native', true); ui.hidden = true; controls.return.hidden = false; restoreCards(); }; more.append(nativeButton);
    const points = element('div', '', 'dblite-builder-points'); controls.pointsRow = points; fields.append(points);
    checkbox('Filter Genesys points', 'pointsEnabled', points); range('Points', 'points', points);
    const pointRange = points.querySelector('.dblite-range'); pointRange.hidden = true;
    controls.pointsEnabled.addEventListener('change', () => { pointRange.hidden = !controls.pointsEnabled.checked; if (!pointRange.hidden) pointRange.scrollIntoView?.({ block: 'nearest' }); });
    // Announced points: a preference beside the points filter, not part of a search (not in history, Clear keeps it).
    const announced = element('label', '', 'dblite-genesys-announced'), announcedBox = controls.announced = element('input'); announcedBox.type = 'checkbox'; announcedBox.checked = announcedOn;
    announced.append(announcedBox, document.createTextNode(`+ ${ANNOUNCED_GENESYS.set} (announced)`));
    announced.title = `Konami's points for ${ANNOUNCED_GENESYS.set}, posted ${ANNOUNCED_GENESYS.posted}, before DuelingBook lists them. Counted in the deck's points and the filter, in this browser only: DuelingBook's lobby and duels still use its own list. A card DuelingBook already gives points keeps them.\n`
      + ANNOUNCED_GENESYS.cards.map(([, name, p, how]) => `${name}: ${p}${how === 'unsure' ? ' (which card: not sure)' : ''}`).join('\n');
    announcedBox.addEventListener('change', () => setAnnounced(announcedBox.checked));
    points.insertBefore(announced, pointRange);
    fields.insertBefore(points, more);
    const actions = element('div', '', 'dblite-builder-actions'), submit = element('button', 'Search'), clear = element('button', '⌫ Clear');
    controls.phrase = element('input'); controls.phrase.type = 'hidden'; fields.append(controls.phrase);
    fields.addEventListener('input', event => { if (event.target === controls.name || event.target === controls.effect) controls.phrase.value = ''; });
    submit.type = clear.type = 'button'; clear.title = 'Clear search filters'; clear.setAttribute('aria-label', 'Clear search filters'); submit.onclick = () => { controls.closeLab?.(); run(); };
    // A link's search clears the fields, then searches once: no search of the whole catalog in between (about 50 ms).
    clearSearch = () => resetFields();
    clear.onclick = () => { controls.closeLab?.(); resetFields(); run(); }; actions.append(submit, clear); ui.append(actions);
    const resetFields = () => { controls.phrase.value = ''; controls.nameMode.value = controls.effectMode.value = 'exact'; controls.describe.value = controls.name.value = controls.effect.value = controls.fetches.value = controls.lab.value = ''; for (const inputs of Object.values(multis)) for (const input of inputs) { input.checked = false; delete input.dataset.exclude; input.dispatchEvent(new Event('change')); } for (const inputs of Object.values(ranges)) inputs.forEach(n => n.value = ''); for (const key of ['pendulum', 'tcg', 'ocg', 'pointsEnabled']) controls[key].checked = false; pointRange.hidden = true; controls.arrows.forEach(n => n.checked = false); controls.statRelation.value = controls.statExpr.value = ''; controls.statCompare.value = 'eq'; controls.statValue.value = ''; };
    const pager = element('div', '', 'dblite-builder-pager'); controls.previous = element('button', '‹'); controls.next = element('button', '›'); controls.status = element('output');
    controls.countLabel = element('span', 'Search cards', 'dblite-pager-count');
    controls.pageSeparator = element('span', '', 'dblite-pager-sep');
    controls.pageLabel = element('span', '', 'dblite-pager-page');
    controls.status.append(controls.countLabel, controls.pageSeparator, controls.pageLabel);
    controls.previous.setAttribute('aria-label', 'Previous results'); controls.next.setAttribute('aria-label', 'Next results');
    controls.previous.onclick = () => { page--; render(); }; controls.next.onclick = () => { page++; render(); }; pager.append(controls.previous, controls.status, controls.next); ui.append(pager);
    controls.status.title = 'Scroll down for the next page; scroll up for the previous page';
    let lastWheelAt = -Infinity, lastWheelDirection = 0;
    controls.status.addEventListener('wheel', event => {
      if (!active || event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault(); event.stopPropagation();
      const direction = Math.sign(event.deltaY), now = performance.now();
      // A trackpad's inertial burst should not race through many pages.
      if (direction === lastWheelDirection && now - lastWheelAt < 160) return;
      lastWheelAt = now; lastWheelDirection = direction;
      page += direction; render();
    }, { passive: false });
    const order = select('Order', [['Alpha', 'Alpha'], ['ATK', 'ATK'], ['DEF', 'DEF'], ['LVL', 'LVL'], ['Date', 'Release']], 'order', pager);
    const direction = element('button', '', 'dblite-sort-direction'); direction.type = 'button'; pager.append(direction);
    try {
      const savedOrder = localStorage.getItem('dbetter-search-order');
      if ([...order.options].some(o => o.value === savedOrder)) order.value = savedOrder;
      descending = localStorage.getItem('dbetter-search-descending') === 'true';
    } catch {}
    function labelDirection() {
      direction.textContent = descending ? '↓' : '↑';
      direction.setAttribute('aria-label', `Sort direction: ${descending ? 'Descending' : 'Ascending'}`);
      direction.title = `${descending ? 'Descending' : 'Ascending'} — click to reverse`;
    }
    labelDirection();
    direction.onclick = () => { descending = !descending; try { localStorage.setItem('dbetter-search-descending', String(descending)); } catch {} labelDirection(); run(); };
    order.addEventListener('change', () => { try { localStorage.setItem('dbetter-search-order', order.value); } catch {} });
    // Older saves stored a row count (4-7) or 'auto'; map them to the nearest size.
    try { const saved = localStorage.getItem('dbetter-search-columns'); gridSize = SIZE_ROWS[saved] ? saved : ({ 4: 'l', 5: 'm', 6: 's', 7: 'xs' })[saved] || (document.documentElement.classList.contains('dbetter-phone') ? 'xxl' : 'm'); } catch {}
    orientation.hidden = true; // Size and panel width now decide the grid shape.
    sizes.title = 'Card size: rows follow the size, columns fill the search width';
    sizes.parentElement.style.setProperty('width', '76px', 'important'); // Fits "Very small".
    sizes.value = gridSize; sizes.onchange = () => { gridSize = sizes.value; page = 1; try { localStorage.setItem('dbetter-search-columns', gridSize); } catch {} render(); };
    ui.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT' && !event.isComposing) { event.preventDefault(); run(); }
    });
    const queueSearch = event => {
      if (event.isComposing) return;
      if (event.target === describe) { run(); return; }
      clearTimeout(debounce); debounce = setTimeout(run, 150);
    };
    ui.addEventListener('input', queueSearch);
    ui.addEventListener('compositionend', queueSearch);
    ui.addEventListener('change', event => { if (event.target !== controls.grid && event.target !== recent) run(); });
    ui.append(searchStyle, buildResizer());
    root.append(ui);
    const back = element('button', 'Spellspeed search', 'dblite-native-return'); back.type = 'button'; back.hidden = true;
    back.onclick = () => { active = true; back.hidden = true; ui.hidden = false; root.classList.toggle('dblite-constructor-native', false); root.classList.toggle('dblite-constructor', true); run(); }; root.append(back); controls.return = back;
    document.getElementById('banlists')?.addEventListener('change', () => { if (active && query) run(); });
    active = true; root.classList.toggle('dblite-constructor', true);
  }
  // Stop native document/html Tab handlers from moving focus a second time.
  // Keys typed in DBuddy's panel (another extension; its fields sit in a shadow root, so the checks below cannot see
  // them) are not the constructor's (rules.skipInput, docs/dbuddy-compat.md).
  const otherExtensionKey = event => !!window.DBLiteRules?.skipInput?.(event);
  window.addEventListener('keydown', event => {
    if (otherExtensionKey(event) || window.currentLabel !== 'deck_constructor' || event.key !== 'Tab' || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const nativeName = document.querySelector('#search .name_txt'), nativeEffect = document.querySelector('#search .desc_txt');
    const destination = event.target === controls.name ? controls.effect : event.target === controls.effect ? controls.name :
      event.target === nativeName ? nativeEffect : event.target === nativeEffect ? nativeName : null;
    if (!destination) return;
    // Auto-focus blocker userscripts replace HTMLInputElement.prototype.focus; this is a user key press.
    event.preventDefault(); event.stopImmediatePropagation(); HTMLElement.prototype.focus.call(destination, { preventScroll: true });
    destination.setSelectionRange(destination.value.length, destination.value.length);
  }, true);
  // Left / Right arrows turn the result pages unless a text field or menu has the keyboard.
  window.addEventListener('keydown', event => {
    if (otherExtensionKey(event) || !active || !ui || ui.hidden || window.currentLabel !== 'deck_constructor' || !['ArrowLeft', 'ArrowRight'].includes(event.key) ||
      event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    const target = event.target;
    if (target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="separator"], details[open]')) return;
    const button = event.key === 'ArrowLeft' ? controls.previous : controls.next;
    if (!button || button.disabled) return;
    event.preventDefault(); page += event.key === 'ArrowLeft' ? -1 : 1; render();
  });
  function restoreCards() {
    controls.starterTimeout?.remove();
    resultBackground?.remove();
    document.getElementById('deck_constructor')?.classList.toggle('dblite-constructor-ready', false);
    for (const card of window.search_arr || []) { card?.detach(); if (card?.[0]?.dataset.dbliteResult) { card[0].style.removeProperty('transform'); delete card[0].dataset.dbliteResult; } }
    // Recreate result slots with native coordinates on the next native search.
    window.search_arr = []; window.saved_search = null; window.awaiting_cards = false;
  }
  let gotoHook;
  function navigation() {
    const original = window.goto;
    if (typeof original !== 'function' || original === gotoHook || window.DBLiteRules?.hasHook(original, gotoHook)) return;
    gotoHook = function (...args) {
      if (window.DBETTERRebuilding) return original.apply(this, args);
      if (active && window.currentLabel === 'deck_constructor' && args[0] !== 'deck_constructor') {
        clearTimeout(debounce); restoreCards(); wasConstructor = false;
      }
      const result = original.apply(this, args);
      // Opening the constructor (measured 2026-11-26: Spellspeed's first search drawing took 215-416 ms of the click): the screen and
      // the deal are painted first, Spellspeed's drawing comes just after (DuelingBook's deck is still on its way from the server).
      if (args[0] === 'deck_constructor') {
        try { dealStart(true); } catch { /* DuelingBook's own wait. */ }
        requestAnimationFrame(() => setTimeout(() => { tick(); try { if (!dimShown(document.getElementById('dim'))) dealEnd(); } catch { /* The tick ends it. */ } }, 0));
      }
      return result;
    };
    window.DBLiteRules?.markHook(gotoHook, original); Reflect.set(window, 'goto', gotoHook);
  }
  // Undo in the deck constructor (user, 2026-10-28): the last change to the deck (adding, removing, moving a card
  // between Main, Side and Extra, Clear Deck) can be undone with ↶ under the privacy button, or Ctrl+Z outside
  // text fields. DuelingBook keeps each list as card fronts (deck_filled_arr ...); a snapshot notes them before
  // the first change of a click, drag or key press, so a move (a removal and an addition) is one step. Restoring
  // takes the path of DuelingBook's own Clear Deck → Undo: clearDeck(true), then the fronts added back while
  // loading_deck is set. A change made while DuelingBook loads a deck (opening one, importing, its own Undo)
  // starts over.
  const UNDO_LIMIT = 30;
  const undo = { stack: [], gesture: 0, recorded: -1, restoring: false, deck: null, button: null };
  const deckLists = () => [['deck_filled_arr', 'addCardToMain'], ['side_filled_arr', 'addCardToSide'], ['extra_filled_arr', 'addCardToExtra']];
  const deckKey = () => String(window.deck?.id ?? window.currentDeckId ?? '');
  const deckSignature = () => deckLists().map(([list]) => (window[list] || []).map(card => card.data('id')).join(',')).join('|');
  function deckSnapshot() {
    return { deck: deckKey(), signature: deckSignature(), lists: deckLists().map(([list]) => (window[list] || []).map(card => {
      // What the card is; its front is made again only if the step is undone (62 fronts took 50 ms at every card added).
      const saved = { ...card.data() }; delete saved.uiDraggable; delete saved.object_id; delete saved.clicked;
      return { data: key => key === undefined ? saved : saved[key] };
    })) };
  }
  // Not while DuelingBook waits for the server (save, load) or Solo is launching: the save's answer marks the cards on
  // screen as saved, so an undo during it left a deck shown as saved that the server never got (audit, 2026-11-15).
  const nativeBusy = () => { const dim = document.getElementById('dim'); return !!practicePlan || !!window.callbackAfterSave || !!dim && getComputedStyle(dim).display !== 'none'; };
  function undoReady() {
    return window.currentLabel === 'deck_constructor' && ['newCardFront', 'clearDeck', 'addCardToMain', 'addCardToSide', 'addCardToExtra'].every(name => typeof window[name] === 'function');
  }
  function refreshUndo() {
    if (undo.deck !== deckKey()) { undo.stack.length = 0; undo.deck = deckKey(); }
    if (undo.button) { const none = !undo.stack.length; undo.button.disabled = none; undo.button.title = none ? 'Nothing to undo' : 'Undo the last change to the deck (Ctrl+Z)'; }
  }
  function undoDeck() {
    if (!undoReady() || nativeBusy()) return false;
    refreshUndo();
    // A step that changed nothing (a full deck refusing a card) is skipped.
    let snapshot = undo.stack.pop();
    while (snapshot && snapshot.signature === deckSignature()) snapshot = undo.stack.pop();
    if (!snapshot) { refreshUndo(); return false; }
    undo.restoring = true;
    try {
      window.clearDeck(true);
      window.loading_deck = true;
      deckLists().forEach(([, add], i) => { for (const card of snapshot.lists[i]) { const copy = window.newCardFront(); copy.copyCard(card); window[add](copy); } });
    } finally {
      window.loading_deck = false; undo.restoring = false;
    }
    window.initializeDeckCards?.(); window.countMain?.(); window.countSide?.(); window.countExtra?.(); window.countPoints?.();
    window.setUnsavedChanges?.();
    // DuelingBook's own Clear Deck → Undo must not bring back an older deck afterwards.
    window.tempMainState = []; window.tempSideState = []; window.tempExtraState = [];
    const clear = document.querySelector('#deck_constructor #clear_btn');
    if (clear) window.jQuery ? window.jQuery(clear).val('Clear Deck') : clear.value = 'Clear Deck';
    refreshUndo(); builderDeckChanged(); return true;
  }
  function hookDeckChanges() {
    for (const name of ['addCardToMain', 'addCardToSide', 'addCardToExtra', 'removeCardFromMain', 'removeCardFromSide', 'removeCardFromExtra', 'clearDeck']) {
      const original = window[name];
      if (typeof original !== 'function' || original.dbliteDeckUndo) continue;
      const wrapped = function (...args) {
        if (window.DBETTERRebuilding || undo.restoring) return original.apply(this, args);
        const change = () => {
          const result = original.apply(this, args);
          builderDeckChanged();
          return result;
        };
        if (window.loading_deck || window.currentLabel !== 'deck_constructor') {
          // Loaded, imported or restored by DuelingBook itself: the earlier steps no longer apply.
          if (!undo.restoring && window.currentLabel === 'deck_constructor' && undo.stack.length) { undo.stack.length = 0; refreshUndo(); }
          return change();
        }
        const first = undo.recorded !== undo.gesture, before = first ? deckSnapshot() : null;
        // Opening another deck: DuelingBook switches the deck, then clears it before loading_deck is set. A change to a
        // deck other than the one under the click is that load, not a step (release review, 2026-10-29: an empty deck
        // opened after a full one got the full one back with Undo).
        if (before && before.deck !== undo.gestureDeck) {
          undo.stack.length = 0; undo.deck = before.deck; refreshUndo();
          return change();
        }
        const result = change();
        if (before && before.signature !== deckSignature()) {
          if (before.deck !== undo.deck) undo.stack.length = 0;
          undo.stack.push(before); undo.recorded = undo.gesture; undo.deck = before.deck;
          if (undo.stack.length > UNDO_LIMIT) undo.stack.shift();
          refreshUndo();
        }
        return result;
      };
      window.DBLiteRules?.markHook(wrapped, original); wrapped.dbliteDeckUndo = true; Reflect.set(window, name, wrapped);
    }
  }
  // Each click, drag or key press is one step, whatever number of native changes it makes.
  for (const type of ['pointerdown', 'mousedown', 'keydown', 'dblclick', 'contextmenu', 'drop']) document.addEventListener(type, () => { undo.gesture++; undo.gestureDeck = deckKey(); }, true);
  // Right-click is a deck action here. DuelingBook blocks the browser menu only on its card faces (and for ~5 ms after a
  // card's right press), so a release beside a card opened the browser menu instead (user report, 2026-11-11).
  // Text fields keep the browser menu (paste, spelling).
  document.addEventListener('contextmenu', event => {
    if (window.currentLabel !== 'deck_constructor' || event.dbetterTouch) return;
    const target = event.target;
    if (!target?.closest?.('#deck_constructor') || target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),a[href]')) return;
    event.preventDefault();
  });
  // DuelingBook binds a right press's release on the page and unbinds every one 5 ms after the last: late on a busy page, it took
  // the next press's (a right click that did nothing), or left two (a card added twice). One release handler per press, always.
  let pressed = null;
  function rightPress(type, event) {
    const $ = window.jQuery; if (!$ || typeof window.cardRightClickE !== 'function') return;
    if (type === 'mousedown') { $('html').off('mouseup'); const card = event.target?.closest?.('#deck_constructor :is(.search_card,.deck_card,.side_card,.extra_card)'); pressed = card ? { card, at: Date.now() } : null; return; }
    const press = pressed; pressed = null;
    if (!press || Date.now() - press.at > 600 || !press.card.isConnected || ($._data(document.documentElement, 'events')?.mouseup || []).length) return;
    window.cardRightClickE($.Event('mousedown', { which: 3, button: 2 }), $(press.card));
  }
  // DuelingBook remembers Shift and Ctrl from key presses, which any key release or a press elsewhere upsets: on a right
  // click they are what is held now (user, 2026-11-25: Shift + right-click to the Side Deck only worked at times).
  for (const type of ['mousedown', 'mouseup']) document.addEventListener(type, event => {
    if (event.button !== 2 || window.currentLabel !== 'deck_constructor' || event.dbetterTouch || !event.isTrusted) return;
    try {
      const held = { shiftDown: event.shiftKey, controlDown: event.ctrlKey || event.metaKey };
      for (const key of ['shiftDown', 'controlDown']) if (typeof window[key] === 'boolean' && window[key] !== held[key]) window[key] = held[key];
      rightPress(type, event);
      if (type === 'mouseup') setTimeout(() => { for (const key of ['shiftDown', 'controlDown']) if (held[key] && window[key] === true) window[key] = false; }, 60);
    } catch {}
  }, true);
  // A right press in the few pixels between two cards (search results, Deck, Side, Extra) goes to the nearest card, so it
  // adds or removes that card instead of doing nothing (user report, 2026-11-15: right-clicks still missed sometimes).
  // Reach: 6 px or 12 % of the card's width, half of the widest gap (Deck slots: 14 px at 2560 px wide).
  const RIGHT_SNAP = 6;
  document.addEventListener('mousedown', event => {
    if (event.button !== 2 || window.currentLabel !== 'deck_constructor' || event.dbetterTouch || event.dbliteSnapped) return;
    const target = event.target;
    if (!target?.closest?.('#deck_constructor') || target.closest('.cardfront') ||
      target.closest('input,textarea,select,button,a[href],label,summary,details,[contenteditable]:not([contenteditable="false"]),.dblite-builder-search')) return;
    const x = event.clientX, y = event.clientY;
    let best = null, bestDistance = Infinity;
    for (const card of document.querySelectorAll('#deck_constructor :is(.search_card, .deck_card, .side_card, .extra_card)')) {
      const box = card.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const dx = Math.max(box.left - x, 0, x - box.right), dy = Math.max(box.top - y, 0, y - box.bottom), distance = Math.hypot(dx, dy);
      if (distance <= Math.max(RIGHT_SNAP, box.width * .12) && distance < bestDistance) { best = { card, box }; bestDistance = distance; }
    }
    if (!best) return;
    const { card, box } = best, cx = Math.min(Math.max(x, box.left + 2), box.right - 2), cy = Math.min(Math.max(y, box.top + 2), box.bottom - 2);
    // The card must be the one drawn there (not scrolled out of its row or covered by a panel); otherwise leave the press.
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || !card.contains(hit)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, view: window, button: 2, buttons: event.buttons || 2,
      clientX: cx, clientY: cy, screenX: event.screenX + cx - x, screenY: event.screenY + cy - y,
      ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey });
    press.dbliteSnapped = true; hit.dispatchEvent(press);
  }, true);
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'z' || !undoReady() ||
        window.DBLiteRules?.skipInput?.(event)) return;
    if (event.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    if (undoDeck()) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  // ↶ under the privacy button (locked / unlocked, whichever DuelingBook shows), the same size.
  // Two decks of one name: DuelingBook's server finds decks by name for its deck list, saves and the default deck, so it
  // can list one deck twice, hide the other and save into the wrong one (observed on a test account, 2026-11-15; how a
  // second deck got the name is unknown, the page itself refuses it). Spellspeed cannot fix the server: it says so.
  const nameWarning = { box: null, text: null, key: '', hidden: '' };
  function duplicateDecks(decks = window.decks) {
    const byName = new Map(), byId = new Map();
    for (const deck of Array.isArray(decks) ? decks : []) {
      const name = String(deck?.data ?? '').trim(), id = String(deck?.id ?? '');
      if (name) byName.set(name.toLowerCase(), [...(byName.get(name.toLowerCase()) || []), name]);
      if (id && id !== '0' && id !== 'undefined') byId.set(id, [...(byId.get(id) || []), name]);
    }
    return { names: [...byName.values()].filter(list => list.length > 1).map(list => list[0]),
      shared: [...byId.values()].filter(list => list.length > 1) };
  }
  // DuelingBook's deck names: at most 25 characters (renameDeckE's input, seen live 2026-11-16), compared without case.
  // "Name (2)", or "Name 2" when only that fits, else the name shortened to fit "(2)"; then 3, 4…
  const DECK_NAME_MAX = 25;
  function freeDeckName(name) {
    const taken = new Set((Array.isArray(window.decks) ? window.decks : []).map(deck => String(deck?.data ?? '').trim().toLowerCase()));
    const base = String(name ?? '').trim().replace(/\s*\(\d+\)$/, '') || 'Deck';
    for (let n = 2; n < 1000; n++) {
      const fits = [`${base} (${n})`, `${base} ${n}`].find(candidate => candidate.length <= DECK_NAME_MAX);
      const candidate = fits || base.slice(0, DECK_NAME_MAX - ` (${n})`.length).trimEnd() + ` (${n})`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return base.slice(0, DECK_NAME_MAX);
  }
  // DuelingBook's own Rename Deck box (its checks: a saved deck without unsaved changes, a name not in use), with the
  // free name filled in and selected; the player presses OK, or types another name.
  function renameTwin() {
    if (typeof window.renameDeckE !== 'function') return;
    const name = freeDeckName(window.deck?.data);
    window.renameDeckE();
    const input = document.querySelector('#input .input_txt');
    if (!input || !document.querySelector('#input')?.offsetParent || window.unsavedChanges || !window.deck?.id) return;
    input.value = name; input.focus(); input.select();
  }
  function deckNameWarning(root) {
    if (!root) return;
    const { names, shared } = duplicateDecks();
    // × hides these very entries (ids and names): a third deck of the name, or duplicates that come back, show again.
    const lower = new Set(names.map(n => n.toLowerCase())), sharedIds = new Set(), seenIds = new Set();
    for (const deck of Array.isArray(window.decks) ? window.decks : []) { const id = String(deck?.id ?? ''); if (seenIds.has(id)) sharedIds.add(id); seenIds.add(id); }
    const key = JSON.stringify((Array.isArray(window.decks) ? window.decks : []).filter(d => lower.has(String(d?.data ?? '').trim().toLowerCase()) || sharedIds.has(String(d?.id ?? '')))
      .map(d => `${d?.id}:${d?.data}`));
    if (!names.length && !shared.length) nameWarning.hidden = '';
    const quote = name => `“${name || 'Untitled'}”`;
    // The deck open now is one of them: one click gives it its own name (user, 2026-11-15 ideas: "Rename this copy").
    const openName = String(window.deck?.data ?? '').trim(), openTwin = !!window.deck?.id && !!openName && lower.has(openName.toLowerCase());
    const message = names.length
      ? `${names.length > 1 ? `Several of your decks share a name (${names.map(quote).join(', ')}).` : `Two decks are named ${quote(names[0])}.`} DuelingBook mixes up decks with the same name, and a save can go into the other one. ${openTwin ? 'Export this deck, then give it its own name with Rename this copy.' : 'Export both, give one its own name with Save Deck As, then delete the extra entry.'}`
      : shared.length ? `${shared[0].map(quote).join(' and ')} in your deck list open the same deck: DuelingBook lost track of a deck with the same name. Export it before you save, and reload DuelingBook after renaming.` : '';
    const solo = root.querySelector(':scope > .dblite-solo-launch');
    if (!message || !solo || nameWarning.hidden === key) { if (nameWarning.box) nameWarning.box.hidden = true; return; }
    if (!nameWarning.box) {
      const box = nameWarning.box = element('div', '', 'dblite-deck-name-warning'); box.setAttribute('role', 'alert');
      nameWarning.text = element('span'); const close = element('button', '×'); close.type = 'button';
      close.title = 'Hide until the deck list changes'; close.setAttribute('aria-label', close.title);
      close.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); nameWarning.hidden = nameWarning.key; nameWarning.box.hidden = true; });
      for (const type of ['mousedown', 'contextmenu']) box.addEventListener(type, event => event.stopPropagation());
      // One line by default, so the card text keeps its room; the whole message on hover, or open on a click.
      nameWarning.text.addEventListener('click', event => { event.stopPropagation(); box.classList.toggle('is-open'); });
      const rename = nameWarning.rename = element('button', 'Rename this copy…', 'dblite-deck-name-rename'); rename.type = 'button';
      rename.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); renameTwin(); });
      box.append(element('span', '⚠', 'dblite-deck-name-icon'), nameWarning.text, close, rename);
    }
    const box = nameWarning.box;
    if (box.parentElement !== root) root.append(box);
    if (nameWarning.text.textContent !== message) { nameWarning.text.textContent = message; nameWarning.text.title = message + ' (click to open)'; }
    nameWarning.key = key;
    if (nameWarning.rename.hidden === openTwin) nameWarning.rename.hidden = !openTwin;
    if (openTwin) { const title = `Rename “${openName}” (the deck open now) to “${freeDeckName(openName)}”; you can change the name before pressing OK`; if (nameWarning.rename.title !== title) { nameWarning.rename.title = title; nameWarning.rename.setAttribute('aria-label', title); } }
    box.hidden = false;
    // Above the Guide button when it shows, else above Solo; the same left and width as the Solo row.
    const css = getComputedStyle(solo), guide = root.querySelector(':scope > .dbetter-guide-button');
    const above = guide && !guide.hidden && getComputedStyle(guide).display !== 'none' ? parseFloat(guide.style.top) || (parseFloat(css.top) || solo.offsetTop) - 27 : parseFloat(css.top) || solo.offsetTop;
    const top = above - (box.offsetHeight || 60) - 4 + 'px', left = css.left || '3px', width = css.width || '200px';
    if (box.style.top !== top) box.style.top = top;
    if (box.style.left !== left) box.style.left = left;
    if (box.style.width !== width) box.style.width = width;
    // The card text ends above the warning, as it does above the Guide button.
    const preview = root.querySelector('#preview_txt');
    if (preview) {
      const height = Math.max(40, parseFloat(top) - (parseFloat(getComputedStyle(preview).top) || 300) - 7) + 'px';
      if (root.style.getPropertyValue('--dblite-name-warning-text-height') !== height) root.style.setProperty('--dblite-name-warning-text-height', height);
    }
  }
  let undoLook = { at: 0, lock: null };
  function deckUndoControls(root) {
    if (!root || !undoReady()) return;
    hookDeckChanges();
    // The visible lock button, looked up at most every 500 ms: each look read the computed style of every lock button and forced a
    // style recalculation in DuelingBook's own busy moments (25 ms of an 82 ms task on entering the Deck Constructor).
    const now = Date.now(), fresh = now - undoLook.at > 500 || !undoLook.lock?.isConnected;
    if (fresh) undoLook = { at: now, lock: [...root.querySelectorAll('.locked_btn,.unlocked_btn')].find(node => getComputedStyle(node).display !== 'none') || null };
    const lock = undoLook.lock;
    if (!lock) { if (undo.button) undo.button.hidden = true; return; }
    if (!undo.button) {
      const button = undo.button = element('button', '↶', 'dblite-deck-undo'); button.type = 'button';
      button.setAttribute('aria-label', 'Undo the last change to the deck');
      button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); undoDeck(); });
    }
    const button = undo.button, css = getComputedStyle(lock);
    if (button.parentElement !== lock.parentElement) lock.parentElement.append(button);
    button.hidden = false;
    const left = css.left, top = (parseFloat(css.top) || 0) + (lock.offsetHeight || parseFloat(css.height) || 34) + 6 + 'px', size = (lock.offsetWidth || parseFloat(css.width) || 34) + 'px';
    for (const [key, value] of [['left', left], ['top', top], ['width', size], ['height', size]]) if (button.style[key] !== value) button.style[key] = value;
    refreshUndo();
  }
  // Deck history (user, 2026-11-12: "a GitHub-like timeline of how your deck changed over time"). Each save that changes
  // a deck's cards adds a version: its Main, Extra and Side Deck card ids, in order. A deck opened here for the first
  // time adds the version it has ("first version seen here"); one changed since in another browser or device adds a
  // version marked so. Kept per deck id in this browser only (localStorage, never sent: Spellspeed collects nothing),
  // the last DECK_HISTORY_LIMIT versions of each deck. Save As starts the new deck with the history of the deck it came
  // from; deleting a deck deletes its history. 🕘 beside ⇄ lists the versions, newest first, each with the cards added,
  // removed and moved since the version before. Compare shows any two versions, or one and the deck now; Load puts a
  // version in the constructor as unsaved changes, one ↶ Undo step, saved only when the player saves.
  const DECK_HISTORY_KEY = 'dbetter-deck-history', DECK_HISTORY_LIMIT = 100, DECK_HISTORY_BYTES = 2000000;
  const HISTORY_LISTS = [['main', 'deck_filled_arr', 'Main'], ['extra', 'extra_filled_arr', 'Extra'], ['side', 'side_filled_arr', 'Side']];
  const historyListName = key => HISTORY_LISTS.find(([k]) => k === key)?.[2] || key;
  // Card ids in order, a run of copies as id*n: "4031*3,1702,88*2".
  function historyEncode(ids) {
    const out = [];
    for (let i = 0; i < ids.length;) { let j = i; while (j < ids.length && ids[j] === ids[i]) j++; out.push(j - i > 1 ? ids[i] + '*' + (j - i) : ids[i]); i = j; }
    return out.join(',');
  }
  const historyDecode = text => String(text || '').split(',').filter(Boolean).flatMap(part => { const [id, n] = part.split('*'); return id ? Array(Math.min(Math.max(Math.floor(Number(n)) || 1, 1), 60)).fill(id) : []; });
  // Parsed once and kept (it was parsed, and every version decoded, on each deck DuelingBook loaded: 33-41 ms each while entering Solo);
  // another tab's change drops the copy.
  let historyCache = null;
  try { window.addEventListener('storage', event => { if (event.key === DECK_HISTORY_KEY || event.key === null) historyCache = null; }); } catch { /* No other tabs to follow. */ }
  // Read while the page is idle, not when the first deck comes (without requestIdleCallback, 1.25 s later: not 1.5 s, the delay of
  // the opening watchdog, which release-055's timer stand-in finds by its delay).
  try { (window.requestIdleCallback || (fn => setTimeout(fn, 1250)))(() => { try { historyStore(); } catch { /* Read when needed. */ } }, { timeout: 4000 }); } catch { /* Read when needed. */ }
  function historyStore() {
    if (historyCache) return historyCache;
    try {
      const all = JSON.parse(localStorage.getItem(DECK_HISTORY_KEY) || '{}');
      if (all && typeof all === 'object' && !Array.isArray(all)) return (historyCache = { decks: all.decks && typeof all.decks === 'object' ? all.decks : {}, names: all.names && typeof all.names === 'object' ? all.names : {} });
    } catch { /* A fresh history. */ }
    return (historyCache = { decks: {}, names: {} });
  }
  // Writes the history. Past DECK_HISTORY_BYTES (or the browser's quota) the oldest versions of the longest history go
  // first. Names are kept only for cards that some version still has.
  function writeHistory(all) {
    historyCache = all;
    const ok = writeHistoryNow(all);
    if (!ok) historyCache = null;
    return ok;
  }
  function writeHistoryNow(all) {
    for (let round = 0; round < 60; round++) {
      const used = new Set();
      for (const entry of Object.values(all.decks)) for (const v of entry?.versions || []) for (const [key] of HISTORY_LISTS) for (const id of historyDecode(v[key])) used.add(id);
      all.names = Object.fromEntries(Object.entries(all.names).filter(([id]) => used.has(id)));
      const text = JSON.stringify(all);
      if (text.length <= DECK_HISTORY_BYTES) try { localStorage.setItem(DECK_HISTORY_KEY, text); return true; } catch { /* Over the quota: trimmed below. */ }
      const longest = Object.values(all.decks).sort((a, b) => (b?.versions?.length || 0) - (a?.versions?.length || 0))[0];
      if (!longest || longest.versions.length <= 1) return false;
      longest.versions.splice(0, Math.max(1, Math.ceil(longest.versions.length / 10)));
    }
    return false;
  }
  // The deck in the constructor (or DuelingBook's Load deck answer, whose lists are card objects): ids per list, names.
  function historyLists(data) {
    const lists = {}, names = {};
    for (const [key, list] of HISTORY_LISTS) {
      const cards = data ? (Array.isArray(data[key]) ? data[key] : []) : Array.isArray(window[list]) ? window[list] : [];
      lists[key] = cards.map(card => {
        const id = String((data ? card?.id : card?.data?.('id')) ?? ''), name = data ? card?.name : card?.data?.('name');
        if (id && name) names[id] = name; return id;
      }).filter(Boolean);
    }
    return { lists, names };
  }
  const historyVersionLists = v => Object.fromEntries(HISTORY_LISTS.map(([key]) => [key, historyDecode(v?.[key])]));
  // Same cards in each of Main, Extra and Side, in any order (user, 2026-11-12: "if it's the same card in another order,
  // it shouldn't be another version"). A card moved between Main and Side is still a change.
  const historySorted = ids => [...ids].sort().join(',');
  const historySame = (v, lists) => !!v && HISTORY_LISTS.every(([key]) => historySorted(historyDecode(v[key])) === historySorted(lists[key] || []));
  // Adds a version when the cards differ from the deck's last version; true when added. kind 'load': the deck as
  // DuelingBook sent it, 'seen' for a deck without history, 'outside' when it changed since its last version.
  function recordDeckVersion(deckId, name, kind, { lists, names }, time = Date.now()) {
    deckId = String(deckId ?? ''); if (!deckId || deckId === '0') return false;
    const all = historyStore(), had = all.decks[deckId];
    const entry = had && Array.isArray(had.versions) ? had : (all.decks[deckId] = { versions: [] });
    const last = entry.versions[entry.versions.length - 1], renamed = !!name && entry.name !== String(name);
    if (name) entry.name = String(name);
    if (historySame(last, lists) || !last && kind === 'load' && !HISTORY_LISTS.some(([key]) => lists[key]?.length)) { if (renamed && had) writeHistory(all); else if (!had) delete all.decks[deckId]; return false; }
    const version = { t: Math.max(time, (last?.t || 0) + 1), kind: kind === 'load' ? (last ? 'outside' : 'seen') : kind };
    for (const [key] of HISTORY_LISTS) version[key] = historyEncode(lists[key] || []);
    entry.versions.push(version);
    if (entry.versions.length > DECK_HISTORY_LIMIT) entry.versions.splice(0, entry.versions.length - DECK_HISTORY_LIMIT);
    Object.assign(all.names, names);
    writeHistory(all); return true;
  }
  function copyDeckHistory(fromId, toId) {
    const all = historyStore(), from = all.decks[String(fromId)];
    if (!from?.versions?.length || all.decks[String(toId)]?.versions?.length) return;
    all.decks[String(toId)] = { name: from.name, from: String(fromId), versions: from.versions.map(v => ({ ...v })) };
    writeHistory(all);
  }
  function deleteDeckHistory(deckId) { const all = historyStore(); if (all.decks[String(deckId)]) { delete all.decks[String(deckId)]; writeHistory(all); } }
  // What changed from one deck to the next, per card: copies added, removed, or moved between the Main, Extra and Side
  // Deck (a copy that left one list for another is a move, not a removal and an addition).
  function deckHistoryDiff(before, after, names = {}) {
    const counts = lists => {
      const map = new Map();
      for (const [key] of HISTORY_LISTS) for (const id of lists?.[key] || []) { const c = map.get(id) || { main: 0, extra: 0, side: 0 }; c[key]++; map.set(id, c); }
      return map;
    };
    const a = counts(before), b = counts(after), changes = [];
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const delta = HISTORY_LISTS.map(([key]) => [key, (b.get(id)?.[key] || 0) - (a.get(id)?.[key] || 0)]);
      const gains = delta.filter(([, d]) => d > 0), losses = delta.filter(([, d]) => d < 0).map(([key, d]) => [key, -d]);
      if (!gains.length && !losses.length) continue;
      const name = names[id] || catalogCard(id)?.name || 'Card #' + id;
      for (const gain of gains) for (const loss of losses) {
        const n = Math.min(gain[1], loss[1]); if (n > 0) { changes.push({ kind: 'move', id, name, n, from: loss[0], to: gain[0] }); gain[1] -= n; loss[1] -= n; }
      }
      for (const [list, n] of gains) if (n > 0) changes.push({ kind: 'add', id, name, n, list });
      for (const [list, n] of losses) if (n > 0) changes.push({ kind: 'remove', id, name, n, list });
    }
    const order = { add: 0, remove: 1, move: 2 }, at = key => HISTORY_LISTS.findIndex(([k]) => k === key);
    changes.sort((x, y) => order[x.kind] - order[y.kind] || at(x.list ?? x.to) - at(y.list ?? y.to) || y.n - x.n || x.name.localeCompare(y.name));
    const sum = kind => changes.filter(c => c.kind === kind).reduce((s, c) => s + c.n, 0);
    return { changes, added: sum('add'), removed: sum('remove'), moved: sum('move') };
  }
  const historyChangeText = c => c.kind === 'move' ? '⇄ ' + c.n + ' ' + c.name + ' · ' + historyListName(c.from) + ' → ' + historyListName(c.to)
    : (c.kind === 'add' ? '+ ' : '− ') + c.n + ' ' + c.name + (c.list === 'main' ? '' : ' · ' + historyListName(c.list));
  const HISTORY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function historyWhen(t, now = Date.now()) {
    const d = new Date(t), today = new Date(now), pad = n => String(n).padStart(2, '0'), time = pad(d.getHours()) + ':' + pad(d.getMinutes());
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), days = Math.round((day(today) - day(d)) / 86400000);
    if (days === 0) return 'Today ' + time;
    if (days === 1) return 'Yesterday ' + time;
    return d.getDate() + ' ' + HISTORY_MONTHS[d.getMonth()] + (d.getFullYear() !== today.getFullYear() ? ' ' + d.getFullYear() : '') + ' ' + time;
  }
  // Puts a version's cards in the constructor, unsaved; '' when done, or why not. The deck before goes on the Undo stack.
  function loadDeckVersion(version) {
    if (!undoReady()) return 'Open the deck in the deck constructor first.';
    if (nativeBusy()) return 'Wait until DuelingBook has finished saving or loading the deck.';
    hookDeckChanges(); refreshUndo();
    const lists = historyVersionLists(version), before = deckSnapshot();
    const order = deckLists().map(([list]) => HISTORY_LISTS.find(([, l]) => l === list)[0]);
    if (order.map(key => lists[key].join(',')).join('|') === before.signature) return 'The deck is already this version.';
    const ocg = !!document.querySelector('#deck_constructor .ocg_limit_rb')?.checked, own = new Map();
    for (const [, list] of HISTORY_LISTS) for (const card of window[list] || []) { const id = String(card?.data?.('id') ?? ''); if (id && !own.has(id)) own.set(id, card); }
    const front = id => {
      const copy = window.newCardFront(), card = own.get(id);
      if (card) { copy.copyCard(card); return copy; }
      const data = catalogCard(id); if (!data || typeof copy.initializeAndLimit !== 'function') return null;
      copy.initializeAndLimit(data, ocg); return copy;
    };
    const next = order.map(key => lists[key].map(front));
    if (next.some(list => list.some(card => !card))) return 'A card of this version is missing from DuelingBook\'s card list; the deck is unchanged.';
    const want = order.map(key => lists[key].join(',')).join('|');
    const rebuild = cards => {
      undo.restoring = true;
      try { window.clearDeck(true); window.loading_deck = true; deckLists().forEach(([, add], i) => { for (const card of cards[i]) window[add](card); }); }
      finally { window.loading_deck = false; undo.restoring = false; }
      window.initializeDeckCards?.(); window.countMain?.(); window.countSide?.(); window.countExtra?.(); window.countPoints?.();
    };
    rebuild(next);
    if (deckSignature() !== want) { rebuild(before.lists); refreshUndo(); return 'DuelingBook refused a card; the deck is unchanged.'; }
    window.setUnsavedChanges?.();
    // DuelingBook's own Clear Deck → Undo must not bring back an older deck afterwards.
    window.tempMainState = []; window.tempSideState = []; window.tempExtraState = [];
    const clear = document.querySelector('#deck_constructor #clear_btn');
    if (clear) window.jQuery ? window.jQuery(clear).val('Clear Deck') : clear.value = 'Clear Deck';
    if (before.deck !== undo.deck) undo.stack.length = 0;
    undo.stack.push(before); undo.deck = before.deck; undo.recorded = undo.gesture;
    if (undo.stack.length > UNDO_LIMIT) undo.stack.shift();
    refreshUndo(); return '';
  }
  // Rated record per version (user, 2026-11-12: "if a specific version of the deck was played in Rated, … having its
  // win rate next to it"). DuelingBook's startDuel says whether a duel is Rated (data.rated); the deck is the one chosen
  // in the duel room (window.deck, whose id the pool was joined with), and the version its last one here, after the
  // cards DuelingBook keeps for it (deck.deckData, when the deck was opened or saved on this page) are recorded. Each
  // game's end comes through duelResponse, which DuelingBook's message handler calls by its global name: Admit defeat
  // (who admitted loses), Quit duel (the quitter loses the match), Game loss / Match loss / Loss (the player named
  // loses), Accept draw. data.over: the game decided the match (a single is one game). Tag duels, Solo and replays are
  // left out. Kept in this browser only, like the history: the last DECK_RESULTS_LIMIT games of each deck.
  // Read from DuelingBook's client code (2026-11-12), not yet from a live Rated duel.
  const DECK_RESULTS_KEY = 'dbetter-deck-results', DECK_RESULTS_LIMIT = 1000;
  const RATED_PLAYS = { 'Admit defeat': 'loser', 'Quit duel': 'loser', 'Game loss': 'loser', 'Match loss': 'loser', 'Loss': 'loser', 'Accept draw': 'draw' };
  const DUEL_LABELS = /^(?:rps_start|tp_start2?|duel_start[1-4]?|siding)$/;
  let ratedDuel = null;
  // Decks whose cards this page saved or loaded: their last stored version is the deck as it is.
  const pageDecks = new Set();
  function deckResults() {
    try { const all = JSON.parse(localStorage.getItem(DECK_RESULTS_KEY) || '{}'); return all && typeof all === 'object' && !Array.isArray(all) ? all : {}; } catch { return {}; }
  }
  function writeResults(all) { try { localStorage.setItem(DECK_RESULTS_KEY, JSON.stringify(all)); refreshHistory(); } catch { /* Kept for this page. */ } }
  function noteRatedDuel(data) {
    ratedDuel = null;
    if (!data?.rated || data.tag_duel || data.format === 'so' || window.replay) return;
    const deck = window.deck, id = String(deck?.id ?? ''); if (!id || id === '0') return;
    const own = deck.deckData;
    const known = Array.isArray(own?.main) && own.main.length && own.main.every(c => c?.id != null) && (own.id == null || String(own.id) === id);
    if (known) recordDeckVersion(id, deck.data, 'load', historyLists(own));
    const versions = historyStore().decks[id]?.versions || [];
    // ended: this game's result is in (until Begin next duel / Back to RPS); decided: the match's.
    // Without the deck's cards here (not opened since the page loaded), the last stored version may be an old one: the
    // result is kept without a version rather than credited to it (audit, 2026-11-15).
    ratedDuel = { deck: id, version: known || pageDecks.has(id) ? versions[versions.length - 1]?.t || 0 : 0, duel: String(data.id ?? ''), ended: false, decided: false };
  }
  // The game's result for the player, or null when the play is not the end of a Rated game of theirs.
  function ratedResult(data) {
    const kind = RATED_PLAYS[data?.play];
    if (!ratedDuel || !kind || !window.duelist || window.replay || window.solo || window.tag_duel || !DUEL_LABELS.test(window.currentLabel || '')) return null;
    if (data.play === 'Quit duel' && !window.duel_active) return null;
    if ((data.play === 'Game loss' || data.play === 'Match loss') && data.id && String(data.id) !== String(window.duelId)) return null;
    const me = window.username, players = [window.player1?.username, window.player2?.username];
    if (!me || !players.includes(me) || kind === 'loser' && !players.includes(data.username)) return null;
    const over = data.play === 'Quit duel' || data.play === 'Match loss' || data.play === 'Loss' && data.type === 'match' || !!data.over;
    // The same end again, or a game's end after its result: once only. A match decided after the game's result is the match alone.
    if (ratedDuel.decided || ratedDuel.ended && !over) return null;
    return { r: kind === 'draw' ? 'd' : data.username === me ? 'l' : 'w', o: over ? 1 : 0, g: ratedDuel.ended ? 0 : 1 };
  }
  function recordRatedResult(result, time = Date.now()) {
    const all = deckResults(), list = Array.isArray(all[ratedDuel.deck]) ? all[ratedDuel.deck] : (all[ratedDuel.deck] = []);
    list.push({ v: ratedDuel.version, d: ratedDuel.duel, r: result.r, o: result.o, ...(result.g ? {} : { g: 0 }), at: time });
    ratedDuel.ended = true; if (result.o) ratedDuel.decided = true;
    if (list.length > DECK_RESULTS_LIMIT) list.splice(0, list.length - DECK_RESULTS_LIMIT);
    writeResults(all);
  }
  // Per version (its time; 0: before the deck's first version here): games and matches won, lost and drawn.
  function ratedRecords(deckId) {
    const out = new Map(), list = deckResults()[String(deckId)];
    for (const e of Array.isArray(list) ? list : []) {
      if (!['w', 'l', 'd'].includes(e?.r)) continue;
      const key = Number(e.v) || 0;
      if (!out.has(key)) out.set(key, { games: { w: 0, l: 0, d: 0 }, matches: { w: 0, l: 0, d: 0 } });
      const rec = out.get(key); if (e.g !== 0) rec.games[e.r]++; if (e.o) rec.matches[e.r]++;
    }
    return out;
  }
  const ratedScore = c => c.w + '–' + c.l + (c.d ? '–' + c.d : '') + (c.w + c.l ? ' · ' + Math.round(100 * c.w / (c.w + c.l)) + '%' : '');
  // "Rated 3–1 · 75%" (matches; games while the first match is not over), with games and matches in the tooltip.
  function ratedText(rec) {
    if (!rec) return null;
    const m = rec.matches, g = rec.games, matches = m.w + m.l + m.d, games = g.w + g.l + g.d; if (!games) return null;
    const title = 'Rated with this version: matches ' + ratedScore(m) + ' (won–lost' + (m.d ? '–drawn' : '') + '), games ' + ratedScore(g) + '. Counted in this browser only.';
    return { text: 'Rated ' + (matches ? ratedScore(m) : 'games ' + ratedScore(g)), title };
  }
  // DuelingBook answers every save (Save, Save As, the save before Solo) with saveDeckResponse, a deck it opens with
  // loadDeckResponse, a deletion with deleteDeckResponse; its message handler calls them by their global names.
  // Moves a deck's name-keyed settings to its new name; a name already in use keeps its own (nothing is overwritten).
  // keep: another deck still has the old name (one of two same-named decks renamed), so both names keep a copy.
  function moveDeckSettings(from, to, keep = false) {
    for (const key of [DECK_CHAT_KEY, ODDS_KEY, SIDING_KEY, SIDED_KEY]) {
      try {
        const all = JSON.parse(localStorage.getItem(key) || '{}');
        if (!all || typeof all !== 'object' || Array.isArray(all) || !Object.hasOwn(all, from) || Object.hasOwn(all, to)) continue;
        all[to] = JSON.parse(JSON.stringify(all[from])); if (!keep) delete all[from]; localStorage.setItem(key, JSON.stringify(all));
      } catch { /* Blocked or full storage: the settings stay under the old name. */ }
    }
  }
  // Blocked site storage throws on any read: the history panel and its watcher read through this (audit, 2026-11-15).
  function storageRead(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function hookDeckHistory() {
    const wrap = (name, make) => {
      const original = window[name];
      if (typeof original !== 'function' || original.dbliteDeckHistory) return;
      const wrapped = make(original); wrapped.dbliteDeckHistory = true;
      window.DBLiteRules?.markHook(wrapped, original); Reflect.set(window, name, wrapped);
    };
    wrap('saveDeckResponse', original => function (data, ...rest) {
      const before = String(window.deck?.id ?? ''), lists = historyLists();
      const result = original.call(this, data, ...rest);
      builderDeckChanged();
      try {
        const id = String(data?.id ?? window.deck?.id ?? '');
        if (before && before !== '0' && id && before !== id) copyDeckHistory(before, id);
        recordDeckVersion(id, data?.name ?? window.deck?.data, 'save', lists); pageDecks.add(id); refreshHistory();
      } catch { /* The save itself is DuelingBook's. */ }
      return result;
    });
    wrap('loadDeckResponse', original => function (data, ...rest) {
      const result = original.call(this, data, ...rest);
      builderDeckChanged();
      // After a lost connection DuelingBook puts the unsaved cards back the same way (return_to_deck): not a version.
      try { if (data?.id && !window.DBETTERRebuilding && !window.return_to_deck) { recordDeckVersion(data.id, window.deck?.data, 'load', historyLists(data)); pageDecks.add(String(data.id)); refreshHistory(); } } catch { /* Loading is DuelingBook's. */ }
      return result;
    });
    // Quick chat, odds marks, siding patterns and the sided record are kept by deck name: a rename takes them along
    // (audit, 2026-11-15: they were lost, and a later deck with the old name got them).
    wrap('renameDeckResponse', original => function (data, ...rest) {
      const before = String(window.deck?.data ?? '');
      const result = original.call(this, data, ...rest);
      builderDeckChanged();
      try {
        const after = String(data?.name ?? '');
        const kept = (Array.isArray(window.decks) ? window.decks : []).some(d => String(d?.data ?? '').trim().toLowerCase() === before.trim().toLowerCase());
        if (before && after && before !== after) moveDeckSettings(before, after, kept);
      } catch { /* The rename is DuelingBook's. */ }
      return result;
    });
    wrap('deleteDeckResponse', original => function (data, ...rest) {
      const result = original.call(this, data, ...rest);
      try { if (data?.id) { deleteDeckHistory(data.id); const all = deckResults(); if (all[String(data.id)]) { delete all[String(data.id)]; writeResults(all); } } } catch { /* Deleting is DuelingBook's. */ }
      return result;
    });
    wrap('startDuel', original => function (data, ...rest) {
      try { noteRatedDuel(data); } catch { ratedDuel = null; }
      return original.call(this, data, ...rest);
    });
    wrap('duelResponse', original => function (data, ...rest) {
      let result = null;
      try {
        // The next game of the match, or a rematch (a new match in the same duel).
        if (ratedDuel && (data?.play === 'Begin next duel' || data?.play === 'Back to RPS')) { ratedDuel.ended = false; if (data.play === 'Back to RPS') ratedDuel.decided = false; }
        result = ratedResult(data);
      } catch { /* The duel is DuelingBook's. */ }
      const answer = original.call(this, data, ...rest);
      if (result) try { recordRatedResult(result); } catch { /* Kept for this page. */ }
      return answer;
    });
  }
  hookDeckHistory();
  // Export → Neuron (Konami) (user, 2026-12-01: for every player, opt-in, with a warning about Konami's terms). DuelingBook's
  // Export Deck list gets one more format, "Neuron (Konami)". It makes the deck Konami's My Deck form takes (rules.js
  // neuron.deck: Konami card ids from konami-ids.json, Main Deck split by card type) and lists the cards Konami has no id for.
  // The extension: the deck goes to the background (loader.js), which opens Spellspeed's Neuron page (neuron.html: warning,
  // missing cards, Continue) beside this tab. The Android app: its bridge's openNeuron(deck JSON), after the same warning
  // shown here. Nothing is sent to Konami before the player's Continue, and Spellspeed never presses Konami's Save.
  const NEURON_LABEL = 'Neuron (Konami)', NEURON_WARNED_KEY = 'spellspeed-neuron-warned', NEURON_COUNT_KEY = 'spellspeed-neuron-unnamed';
  // A deck without a name goes to Konami as "Spellspeed Deck 1", "Spellspeed Deck 2"… (user, 2026-12-01).
  function neuronName(given) {
    const name = String(given ?? '').replace(/\s+/g, ' ').trim();
    if (name) return name;
    let count = 0;
    try { count = (Number.parseInt(localStorage.getItem(NEURON_COUNT_KEY), 10) || 0) + 1; localStorage.setItem(NEURON_COUNT_KEY, String(count)); } catch { /* No number then. */ }
    return count ? 'Spellspeed Deck ' + count : 'Spellspeed Deck';
  }
  const NEURON_BASE = (() => { try { const src = document.currentScript?.src || ''; return /^(?:(?:chrome|moz)-extension:\/\/[^/]+\/|https:\/\/appassets\.androidplatform\.net\/dbetter\/)/.test(src) ? new URL('.', src).href : ''; } catch { return ''; } })();
  let neuronIds = null, neuronPanel = null;
  // The extension's page sends it on; in the app only a bridge with openNeuron can (an older app has none: no entry).
  const neuronAvailable = () => window.DBETTERApp ? typeof window.DBETTERApp.openNeuron === 'function' : !!NEURON_BASE;
  function konamiIds() {
    const url = NEURON_BASE && new URL('konami-ids.json', NEURON_BASE).href;
    if (!neuronIds) neuronIds = (url ? fetch(url).then(response => response.ok ? response.json() : null) : Promise.resolve(null))
      .then(file => { const ids = window.DBLiteRules?.neuron?.ids(file); if (!ids?.size) throw Error('No Konami ids'); return ids; })
      .catch(error => { neuronIds = null; throw error; });
    return neuronIds;
  }
  // DuelingBook's card fronts of a list → what rules.js neuron.deck reads.
  const neuronList = list => (Array.isArray(window[list]) ? window[list] : []).map(front => {
    const d = front?.data?.() || {};
    return { name: String(d.name ?? ''), passcodes: [d.serial_number, d.alt_passcode].map(Number).filter(n => Number.isInteger(n) && n > 0), type: d.card_type || catalogCard(d.id)?.card_type, custom: !!d.custom, rush: !!d.rush };
  });
  function closeNeuron() { neuronPanel?.remove(); neuronPanel = null; }
  // The warning (until "Don't show this again") and the cards left out, with Continue / Cancel; or a message with OK.
  function showNeuron({ warn, missing = [], message, onContinue }) {
    closeNeuron();
    const panel = neuronPanel = element('section', '', 'dblite-solo-settings dblite-neuron');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Send this deck to Neuron');
    Object.assign(panel.style, { width: 'min(440px, calc(100vw - 16px))', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', maxHeight: 'calc(100vh - 16px)', overflow: 'auto' });
    const head = element('header'); head.append(element('strong', 'Send this deck to Neuron')); panel.append(head);
    if (message) panel.append(element('p', message));
    if (warn) {
      panel.append(element('p', 'Spellspeed opens Konami\'s Card Database. You sign in there yourself; Spellspeed then adds one new deck to My Deck and fills it in. You check it and press Save, and the deck shows up in Neuron.'));
      panel.append(element('p', 'Konami\'s terms forbid "unauthorized third-party software" on their services, and Konami may suspend accounts that break them. Spellspeed never presses Save for you, but using this is your choice.'));
    }
    if (missing.length) {
      panel.append(element('p', 'Neuron won\'t get these cards (Konami has no card for them):'));
      const list = element('ul'); Object.assign(list.style, { margin: '6px 0 0', paddingLeft: '18px', fontSize: '12px' });
      for (const card of missing) list.append(element('li', card.count > 1 ? `${card.name} ×${card.count}` : card.name));
      panel.append(list);
    }
    let box = null;
    if (warn) {
      const label = element('label', '', 'dblite-solo-order'); box = element('input'); box.type = 'checkbox';
      label.append(box, element('span', 'Don\'t show this again')); panel.append(label);
    }
    const actions = element('div'); Object.assign(actions.style, { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' });
    const button = text => { const b = element('button', text); b.type = 'button'; Object.assign(b.style, { padding: '5px 14px' }); return b; };
    if (onContinue) {
      const cancel = button('Cancel'), go = button('Continue');
      cancel.onclick = closeNeuron;
      go.onclick = () => { if (box?.checked) try { localStorage.setItem(NEURON_WARNED_KEY, '1'); } catch { /* Shown again next time. */ } closeNeuron(); onContinue(); };
      actions.append(cancel, go);
    } else { const ok = button('OK'); ok.onclick = closeNeuron; actions.append(ok); }
    panel.append(actions);
    for (const type of ['mousedown', 'pointerdown', 'click', 'keydown', 'keyup']) panel.addEventListener(type, event => { event.stopPropagation(); if (type === 'keydown' && event.key === 'Escape') closeNeuron(); });
    document.body.append(panel);
    actions.lastChild.focus({ preventScroll: true });
  }
  // An extension updated in place keeps running its old loader and background until it is reloaded on the extensions page:
  // the page script is new, nobody answers it. The player always gets a message (user report, 2026-12-01: nothing after OK).
  const NEURON_RELOAD = 'Spellspeed was updated but is still running its old version. Reload Spellspeed (on your browser\'s extensions page, or restart the browser), then reload this page and export again.';
  let neuronWait = 0;
  async function exportNeuron() {
    const R = window.DBLiteRules?.neuron;
    if (!R) { showNeuron({ message: NEURON_RELOAD }); return; }
    // The deck as it is now, before the id map loads (the player may open another deck meanwhile).
    const lists = { main: neuronList('deck_filled_arr'), extra: neuronList('extra_filled_arr'), side: neuronList('side_filled_arr') }, name = neuronName(window.deck?.data);
    let ids;
    try { ids = await konamiIds(); } catch { showNeuron({ message: 'Spellspeed couldn\'t read its list of Konami cards. Reload the page and try again.' }); return; }
    const made = R.deck(lists, ids, name);
    const checked = R.check(made.deck, made.missing);
    if (!checked.ok) { showNeuron({ message: checked.reason }); return; }
    const app = window.DBETTERApp;
    if (app) {
      if (typeof app.openNeuron !== 'function') return;
      let warned = false;
      try { warned = localStorage.getItem(NEURON_WARNED_KEY) === '1'; } catch { /* Warned again. */ }
      const send = () => {
        let answer = '';
        try { answer = String(app.openNeuron(JSON.stringify({ ...checked.deck, missing: checked.missing.map(card => card.name), left: made.left })) ?? ''); }
        catch { answer = 'error: Spellspeed couldn\'t open Konami\'s Card Database.'; }
        if (/^error:/i.test(answer)) showNeuron({ message: answer.replace(/^error:\s*/i, '') || 'Spellspeed couldn\'t open Konami\'s Card Database.' });
      };
      if (warned && !checked.missing.length) send(); else showNeuron({ warn: !warned, missing: checked.missing, onContinue: send });
      return;
    }
    clearTimeout(neuronWait);
    neuronWait = setTimeout(() => { neuronWait = 0; showNeuron({ message: NEURON_RELOAD }); }, 5000);
    window.postMessage({ type: 'DBLITE_NEURON', deck: checked.deck, missing: checked.missing }, location.origin);
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_NEURON_RESULT') return;
    clearTimeout(neuronWait); neuronWait = 0;
    if (event.data.ok === true) return;
    showNeuron({ message: typeof event.data.error === 'string' && event.data.error ? event.data.error : NEURON_RELOAD });
  });
  // DuelingBook's Export button calls its own exportDeckE, which shows getComboBox('Export Deck', …, formats, …, exportDeck):
  // the list gets Neuron (Konami) at the end, and the answer goes to exportNeuron when that is the format chosen.
  function hookNeuronExport() {
    const original = window.getComboBox;
    if (typeof original !== 'function' || original.dbliteNeuron || window.DBLiteRules?.hasHook?.(original, 'dbliteNeuron')) return;
    const wrapped = function (title, text, list, index, callback, ...rest) {
      if (title === 'Export Deck' && Array.isArray(list) && typeof callback === 'function' && !list.includes(NEURON_LABEL) && neuronAvailable()) {
        const answer = function (...args) {
          let chosen = '';
          try { chosen = String(window.jQuery?.('#combo .combo_cb').val() ?? ''); } catch { /* DuelingBook's own export. */ }
          if (chosen === NEURON_LABEL) { exportNeuron().catch(error => { console.warn('Spellspeed Neuron:', error); showNeuron({ message: 'Spellspeed couldn\'t prepare this deck for Neuron. Reload the page and try again.' }); }); return undefined; }
          return callback.apply(this, args);
        };
        return original.call(this, title, text, [...list, NEURON_LABEL], index, answer, ...rest);
      }
      return original.call(this, title, text, list, index, callback, ...rest);
    };
    Object.defineProperty(wrapped, 'dbliteNeuron', { value: true });
    window.DBLiteRules?.markHook(wrapped, original);
    Reflect.set(window, 'getComboBox', wrapped);
  }
  hookNeuronExport();
  let historyPanel = null, historyButton = null, historyWatch = null;
  function closeHistory() { historyWatch?.(); historyWatch = null; historyPanel?.remove(); historyPanel = null; historyButton?.setAttribute('aria-expanded', 'false'); }
  function refreshHistory() { if (historyPanel?.isConnected) queueBuilderRefresh(true); }
  function showHistory() {
    if (historyPanel) { closeHistory(); return; }
    const deckId = String(window.deck?.id ?? ''), name = window.deck?.data || 'This deck';
    closeSoloSettings(); closeDeckChat();
    // A deck opened before Spellspeed was listening: its saved cards are the first version seen.
    if (deckId && deckId !== '0' && !window.unsavedChanges && !historyStore().decks[deckId]?.versions?.length) recordDeckVersion(deckId, name, 'load', historyLists());
    const panel = historyPanel = element('section', '', 'dblite-solo-settings dblite-history');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Deck history'); historyButton?.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close deck history'); close.onclick = () => { closeHistory(); historyButton?.focus(); };
    header.append(element('strong', '🕘 Deck history · ' + name), close);
    const tools = element('div', '', 'dblite-history-tools'), compareToggle = element('button', 'Compare two versions'); compareToggle.type = 'button';
    const status = element('p', '', 'dblite-history-status'); status.setAttribute('role', 'status');
    tools.append(compareToggle, status);
    const compare = element('div', '', 'dblite-history-compare'); compare.hidden = true;
    const fromSelect = element('select'), toSelect = element('select'), compareOut = element('div', '', 'dblite-history-compare-out');
    fromSelect.setAttribute('aria-label', 'Compare from'); toSelect.setAttribute('aria-label', 'Compare to');
    const pickers = element('div', '', 'dblite-history-pickers'); pickers.append(fromSelect, element('span', '→'), toSelect);
    compare.append(pickers, compareOut);
    const list = element('ol', '', 'dblite-history-list'), foot = element('p', '', 'dblite-history-foot');
    panel.append(header, tools, compare, list, foot);
    const expanded = new Set();
    let entry = null, versions = [], names = {}, current = null, seenStore = null, seenDeck = null, seenResults = null, records = new Map();
    const sizes = lists => HISTORY_LISTS.map(([key]) => (lists[key] || []).length).join(' · ');
    const counts = diff => {
      const box = element('span', '', 'dblite-history-counts');
      if (diff.added) box.append(element('span', '+' + diff.added, 'dblite-history-add'));
      if (diff.removed) box.append(element('span', '−' + diff.removed, 'dblite-history-remove'));
      if (diff.moved) box.append(element('span', '⇄' + diff.moved, 'dblite-history-move'));
      return box;
    };
    const changeList = (diff, limit = Infinity) => {
      const ul = element('ul', '', 'dblite-history-changes');
      for (const c of diff.changes.slice(0, limit)) ul.append(element('li', historyChangeText(c), 'dblite-history-' + c.kind));
      if (diff.changes.length > limit) ul.append(element('li', '+' + (diff.changes.length - limit) + ' more', 'dblite-history-more'));
      return ul;
    };
    // Versions by their place in the list ('now': the deck in the constructor).
    const listsAt = key => key === 'now' ? current.lists : historyVersionLists(versions[Number(key)]);
    const label = key => key === 'now' ? 'Now' + (latestSame() ? '' : ' (not saved)') : '#' + (Number(key) + 1) + ' · ' + historyWhen(versions[Number(key)].t);
    const latestSame = () => historySame(versions[versions.length - 1], current.lists);
    function renderCompare() {
      compareOut.replaceChildren();
      if (fromSelect.value === '' || toSelect.value === '') return;
      const diff = deckHistoryDiff(listsAt(fromSelect.value), listsAt(toSelect.value), names);
      const head = element('div', '', 'dblite-history-compare-head');
      head.append(diff.changes.length ? counts(diff) : element('span', 'Same cards'), element('span', sizes(listsAt(fromSelect.value)) + ' → ' + sizes(listsAt(toSelect.value)), 'dblite-history-sizes'));
      compareOut.append(head);
      if (diff.changes.length) compareOut.append(changeList(diff));
    }
    function openCompare(from, to) {
      compare.hidden = false; compareToggle.textContent = 'Hide compare'; fromSelect.value = from; toSelect.value = to; renderCompare(); list.scrollTop = 0;
    }
    compareToggle.onclick = () => {
      if (!compare.hidden) { compare.hidden = true; compareToggle.textContent = 'Compare two versions'; return; }
      // The last two versions; with unsaved changes, the last version and the deck now.
      const last = versions.length - 1;
      if (last < 0) return;
      if (!latestSame()) openCompare(String(last), 'now'); else openCompare(String(Math.max(0, last - 1)), String(last));
    };
    fromSelect.onchange = toSelect.onchange = renderCompare;
    function row(key, diff, note) {
      const v = key === 'now' ? null : versions[Number(key)], li = element('li', '', 'dblite-history-version');
      li.dataset.kind = v ? v.kind : 'now'; const open = expanded.has(key);
      const head = element('button', '', 'dblite-history-head'); head.type = 'button'; head.setAttribute('aria-expanded', String(open));
      head.append(element('span', '', 'dblite-history-dot'), element('span', key === 'now' ? 'Now · not saved' : historyWhen(v.t), 'dblite-history-when'));
      if (diff?.changes.length) head.append(counts(diff));
      const rated = v && ratedText(records.get(v.t));
      if (rated) { const chip = element('span', rated.text, 'dblite-history-rated'); chip.title = rated.title; head.append(chip); }
      head.append(element('span', sizes(listsAt(key)), 'dblite-history-sizes'));
      head.onclick = () => { open ? expanded.delete(key) : expanded.add(key); render(); };
      li.append(head);
      if (note) li.append(element('p', note, 'dblite-history-note'));
      if (diff?.changes.length) li.append(changeList(diff, open ? Infinity : 3));
      if (open && key !== 'now') {
        const actions = element('div', '', 'dblite-history-actions'), withNow = element('button', 'Compare with now'), load = element('button', 'Load this version');
        withNow.type = load.type = 'button';
        withNow.onclick = () => openCompare(key, 'now');
        load.title = 'Put this version in the constructor, not saved: ↶ takes it back, Save keeps it';
        load.disabled = historySame(v, current.lists);
        load.onclick = () => {
          if (String(window.deck?.id ?? '') !== deckId) { closeHistory(); return; }
          const why = loadDeckVersion(v); status.textContent = why || 'Loaded the version of ' + historyWhen(v.t) + '. Not saved: ↶ takes it back.'; render(); };
        actions.append(withNow, load); li.append(actions);
      }
      return li;
    }
    function render() {
      if (historyPanel !== panel) return;
      const all = historyStore(); seenStore = storageRead(DECK_HISTORY_KEY); seenResults = storageRead(DECK_RESULTS_KEY);
      entry = all.decks[deckId] || null; versions = Array.isArray(entry?.versions) ? entry.versions : [];
      current = historyLists(); seenDeck = deckSignature(); names = { ...all.names, ...current.names }; records = ratedRecords(deckId);
      const scroll = list.scrollTop; list.replaceChildren();
      for (const select of [fromSelect, toSelect]) {
        const keep = select.value; select.replaceChildren();
        for (const key of ['now', ...versions.map((_, i) => String(i)).reverse()]) { const o = element('option', label(key)); o.value = key; select.append(o); }
        if ([...select.options].some(o => o.value === keep)) select.value = keep;
      }
      if (!compare.hidden) renderCompare();
      if (!deckId || deckId === '0') list.append(element('li', 'Save this deck to start its history.', 'dblite-history-empty'));
      else {
        if (!versions.length || !latestSame()) {
          const diff = versions.length ? deckHistoryDiff(historyVersionLists(versions[versions.length - 1]), current.lists, names) : null;
          list.append(row('now', diff, versions.length ? '' : 'No version yet: each save that changes the cards adds one.'));
        }
        for (let i = versions.length - 1; i >= 0; i--) {
          const v = versions[i], previous = versions[i - 1];
          const diff = previous ? deckHistoryDiff(historyVersionLists(previous), historyVersionLists(v), names) : null;
          const note = !previous ? (v.kind === 'seen' ? 'First version seen in this browser' : 'Oldest version kept')
            : v.kind === 'outside' ? 'Changed outside this browser (another device or browser)' : diff.changes.length ? '' : 'Same cards in another order';
          list.append(row(String(i), diff, note));
        }
      }
      list.scrollTop = scroll;
      const total = { games: { w: 0, l: 0, d: 0 }, matches: { w: 0, l: 0, d: 0 } };
      for (const rec of records.values()) for (const part of ['games', 'matches']) for (const r of ['w', 'l', 'd']) total[part][r] += rec[part][r];
      const rated = ratedText(total);
      foot.textContent = versions.length + ' version' + (versions.length === 1 ? '' : 's') + (rated ? ' · ' + rated.text + ' in all' : '') + ' · kept in this browser only, never sent · the last ' + DECK_HISTORY_LIMIT + ' per deck';
      compareToggle.disabled = !versions.length;
    }
    for (const type of ['keydown', 'keyup', 'mousedown', 'click']) panel.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); closeHistory(); historyButton?.focus(); } });
    document.body.append(panel); render();
    // Over the search panel, so the deck and ↶ (under the privacy button) stay in view; beside 🕘 when there is none.
    const width = panel.offsetWidth || 420, search = document.querySelector('#deck_constructor .dblite-builder-search')?.getBoundingClientRect();
    const r = search && search.width >= width && search.height >= 200 ? { right: search.left, top: search.top } : anchorRect(historyButton || panel);
    panel.style.left = Math.max(8, Math.min(r.right, innerWidth - width - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - panel.offsetHeight - 8)) + 'px';
    historyWatch = watchDeckPanel(checkStorage => {
      if (historyPanel !== panel) return;
      if (!panel.isConnected || window.currentLabel !== 'deck_constructor' || String(window.deck?.id ?? '') !== deckId) { closeHistory(); return; }
      const historyChanged = checkStorage && storageRead(DECK_HISTORY_KEY) !== seenStore;
      if (historyChanged) historyCache = null;
      if (historyChanged || checkStorage && storageRead(DECK_RESULTS_KEY) !== seenResults || deckSignature() !== seenDeck) render();
    });
    const storage = event => { if (event.key === null || event.key === DECK_HISTORY_KEY || event.key === DECK_RESULTS_KEY) refreshHistory(); };
    addEventListener('storage', storage);
    const unwatch = historyWatch;
    historyWatch = () => { unwatch(); removeEventListener('storage', storage); };
  }
  document.addEventListener('pointerdown', e => { if (historyPanel && !historyPanel.contains(e.target) && e.target !== historyButton) closeHistory(); });
  // Siding patterns (user, 2026-11-10): for each best-of-3 matchup, the cards to side in from the Side Deck and the
  // cards to take out of the Main and Extra Deck. A matchup is shown by a card the player picks for the opposing deck,
  // with a name. Kept per deck name in this browser, like the opening odds roles. Cards are matched by name; a planned
  // card no longer in the deck stays in the plan, flagged, until it is taken off. "Side in" swaps the cards in the
  // constructor the way ↶ Undo restores a deck (clearDeck, then the cards added back while loading_deck is set), and
  // goes on the Undo stack, so ↶ or Ctrl+Z takes it back. Nothing is saved until the player saves the deck.
  const SIDING_KEY = 'dbetter-deck-siding';
  const SIDING_LIMITS = { main: [40, 60], extra: [0, 15], side: [0, 15] };
  const SIDING_MATCHUPS = 40;
  // sidingUnresize: lets the open panel's resize listener go when it closes (audit, 2026-11-28, as Opening odds).
  let sidingPanel = null, sidingButton = null, sidingWatch = null, sidingClick = null, sidingPress = null, sidingUnresize = null;
  // While a matchup is open a click on a deck card plans it, so a hand that moves a little while clicking must not drag the
  // card (user, 2026-11-10): DuelingBook's cards (jQuery UI draggable, which starts after 1 px) start a drag only after
  // SIDING_CLICK_SLOP px, and a press that moved less still counts as a click. Back to 1 px when the matchup closes.
  const SIDING_CLICK_SLOP = 14;
  let sidingSlowDrag = false;
  function setSidingSlowDrag(on) {
    if (sidingSlowDrag === on && !on) return;
    sidingSlowDrag = on;
    for (const slots of ['deck_arr', 'side_arr', 'extra_arr']) for (const front of Array.isArray(window[slots]) ? window[slots] : []) {
      try { if (typeof front?.draggable === 'function') front.draggable('option', 'distance', on ? SIDING_CLICK_SLOP : 1); } catch { /* Not draggable (yet). */ }
    }
  }
  function sidingStore() {
    try { const all = JSON.parse(localStorage.getItem(SIDING_KEY) || '{}'); return all && typeof all === 'object' && !Array.isArray(all) ? all : {}; } catch { return {}; }
  }
  function sidingCounts(map) {
    const out = {};
    if (map && typeof map === 'object') for (const [name, n] of Object.entries(map)) { const k = Math.floor(Number(n)); if (name && k > 0) out[name] = Math.min(k, 60); }
    return out;
  }
  // Each matchup has a plan for going first and one for going second (user, 2026-11-10); a matchup saved with one plan
  // (before that) gets it for both.
  const SIDING_ORDERS = [['first', 'Going first', 'second'], ['second', 'Going second', 'first']];
  // picks: the copies chosen by a click, per card, as the number of the copy among that card's copies (0 = the first) in
  // the Side Deck (in) or in the Main Deck then the Extra Deck (out); the others move by the default rule.
  const sidingPicks = map => { const out = {}; if (map && typeof map === 'object') for (const [name, list] of Object.entries(map)) { const occ = [...new Set((Array.isArray(list) ? list : []).filter(n => Number.isInteger(n) && n >= 0 && n < 60))]; if (name && occ.length) out[name] = occ; } return out; };
  const sidingPlan = p => ({ in: sidingCounts(p?.in), out: sidingCounts(p?.out), picks: { in: sidingPicks(p?.picks?.in), out: sidingPicks(p?.picks?.out) } });
  // Which copies of each card move: the picked copies first, then the default ones (the first copies of a Side Deck card,
  // the last copies of a Main or Extra Deck card). Indexes into list.
  function sidingChosen(list, counts, picks, fromEnd, nameOf) {
    const byName = new Map(), chosen = new Set();
    list.forEach((card, i) => { const n = nameOf(card); (byName.get(n) || byName.set(n, []).get(n)).push(i); });
    for (const [name, count] of Object.entries(counts || {})) {
      const at = byName.get(name) || [], take = Math.min(count, at.length), mine = [];
      for (const occ of picks?.[name] || []) if (occ < at.length && !mine.includes(occ) && mine.length < take) mine.push(occ);
      const order = at.map((_, o) => o); if (fromEnd) order.reverse();
      for (const occ of order) { if (mine.length >= take) break; if (!mine.includes(occ)) mine.push(occ); }
      for (const occ of mine) chosen.add(at[occ]);
    }
    return chosen;
  }
  function sidingPatterns(deckName) {
    const list = sidingStore()[deckName]?.matchups;
    return (Array.isArray(list) ? list : []).filter(m => m && typeof m === 'object' && m.id).slice(0, SIDING_MATCHUPS).map(m => ({
      id: String(m.id), label: String(m.label || '').slice(0, 40), note: String(m.note || '').slice(0, 160),
      card: m.card?.name ? { id: m.card.id ?? null, name: String(m.card.name) } : null,
      first: sidingPlan(m.first || m), second: sidingPlan(m.second || m),
    }));
  }
  function saveSidingPatterns(deckName, matchups) {
    const all = sidingStore();
    if (matchups.length) all[deckName] = { matchups }; else delete all[deckName];
    try { localStorage.setItem(SIDING_KEY, JSON.stringify(all)); return true; } catch { return false; }
  }
  const sidingName = m => m.label || m.card?.name || 'Unnamed matchup';
  const sidingPlanEmpty = p => !Object.keys(p.in).length && !Object.keys(p.out).length;
  const sidingEmpty = m => !m.label && !m.card && !m.note && sidingPlanEmpty(m.first) && sidingPlanEmpty(m.second);
  // A Side Deck card that goes to the Extra Deck when sided in (DuelingBook's own test where it has one).
  function sidingIsExtra(card) {
    try { if (typeof window.isExtraDeckCard === 'function') return !!window.isExtraDeckCard(card); } catch { /* The catalog's frame below. */ }
    return /^(Fusion|Synchro|Xyz|Link)$/.test(card?.data?.('monster_color') || '');
  }
  // The deck in the constructor: per list, each card's name, id and whether it belongs in the Extra Deck.
  function sidingDeck() {
    const read = (list, extra) => (Array.isArray(window[list]) ? window[list] : []).map(card => {
      const name = card?.data?.('name'); return name ? { name, id: card.data('id'), extra: extra ?? sidingIsExtra(card) } : null;
    }).filter(Boolean);
    return { main: read('deck_filled_arr', false), extra: read('extra_filled_arr', true), side: read('side_filled_arr') };
  }
  // A matchup against the deck: each planned card with its copies and how many the deck has, the totals, the deck sizes
  // after siding, and what keeps it from being sided as planned. reverse: the plan read backwards (back to game 1).
  function sidingCheck(matchup, deck, reverse = false) {
    const pool = list => { const map = new Map(); for (const c of list) { const e = map.get(c.name) || { n: 0, id: c.id, extra: !!c.extra }; e.n++; map.set(c.name, e); } return map; };
    const side = pool(deck.side), kept = pool([...deck.main, ...deck.extra]);
    const rows = (plan, from) => Object.entries(plan).map(([name, n]) => {
      const e = from.get(name), have = e?.n || 0;
      return { name, n, have, id: e?.id ?? null, extra: !!e?.extra, problem: !have ? 'missing' : have < n ? 'short' : '' };
    });
    const inRows = rows(reverse ? matchup.out : matchup.in, side), outRows = rows(reverse ? matchup.in : matchup.out, kept);
    const total = list => list.reduce((s, r) => s + r.n, 0), moved = (list, extra) => list.reduce((s, r) => s + (r.extra === extra ? Math.min(r.n, r.have) : 0), 0);
    const inTotal = total(inRows), outTotal = total(outRows);
    const sizes = {
      main: deck.main.length - moved(outRows, false) + moved(inRows, false),
      extra: deck.extra.length - moved(outRows, true) + moved(inRows, true),
      side: deck.side.length - moved(inRows, true) - moved(inRows, false) + moved(outRows, true) + moved(outRows, false),
    };
    const problems = [];
    if (!inTotal && !outTotal) problems.push({ kind: 'empty', text: 'Pick the cards to side in and the cards to take out.' });
    for (const r of inRows) if (r.problem) problems.push({ kind: r.problem, name: r.name, text: r.problem === 'missing' ? `${r.name}: not in your Side Deck` : `${r.name}: ${r.n} planned, ${r.have} in your Side Deck` });
    for (const r of outRows) if (r.problem) problems.push({ kind: r.problem, name: r.name, text: r.problem === 'missing' ? `${r.name}: not in your Main or Extra Deck` : `${r.name}: ${r.n} planned, ${r.have} in your deck` });
    if (inTotal !== outTotal) problems.push({ kind: 'balance', text: inTotal > outTotal ? `Take out ${inTotal - outTotal} more (${inTotal} in, ${outTotal} out)` : `Side in ${outTotal - inTotal} more (${inTotal} in, ${outTotal} out)` });
    else if (!problems.length) for (const [key, label] of [['main', 'Main Deck'], ['extra', 'Extra Deck'], ['side', 'Side Deck']]) {
      // Konami's rule for siding between games: the Main Deck and the Extra Deck keep their sizes, so a Main Deck card goes
      // out only for a Main Deck card, an Extra Deck card for an Extra Deck card.
      if (key !== 'side' && sizes[key] !== deck[key].length) { problems.push({ kind: 'size', text: `${label} would have ${sizes[key]} cards: it must stay at ${deck[key].length} (as many ${label} cards in as out)` }); continue; }
      const [min, max] = SIDING_LIMITS[key];
      if (sizes[key] > max || sizes[key] < min) problems.push({ kind: 'size', text: `${label} would have ${sizes[key]} cards (${min ? `${min} to ` : 'at most '}${max})` });
    }
    return { inRows, outRows, inTotal, outTotal, sizes, problems, ok: !problems.length };
  }
  // The three lists [main, side, extra] after siding: the first copies of a Side Deck card go in, the last copies of a
  // Main or Extra Deck card go out (the deck keeps its order). A moved card goes after the last copy of the same card in
  // its new list, else at its end, so siding back gives the order of game 1 whenever a copy stayed.
  // Siding in, the copies picked by a click move (sidingChosen); siding back, the copies that came in (the last ones).
  function sidingLists(lists, matchup, reverse, nameOf, isExtra) {
    const [main, side, extra] = lists, ins = reverse ? matchup.out : matchup.in, outs = reverse ? matchup.in : matchup.out, picks = reverse ? {} : matchup.picks || {};
    const split = (list, chosen, offset = 0) => [list.filter((_, i) => chosen.has(i + offset)), list.filter((_, i) => !chosen.has(i + offset))];
    const fromSide = sidingChosen(side, ins, picks.in, false, nameOf), fromKept = sidingChosen([...main, ...extra], outs, picks.out, true, nameOf);
    const [goingIn, sideLeft] = split(side, fromSide), [mainOut, mainLeft] = split(main, fromKept), [extraOut, extraLeft] = split(extra, fromKept, main.length);
    const place = (list, cards) => {
      const out = [...list];
      for (const card of cards) { const at = out.map(nameOf).lastIndexOf(nameOf(card)); out.splice(at < 0 ? out.length : at + 1, 0, card); }
      return out;
    };
    return [place(mainLeft, goingIn.filter(c => !isExtra(c))), place(sideLeft, [...mainOut, ...extraOut]), place(extraLeft, goingIn.filter(c => isExtra(c)))];
  }
  // A matchup against the deck as it is now. sided: the deck is already sided for it (the plan only fits backwards);
  // the plan is then checked against the deck as it was in game 1.
  function sidingState(matchup, deck = sidingDeck()) {
    const check = sidingCheck(matchup, deck);
    if (check.ok || !sidingCheck(matchup, deck, true).ok) return { check, sided: false, deck };
    const [main, side, extra] = sidingLists([deck.main, deck.side, deck.extra], matchup, true, c => c.name, c => c.extra);
    const before = { main, side, extra };
    return { check: sidingCheck(matchup, before), sided: true, deck: before };
  }

  // Opening odds before and after siding (user, 2026-11-10: the two menus work together). The roles are the opening
  // odds menu's own, per deck (dbetter-deck-odds), and Side Deck cards can have them too. A card without roles of its
  // own in this deck takes those it has in your other decks, as in that menu. The score is that menu's chosen condition,
  // going first (5 cards) and second (6), averaged.
  function sidingOddsMarks(deckName) {
    const own = { ...oddsMarks()[deckName] || {} };
    for (const [key] of ODDS_ROLES) own[key] = Array.isArray(own[key]) ? [...own[key]] : [];
    own.pairs = own.pairs && typeof own.pairs === 'object' ? own.pairs : {};
    own.conditions = (Array.isArray(own.conditions) ? own.conditions : []).filter(c => Array.isArray(c?.rule) && c.rule.length && c.rule.every(([role, op]) => ODDS_ROLES.some(([key]) => key === role) && (role !== 'starters' || op === 'min')));
    const known = new Set(Array.isArray(own.known) ? own.known : [...ODDS_ROLES.flatMap(([key]) => own[key]), ...Object.keys(own.pairs)]);
    let library = {}; try { library = JSON.parse(localStorage.getItem(CARD_ROLES_KEY) || '{}') || {}; } catch { /* No roles from other decks. */ }
    return { own, known, library };
  }
  function sidingRolesOf(marks, cardName) {
    const mine = ODDS_ROLES.map(([key]) => key).filter(key => marks.own[key].includes(cardName));
    if (mine.length || marks.known.has(cardName)) return mine;
    return ODDS_ROLES.map(([key]) => key).filter(key => marks.library[cardName]?.roles?.includes(key));
  }
  // Sets one role of a card for this deck, in the opening odds menu's storage; as there, roles set by hand become the
  // card's roles for your other decks too.
  function setSidingRole(deckName, cardName, key, on) {
    const marks = sidingOddsMarks(deckName), all = oddsMarks(), own = all[deckName] && typeof all[deckName] === 'object' ? all[deckName] : {};
    const roles = new Set(sidingRolesOf(marks, cardName)); if (on) roles.add(key); else roles.delete(key);
    for (const [role] of ODDS_ROLES) { const list = (Array.isArray(own[role]) ? own[role] : []).filter(n => n !== cardName); if (roles.has(role)) list.push(cardName); own[role] = list; }
    // The roles are now the player's own: Suggest's reason no longer applies.
    if (own.why && typeof own.why === 'object') delete own.why[cardName];
    // A card new to this deck takes its 🔗 partners from your other decks too, as the opening odds menu does (else it
    // would become a one-card Starter here, and lose its partners for the other decks below).
    const inherited = !marks.known.has(cardName) && marks.library[cardName]?.pairs;
    if (Array.isArray(inherited) && inherited.length && !own.pairs?.[cardName]) own.pairs = { ...own.pairs && typeof own.pairs === 'object' ? own.pairs : {}, [cardName]: [...inherited] };
    own.known = [...new Set([...marks.known, cardName])]; all[deckName] = own;
    try { localStorage.setItem(ODDS_KEY, JSON.stringify(all)); } catch { return; }
    const lib = marks.library, pairs = own.pairs?.[cardName];
    if (roles.size || pairs) lib[cardName] = { roles: [...roles], ...pairs ? { pairs } : {} }; else delete lib[cardName];
    try { localStorage.setItem(CARD_ROLES_KEY, JSON.stringify(lib)); } catch { /* This deck keeps them. */ }
  }
  // A Main Deck (card names): how many cards play each role, and the score (null without any role).
  function sidingStability(marks, names) {
    const counts = new Map(); for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
    const own = { pairs: {} }; for (const [key] of ODDS_ROLES) own[key] = [];
    for (const cardName of counts.keys()) {
      for (const key of sidingRolesOf(marks, cardName)) own[key].push(cardName);
      const pairs = marks.own.pairs[cardName] || (!marks.known.has(cardName) && marks.library[cardName]?.pairs);
      if (Array.isArray(pairs) && pairs.length) own.pairs[cardName] = pairs;
    }
    const entries = [...counts].map(([name, n]) => ({ name, n })), classes = oddsClasses(entries, own);
    const roles = Object.fromEntries(ODDS_ROLES.map(([key]) => [key, entries.reduce((s, e) => s + (own[key].includes(e.name) ? e.n : 0), 0)]));
    const rule = [...ODDS_BUILT_IN.map(([id, r]) => ({ id, rule: r })), ...marks.own.conditions].find(r => r.id === marks.own.score)?.rule || ODDS_BUILT_IN[0][1];
    if (!classes.length || !names.length) return { roles, rule, score: null };
    const first = handChances(classes, names.length, 5, [rule])[0], second = handChances(classes, names.length, 6, [rule])[0];
    return { roles, rule, score: first == null || second == null ? null : { first, second, both: (first + second) / 2 } };
  }
  // A matchup's odds in game 1 and after siding (only for a plan that can be sided).
  function sidingOddsChange(matchup, state, marks) {
    const before = sidingStability(marks, state.deck.main.map(c => c.name));
    const after = state.check.ok ? sidingStability(marks, sidingLists([state.deck.main, state.deck.side, state.deck.extra], matchup, false, c => c.name, c => c.extra)[0].map(c => c.name)) : null;
    return { before, after };
  }
  const sidingPct = v => v == null ? '–' : (v * 100).toFixed(1).replace(/\.0$/, '') + '%';
  // "1+ play: 82.1% → 85.3%" for the order's hand (5 cards going first, 6 going second) and the change in points, or
  // null when no card of the deck has a role.
  function sidingOddsText({ before, after }, order = 'first') {
    const at = s => s?.score ? s.score[order] : null, was = at(before), now = at(after);
    if (was == null && now == null) return null;
    const head = ruleText(before.rule) + ': ';
    if (now == null) return { text: head + sidingPct(was) + ' in game 1', delta: null };
    return { text: head + sidingPct(was) + ' → ' + sidingPct(now), delta: was == null ? null : now - was };
  }
  const sidingPoints = d => (d > 0.0005 ? '+' : d < -0.0005 ? '−' : '±') + Math.abs(d * 100).toFixed(1);
  // The last Side in made from this menu, per deck name: the matchup, the plan and the deck it gave (DuelingBook's card
  // ids, as ↶ Undo compares decks). The deck is sided for that plan as long as it is that deck; a plan whose cards keep
  // copies in the Side Deck still fits forwards, so the deck alone cannot tell. Without such a record, a deck that
  // only fits a plan backwards counts as sided for it (sided by hand).
  const SIDED_KEY = 'dbetter-deck-sided';
  function sidedRecord(deckName) { try { const r = JSON.parse(localStorage.getItem(SIDED_KEY) || '{}')?.[deckName]; return r && typeof r === 'object' ? r : null; } catch { return null; } }
  function setSidedRecord(deckName, record) {
    let all = {}; try { all = JSON.parse(localStorage.getItem(SIDED_KEY) || '{}') || {}; } catch { /* Start over. */ }
    if (record) all[deckName] = record; else delete all[deckName];
    try { localStorage.setItem(SIDED_KEY, JSON.stringify(all)); } catch { /* Kept for this page: inferred from the deck. */ }
  }
  // all: the deck's matchups. Sided for another one (other), every plan is read against that one's game 1 deck.
  function sidingStates(matchup, deck = sidingDeck(), deckName = null, all = []) {
    const record = deckName != null ? sidedRecord(deckName) : null;
    if (record && record.signature === deckSignature() && SIDING_ORDERS.some(([key]) => key === record.order)) {
      const sided = record.id !== matchup.id && all.find(m => m.id === record.id);
      if (sided) {
        const [main, side, extra] = sidingLists([deck.main, deck.side, deck.extra], sided[record.order], true, c => c.name, c => c.extra), before = { main, side, extra };
        return { states: Object.fromEntries(SIDING_ORDERS.map(([key]) => [key, { check: sidingCheck(matchup[key], before), sided: false, deck: before }])), sidedFor: null, other: { matchup: sided, order: record.order } };
      }
      if (record.id !== matchup.id) return { states: Object.fromEntries(SIDING_ORDERS.map(([key]) => [key, { check: sidingCheck(matchup[key], deck), sided: false, deck }])), sidedFor: null };
      const [main, side, extra] = sidingLists([deck.main, deck.side, deck.extra], matchup[record.order], true, c => c.name, c => c.extra), before = { main, side, extra };
      return { states: Object.fromEntries(SIDING_ORDERS.map(([key]) => [key, { check: sidingCheck(matchup[key], before), sided: key === record.order, deck: before }])), sidedFor: record.order };
    }
    const states = Object.fromEntries(SIDING_ORDERS.map(([key]) => [key, sidingState(matchup[key], deck)]));
    const sidedFor = SIDING_ORDERS.map(([key]) => key).find(key => states[key].sided) || null;
    if (sidedFor) for (const [key] of SIDING_ORDERS) if (!states[key].sided) states[key] = { check: sidingCheck(matchup[key], states[sidedFor].deck), sided: false, deck: states[sidedFor].deck };
    return { states, sidedFor };
  }
  // Swaps the cards in the constructor; '' when done, or why not. The deck before goes on the Undo stack.
  function applySiding(matchup, reverse = false) {
    if (!undoReady()) return 'Open the deck in the deck constructor first.';
    if (nativeBusy()) return 'Wait until DuelingBook has finished saving or loading the deck.';
    const check = sidingCheck(matchup, sidingDeck(), reverse); if (!check.ok) return check.problems[0].text;
    hookDeckChanges(); refreshUndo();
    const nameOf = card => card.data('name');
    const next = sidingLists(deckLists().map(([list]) => [...window[list] || []]), matchup, reverse, nameOf, sidingIsExtra);
    const want = next.map(list => list.map(card => card.data('id')).join(',')).join('|'), before = deckSnapshot();
    const rebuild = lists => {
      undo.restoring = true;
      try { window.clearDeck(true); window.loading_deck = true; deckLists().forEach(([, add], i) => { for (const card of lists[i]) window[add](card); }); }
      finally { window.loading_deck = false; undo.restoring = false; }
      window.initializeDeckCards?.(); window.countMain?.(); window.countSide?.(); window.countExtra?.(); window.countPoints?.();
    };
    rebuild(next.map(list => list.map(card => { const copy = window.newCardFront(); copy.copyCard(card); return copy; })));
    if (deckSignature() !== want) { rebuild(before.lists); refreshUndo(); return 'DuelingBook refused a card; the deck is unchanged.'; }
    window.setUnsavedChanges?.();
    // DuelingBook's own Clear Deck → Undo must not bring back an older deck afterwards.
    window.tempMainState = []; window.tempSideState = []; window.tempExtraState = [];
    const clear = document.querySelector('#deck_constructor #clear_btn');
    if (clear) window.jQuery ? window.jQuery(clear).val('Clear Deck') : clear.value = 'Clear Deck';
    if (before.deck !== undo.deck) undo.stack.length = 0;
    undo.stack.push(before); undo.deck = before.deck; undo.recorded = undo.gesture;
    if (undo.stack.length > UNDO_LIMIT) undo.stack.shift();
    refreshUndo(); return '';
  }

  // Side plans between the games of a match (user, 2026-11-13): on DuelingBook's siding screen, a saved plan of this
  // deck (Siding patterns) is played through DuelingBook's own siding, as the player would do it: its cards are clicked
  // one by one (DuelingBook's sidingClick marks them), then Swap Cards sends the swap to the server. Done Siding stays the
  // player's. DuelingBook's siding uses the constructor's lists (deck_filled_arr, side_filled_arr, extra_filled_arr, the
  // fronts in deck_arr, side_arr, extra_arr) with currentLabel 'siding' (read in its client code, 2026-11-13).
  const DUEL_SIDE_STEP_MS = 160, DUEL_SIDE_WAIT_MS = 6000;
  // duelSideDone: the plan last played here and the deck it gave, so the same plan is not played twice.
  // duelSideSeen: the deck the open panel was drawn for; a change (Reset Deck, a swap by hand) redraws it.
  let duelSideButton = null, duelSidePanel = null, duelSideRun = 0, duelSideStatus = '', duelSideDone = null, duelSideSeen = '', duelSideBusy = false;
  const duelSideSignature = () => ['deck_filled_arr', 'side_filled_arr', 'extra_filled_arr'].map(list => (window[list] || []).map(c => c?.data?.('name')).join(',')).join('|');
  const nativeVisible = node => !!node && node.isConnected && getComputedStyle(node).display !== 'none' && getComputedStyle(node).visibility !== 'hidden' && !!node.offsetWidth;
  function duelSideReady() {
    return window.currentLabel === 'siding' && !!window.duelist && !window.replay && typeof window.swapCardsE === 'function' &&
      Array.isArray(window.deck_filled_arr) && window.deck_filled_arr.length > 0 && nativeVisible(document.getElementById('done_siding_btn'));
  }
  const duelSideDeckName = () => window.deck?.data || 'This deck';
  // The fronts to click for a plan: the Side Deck cards that go in and the Main/Extra Deck cards that go out, the same
  // copies as Side in would move in the constructor (sidingChosen). Pairs, an out then an in, so it reads as swaps.
  function duelSideTargets(plan) {
    const nameOf = card => card?.data?.('name');
    const main = [...window.deck_filled_arr || []], side = [...window.side_filled_arr || []], extra = [...window.extra_filled_arr || []];
    const fromSide = [...sidingChosen(side, plan.in, plan.picks?.in, false, nameOf)].sort((a, b) => a - b).map(i => window.side_arr?.[i]);
    const fromKept = [...sidingChosen([...main, ...extra], plan.out, plan.picks?.out, true, nameOf)].sort((a, b) => a - b)
      .map(i => i < main.length ? window.deck_arr?.[i] : window.extra_arr?.[i - main.length]);
    const out = [];
    for (let i = 0; i < Math.max(fromSide.length, fromKept.length); i++) out.push(fromKept[i], fromSide[i]);
    return out.filter(Boolean);
  }
  // The filled card behind a front, and whether DuelingBook has it marked.
  function duelSideClicked() {
    const marked = [];
    for (const [fronts, filled] of [['deck_arr', 'deck_filled_arr'], ['side_arr', 'side_filled_arr'], ['extra_arr', 'extra_filled_arr']]) {
      (window[filled] || []).forEach((card, i) => { if (card?.data?.('clicked') && window[fronts]?.[i]) marked.push(window[fronts][i]); });
    }
    return marked;
  }
  const duelSideClick = front => { if (typeof front?.trigger === 'function') front.trigger('click'); else front?.[0]?.click?.(); };
  // What a plan would do now: '' when it can be played, else why not (the deck already sided for it included).
  function duelSideProblem(plan, matchup = null, order = '') {
    if (sidingPlanEmpty(plan)) return 'No plan yet';
    if (duelSideDone && duelSideDone.signature === duelSideSignature()) {
      if (matchup && duelSideDone.id === matchup.id && duelSideDone.order === order) return 'Sided ✓';
      return 'Sided for ' + duelSideDone.name + ': Reset first';
    }
    const deck = sidingDeck(), check = sidingCheck(plan, deck);
    if (check.ok) return '';
    if (sidingCheck(plan, deck, true).ok) return 'Already sided';
    return check.problems[0]?.text || 'Does not fit this deck';
  }
  function stopDuelSide() { duelSideRun++; }
  async function playDuelSide(matchup, order) {
    const plan = matchup[order], run = ++duelSideRun, title = sidingName(matchup) + ', ' + (order === 'first' ? 'going first' : 'going second');
    const say = text => { duelSideStatus = text; renderDuelSide(); };
    const alive = () => run === duelSideRun && duelSideReady();
    const problem = duelSideProblem(plan, matchup, order); if (problem) { say(problem); return false; }
    // Cards the player had marked are unmarked first, with DuelingBook's own click.
    for (const front of duelSideClicked()) duelSideClick(front);
    const targets = duelSideTargets(plan);
    duelSideBusy = true; say('Siding ' + title + '…');
    try { return await sideCards(); } finally { duelSideBusy = false; renderDuelSide(); }
    async function sideCards() {
      for (const front of targets) {
        if (!alive()) return false;
        duelSideClick(front);
        await new Promise(done => setTimeout(done, DUEL_SIDE_STEP_MS));
      }
      if (!alive()) return false;
      const swap = document.getElementById('swap_btn');
      // The very cards of the plan, not only as many: the player may have changed a mark meanwhile (audit, 2026-11-28).
      const marked = duelSideClicked();
      if (!swap || swap.disabled || marked.length !== targets.length || !targets.every(front => marked.includes(front))) {
        for (const front of duelSideClicked()) duelSideClick(front);
        say('DuelingBook did not take these cards: nothing was swapped.'); return false;
      }
      swap.click();
      // DuelingBook redraws the lists once the server has swapped them (its "Swap cards" answer).
      const until = Date.now() + DUEL_SIDE_WAIT_MS;
      while (Date.now() < until) {
        await new Promise(done => setTimeout(done, 150));
        if (run !== duelSideRun) return false;
        if (sidingCheck(plan, sidingDeck(), true).ok && !duelSideClicked().length) {
          duelSideDone = { id: matchup.id, order, name: sidingName(matchup), signature: duelSideSignature() };
          say('✓ Sided: ' + title + '. Check it, then Done Siding.'); return true;
        }
      }
      say('No answer from DuelingBook yet: check the deck before Done Siding.'); return false;
    }
  }
  function closeDuelSide() {
    duelSidePanel?.remove(); duelSidePanel = null; duelSideButton?.setAttribute('aria-expanded', 'false');
  }
  function renderDuelSide() {
    const panel = duelSidePanel; if (!panel) return;
    const name = duelSideDeckName(), matchups = sidingPatterns(name);
    duelSideSeen = duelSideSignature(); panel.replaceChildren();
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close side plans');
    close.onclick = () => { closeDuelSide(); duelSideButton?.focus(); };
    header.append(element('strong', 'Side plans · ' + name), close);
    panel.append(header);
    if (!matchups.length) {
      panel.append(element('p', 'No siding pattern for this deck yet. Make them in the Deck Constructor with ⇄ Siding patterns.', 'dblite-odds-note'));
      return;
    }
    panel.append(element('p', 'Pick a plan: Spellspeed clicks its cards and presses Swap Cards. Done Siding stays yours.', 'dblite-odds-note'));
    const list = element('div', '', 'dblite-duel-side-list');
    for (const m of matchups) {
      const row = element('div', '', 'dblite-duel-side-row'), box = element('span', '', 'dblite-siding-art');
      const known = m.card && (catalogCard(m.card.id, m.card.name) || m.card);
      const safe = known?.id != null ? window.DBLiteRules?.pageImage(imageUrl(known)) : null;
      if (safe) { const img = element('img'); img.alt = ''; img.src = safe; img.onerror = () => img.remove(); box.append(img); } else box.textContent = '?';
      const text = element('span', '', 'dblite-duel-side-text'), orders = element('span', '', 'dblite-duel-side-orders');
      text.append(element('strong', sidingName(m)));
      if (m.note) text.append(element('small', m.note));
      for (const [key, label] of SIDING_ORDERS) {
        const plan = m[key], problem = duelSideProblem(plan, m, key), go = element('button', '', 'dblite-duel-side-go'); go.type = 'button';
        const check = sidingCheck(plan, sidingDeck());
        go.append(element('b', label));
        if (!problem) go.append(element('span', `+${check.inTotal} −${check.outTotal}`));
        else go.append(element('small', problem));
        go.disabled = !!problem || duelSideBusy;
        const cards = [...Object.entries(plan.in).map(([n, k]) => `+${k} ${n}`), ...Object.entries(plan.out).map(([n, k]) => `−${k} ${n}`)].join('\n');
        go.title = (problem ? problem + '\n' : '') + (cards || 'No plan yet');
        go.onclick = () => playDuelSide(m, key);
        orders.append(go);
      }
      text.append(orders); row.append(box, text); list.append(row);
    }
    panel.append(list);
    if (duelSideStatus) panel.append(element('p', duelSideStatus, 'dblite-duel-side-status'));
  }
  function placeDuelSide() {
    if (!duelSidePanel || !duelSideButton) return;
    const r = duelSideButton.getBoundingClientRect(), w = duelSidePanel.offsetWidth || 340, h = duelSidePanel.offsetHeight || 200;
    duelSidePanel.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    duelSidePanel.style.top = Math.max(8, Math.min(r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8, innerHeight - h - 8)) + 'px';
  }
  function showDuelSide() {
    if (duelSidePanel) { closeDuelSide(); return; }
    duelSideStatus = '';
    const panel = duelSidePanel = element('section', '', 'dblite-solo-settings dblite-duel-side');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Side plans'); duelSideButton?.setAttribute('aria-expanded', 'true');
    document.body.append(panel); renderDuelSide(); placeDuelSide();
  }
  // The ⇄ Side plan button, above DuelingBook's Swap Cards and with its look, while the player is siding. z-index 1: over
  // the Watchers box and the avatar beside it (z auto, seen live 2026-11-13), under DuelingBook's dim and dialogs (40, 45).
  // Above Swap Cards, moved up past whatever is there: the Watchers box, the Mathematician (DuelingBook's sort button, a
  // button of its own: user, 2026-11-13) and the avatar. Obstacles: visible elements laid out in the same box as Swap
  // Cards, smaller than a panel, that the button would overlap.
  function duelSideTop(swap) {
    const parent = swap.offsetParent, w = swap.offsetWidth, h = swap.offsetHeight, left = swap.offsetLeft, gap = 6;
    const boxes = parent ? [...parent.querySelectorAll('*')].filter(n => n !== duelSideButton && n !== swap && n.offsetParent === parent && n.offsetWidth && n.offsetHeight &&
      n.offsetWidth < 400 && n.offsetHeight < 400 && !n.contains(swap) && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).pointerEvents !== 'none' &&
      n.offsetLeft < left + w && n.offsetLeft + n.offsetWidth > left && n.offsetTop < swap.offsetTop) : [];
    let top = swap.offsetTop - h - gap;
    for (let i = 0; i < 12; i++) {
      const hit = boxes.find(n => n.offsetTop < top + h && n.offsetTop + n.offsetHeight > top);
      if (!hit) break;
      top = hit.offsetTop - h - gap;
    }
    return Math.max(0, top);
  }
  function duelSideControls() {
    const swap = document.getElementById('swap_btn');
    if (!duelSideReady() || !nativeVisible(swap)) {
      stopDuelSide(); closeDuelSide(); duelSideButton?.remove(); duelSideButton = null; duelSideStatus = ''; return;
    }
    if (!duelSideButton || !duelSideButton.isConnected || duelSideButton.previousElementSibling !== swap) {
      duelSideButton?.remove();
      const b = duelSideButton = element('button', '⇄ Side plan', 'dblite-duel-side-button'); b.type = 'button';
      b.title = 'Side in one of your saved siding patterns for this deck'; b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
      b.onclick = showDuelSide; swap.after(b);
    }
    const b = duelSideButton, css = getComputedStyle(swap);
    for (const prop of ['font-family', 'font-size', 'font-weight', 'color', 'background-color', 'background-image', 'border', 'border-radius', 'box-shadow', 'text-shadow'])
      b.style.setProperty(prop, css.getPropertyValue(prop));
    Object.assign(b.style, { position: 'absolute', left: swap.offsetLeft + 'px', top: duelSideTop(swap) + 'px', width: swap.offsetWidth + 'px', height: swap.offsetHeight + 'px', zIndex: '1' });
    if (duelSidePanel) { if (!duelSideBusy && duelSideSignature() !== duelSideSeen) { duelSideStatus = ''; renderDuelSide(); } placeDuelSide(); }
  }
  document.addEventListener('pointerdown', e => { if (duelSidePanel && !duelSidePanel.contains(e.target) && e.target !== duelSideButton && !e.target.closest?.('#siding')) closeDuelSide(); });

  // Export (user, 2026-11-10): a page to print or save as PDF with the browser's own dialog. First the deck as in game 1
  // (Main, Extra and Side Deck, with the card pictures), then a page per matchup: its card, name and note, and for going
  // first and going second what comes in and goes out, whether it can be sided, and the opening odds. Pictures are
  // DuelingBook's, and its image server lets the page read them, so each page can also be drawn into a picture file: the PDF
  // below is made of those pictures, and Download image / Share images (user, 2026-12-02) hands them over as they are.
  // Spellspeed's icon (icon48.png), inline: the extension's files are not open to the page.
  const SPELLSPEED_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAHUElEQVR4nOxaC2wURRie2WsLFAmUEA0EWjhbNbRXJAi01UArpiUBhKSAAV9EjRCk+IgxJJimEZ8hJgZDQBOjBiIGJNRQQNGWUinxUSpQDBLv0ZOINVgRLLW93szvf3f7mJk97vaOEiThT7fT3Xns98//z//aauQGJ43c4HSTgetNGeQqae1FXwHn5D7GyQTgRON4Q7hGwjzWz8N46a10H/0Va43LuGechnAtL1D2xYGSgkuJ3k/JVdCai95NAKQm8lLgFF8OShsDBJELZLCgX9Y9NZ9zfTz+HQxpmfc2lU347UoY0lahmovelwFoDDzooG2tAJ5ZoAnoYPWWCOPNlkUZyXOFBlYnwpG2CnGgT5pgmdIK4Iydl1oW4cxorfEgtaakhibCkZYE1v7lywUOE4kEGqyd5OQK4GlMEgZoYo0HU2KW5HTm/k6EJS0JIIZiWU0iCKmpy2DpsMKEqCY6M1yVGJXGc66dSoQlLQng+h4DBEhngKjiF3Rc0XkGdqY4sTFDebgjEZa0JIAv98gH1q7zxARPTLCgMA3iPE7jSurw3HxvIixpSQDXLhatDf6E0XY34/0mBHk+js53AaPvY9uo6nrs7AiSEtWK0++TYUlLAsBIYXQHWdQa9TDGZ2+fWNAe6Vt2JrAFWWpHcMOizBHyyW6P+2Fj7oNt/o9RIo/JJpToTMiS4gAdybCkLIGn/vAXg6DDyMRKA3yEdtw56Wcg2ptRBwX0tKfQ/ag4f8jQ3mdwfnd8ayWoF4sahsFngKL+SweTU5c65pIWfgtB/Y7bP6SOUi727SoqQolBrazzRLZOppW6Bgww4B7xpfjXdHXMgYKCfhz4Ava7F7SdGaP2l5S5tyLG05bOi9bHYkLT6I/J8KTMAHCtOHYwzRjm6SU+X6467rMp+Z9i/3caydig9kWlwskqy9pYaiMw0XVkft6FZHhSZgAPlocIEsAodIiL0bfjj6arEMvKhd8GJ6s9B2e7W3AzGkDyC7pH59H7pOqTMgPLg8EcXHy8GS0yo4XF1T8FZqrj66dOOo4S2jZA2JZ46zEt/DzOHxDDEPNsETL4DGRRViR7XMsJUc63Rh+oIPvZizj2nqrWwEK1r7ki34sSfFc+uMb6dPAZwJd4LNC6E+Km9bh70cnAE+qcA7MKziOm11FKm6a1tWXa1uwP1eH8C6pHZ0y7BgywiAdWokvT40YOBHmt8kTXcHXeyJG9G3HciJye0c+pfa0L7/oHmzfUfKB9ad4x4oBSYgAX9iS02xxuywpdrlXnoe0PYfMDbkBt5ZfeW23rcu2IEiOdIQ4pNQY4nRIL1NRMymwBQdrilyU7wYW6XoD9vu5Qdo9t3TCZDKZnjsRWzvQ/JQaW+/15uPhwU/fjpJFolWr2l9y+W5375xj/S3hWQhrJnHNswbhesa9059nRYYBXQNgU4tCERshxMMf60f4TagVaeuIOBjPAa/eV5G9W51U0+aqxSrEqxF2lrZXju8W+aXvPZbOBviacP05KcigdfAbQUBYzBbxg+rbum5lv87j3N/orUWKbNaKVtVbmnhP7Ju88laWF+/fh/ClqPsFC2knikByrUMQDx6s+YGC2o2GGe7UdvLcM2d5OwqSq8YE8v9gXORO3ZGbvpkDKxXDCcGKnVuT6iENyzgBHC6TmtJw0ZAcxXKYUxLEVTb8U4tL1uJeLDs11n1DX+jWzcxuCnW8k+MCkTCxpEpMuA4UgW5+jw7J7q3ctpUwcN+froFvjGV+hT3ikaU7+UXWdmXt87yDIZZbHVdNL5wfYMQPVHf5iwqVYxTvs8r9Vun03qaqlcyyWAxsB+IamSvdBdZ2S+s71ANqzks5zsZgVlezgM0CYkANHPS6s21VRJNnz8kOBUeEwNCOonlmt7vds4PcEVgDAq2oIbRW7jHvq+AA7ZoCBEAOhsyIZ4cNif+nRs8NcBA4iuDswjGyuq5OzsJL6wEP44AOpqCUl9lYyk9VPj5MUyJkEwKgDRcVNw6HMtUbXvG+COdl94f0IbroO7vHyPYFRJnOf+5fg8+0YzGlmxU2p/wihdFfH6uRJjEiO/ACC8yixyrrKFv+oyMv7BthibMcKOjxiIAuaShsCe9G6zMC+uXL9SK4XETmmSkn/HTEw72QwB/rYeNED405lIhM1ajhh1UbpVBw/NW7xi9nVxvDoTnMAkZKqkKuPeeziluy2UBuVPTTYKnYg5tJxxkNKB9gRA2Guh9Asfu0SlGqCGRsJ40m8/MEeimNWRwdfhXB1TCOpYvIkux0HDCFSxY3JVgfijI9IwrdmYjtJkZJKABfOAbV2qe4kV5kgin3XPa5RehejWL02ivctJA1KKgFcvx+uULsEG3hiszZyqd0WS1lqSMhHJA1KLoEBvhFBdtt0PsGXGQL2mqf9C431ZQb71nfWTPqQpEGOvlKWH8LyIMuoQkbcFKjL+LJoXOrn0njP1Hs8sgxrn53o51sCa9xBkiZd1WfW/wPd/FeD6003PAP/AQAA//9LEMIfAAAABklEQVQDAATm+oXn7i6zAAAAAElFTkSuQmCC';
  const sidingEscape = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // The odds in the menu and the export can be turned off (user, 2026-11-10: "toggle the statistics on and off").
  const SIDING_ODDS_KEY = 'dbetter-siding-odds';
  function sidingShowOdds() { try { return localStorage.getItem(SIDING_ODDS_KEY) !== 'off'; } catch { return true; } }
  function setSidingShowOdds(on) { try { if (on) localStorage.removeItem(SIDING_ODDS_KEY); else localStorage.setItem(SIDING_ODDS_KEY, 'off'); } catch { /* For this page. */ } }
  // The deck view as it is on screen (user, 2026-11-10: "just the deck view as it is … this is what people will be the
  // most used to seeing"): DuelingBook's Main, Side and Extra Deck boxes, copied with the styles they have on screen (the
  // theme included) and placed as on screen; Spellspeed's own marks and DuelingBook's buttons are left out. Fonts come
  // along as the page's @font-face rules, with absolute addresses. null when the boxes are not on screen.
  const SNAPSHOT_STYLES = ['display', 'position', 'left', 'top', 'right', 'bottom', 'width', 'height', 'box-sizing', 'margin', 'padding',
    'border-width', 'border-style', 'border-color', 'border-radius', 'background-color', 'background-image', 'background-size', 'background-position',
    'background-repeat', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align',
    'text-transform', 'text-shadow', 'text-overflow', 'white-space', 'word-break', 'overflow', 'opacity', 'visibility', 'transform', 'transform-origin',
    'z-index', 'box-shadow', 'filter', 'object-fit', 'vertical-align', 'writing-mode', 'flex-direction', 'align-items', 'justify-content', 'gap',
    // The deck's slot outlines are laid out by a grid (Main) and flex rows (Side, Extra): without these the copy stacked
    // every slot in the first column (user's export, 2026-11-12).
    'grid-template-columns', 'grid-template-rows', 'grid-auto-rows', 'grid-auto-columns', 'grid-auto-flow', 'align-content',
    'flex-grow', 'flex-shrink', 'flex-basis', 'flex-wrap', 'translate', 'scale'];
  // Every address the export reads or writes passes a check first: a data: URL made here, or what DuelingBook's own check
  // accepts (rules.pageImage: https on duelingbook.com or a subdomain, data:image/, blob: or page-relative). Anything
  // else is left out of the export.
  const sidingCssUrl = value => { const safe = /^data:[\w.+-]+\/[\w.+-]+;base64,[\w+/=]*$/.test(value) ? value : window.DBLiteRules?.pageImage(value); return safe ? `url("${safe}")` : ''; };
  const SVG = 'http://www.w3.org/2000/svg';
  const SNAPSHOT_SKIP = '.dblite-siding-mark,.dblite-odds-badge,.dblite-deck-undo,script,style,input,select,textarea,button,iframe';
  function sidingDeckSnapshot() {
    const boxes = ['.deck_bg', '.side_bg', '.extra_bg'].map(s => document.querySelector('#deck_constructor ' + s)).filter(n => n?.offsetWidth);
    if (!boxes.length) return null;
    const rects = boxes.map(n => n.getBoundingClientRect()), k = rects[0].width / boxes[0].offsetWidth || 1;
    const left = Math.min(...rects.map(r => r.left)), top = Math.min(...rects.map(r => r.top));
    const width = (Math.max(...rects.map(r => r.right)) - left) / k, height = (Math.max(...rects.map(r => r.bottom)) - top) / k;
    const copy = node => {
      if (node.nodeType === 3) return document.createTextNode(node.nodeValue);
      if (node.nodeType !== 1 || node.matches(SNAPSHOT_SKIP)) return null;
      const css = getComputedStyle(node); if (css.display === 'none') return null;
      const clone = document.createElement(node.tagName === 'IMG' ? 'img' : node.tagName === 'CANVAS' ? 'span' : 'div');
      if (node.tagName === 'IMG') { const safe = window.DBLiteRules?.pageImage(node.currentSrc || node.src); if (safe) clone.src = safe; clone.alt = ''; }
      clone.setAttribute('style', SNAPSHOT_STYLES.map(p => { const v = css.getPropertyValue(p); return v ? p + ':' + v : ''; }).filter(Boolean).join(';'));
      for (const child of node.childNodes) { const c = copy(child); if (c) clone.append(c); }
      return clone;
    };
    const box = document.createElement('div');
    box.setAttribute('style', 'position:relative;width:' + width + 'px;height:' + height + 'px');
    boxes.forEach((node, i) => { const c = copy(node); if (!c) return; c.style.position = 'absolute'; c.style.left = (rects[i].left - left) / k + 'px'; c.style.top = (rects[i].top - top) / k + 'px'; c.style.right = c.style.bottom = 'auto'; c.style.margin = '0'; box.append(c); });
    const fonts = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules || []) if (rule.type === 5) fonts.push(rule.cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, q, u) => { try { return sidingCssUrl(new URL(u, sheet.href || location.href).href) || all; } catch { return all; } }));
    }
    return { html: box.outerHTML, width, height, fonts: fonts.join('\n') };
  }
  // The export takes the colours of the theme chosen in Spellspeed (user, 2026-11-10: "the full white is a bit harsh … the
  // printed page should match the chosen theme"): the panel, text, muted, accent and "you" colours of the page.
  const SIDING_EXPORT_COLOURS = { bg: ['--ssp-panel', '#eef1f0'], bg2: ['--ssp-panel-2', '#dfe5e2'], text: ['--ssp-text', 'CanvasText'], muted: ['--ssp-muted', '#4c5a5f'],
    accent: ['--ssp-accent', '#1f6e89'], onAccent: ['--ssp-on-accent', '#ffffff'], out: ['--ssp-you', '#b43b42'], line: ['--ssp-line', '#697873'] };
  function sidingExportColours() {
    const css = getComputedStyle(document.documentElement), out = {};
    for (const [key, [variable, fallback]] of Object.entries(SIDING_EXPORT_COLOURS)) {
      const value = css.getPropertyValue(variable).trim();
      out[key] = value && /^[#a-z0-9(),.%\s-]+$/i.test(value) && value !== 'transparent' ? value : fallback;
    }
    return out;
  }
  function sidingPrintHtml(deckName, matchups = sidingPatterns(deckName), shot = null, showOdds = sidingShowOdds()) {
    let deck = sidingDeck();
    // A deck sided from the menu prints as it was in game 1.
    const record = sidedRecord(deckName), sided = record && record.signature === deckSignature() && matchups.find(m => m.id === record.id);
    if (sided && sided[record.order]) { const [main, side, extra] = sidingLists([deck.main, deck.side, deck.extra], sided[record.order], true, c => c.name, c => c.extra); deck = { main, side, extra }; }
    const marks = sidingOddsMarks(deckName), esc = sidingEscape;
    const pic = card => { const known = card && (catalogCard(card.id, card.name) || card); return known?.id != null ? '<img src="' + esc(imageUrl(known)) + '" alt="">' : '<i></i>'; };
    const counted = list => { const map = new Map(); for (const c of list) { const e = map.get(c.name); if (e) e.n++; else map.set(c.name, { ...c, n: 1 }); } return [...map.values()]; };
    const cards = rows => rows.map(r => '<li>' + pic(r) + '<b>' + r.n + '</b><span>' + esc(r.name) + '</span></li>').join('');
    // Without the deck view (not on screen): every copy as a small card drawn from DuelingBook's art (the art only), its frame
    // coloured by its kind and its name on top, in deck order: the Main Deck in rows of 10, the Extra and Side Deck in rows of 15.
    const frameOf = card => card?.card_type === 'Spell' ? 'spell' : card?.card_type === 'Trap' ? 'trap' : String(card?.monster_color || 'effect').toLowerCase().replace(/[^a-z]/g, '') || 'effect';
    const tile = c => {
      const known = catalogCard(c.id, c.name) || c;
      return '<span class="mini ' + esc(frameOf(known)) + '" title="' + esc(c.name) + '"><b>' + esc(c.name) + '</b>' + (known?.id != null ? '<img src="' + esc(imageUrl(known)) + '" alt="">' : '<i></i>') + '</span>';
    };
    const block = (title, list, wide) => list.length ? '<section><h3>' + esc(title) + ' · ' + list.length + '</h3><div class="grid' + (wide ? ' wide' : '') + '">' + list.map(tile).join('') + '</div></section>' : '';
    const game1 = sidingStability(marks, deck.main.map(c => c.name));
    const score = showOdds && game1.score ? '<p class="odds">🎲 ' + esc(ruleText(game1.rule)) + ': ' + sidingPct(game1.score.first) + ' going first, ' + sidingPct(game1.score.second) + ' going second</p>' : '';
    // The deck view shows the deck as it is in the constructor: sided, it says so.
    const shown = shot ? (sided ? 'Deck as sided for ' + esc(sidingName(sided)) + ', ' + esc(SIDING_ORDERS.find(([k]) => k === record.order)[1].toLowerCase()) : 'Deck') : 'Deck as in game 1';
    const deckView = shot ? '<div class="shot" style="zoom:' + Math.min(1.5, 690 / shot.width).toFixed(4) + '">' + shot.html + '</div>'
      : '<div class="lists">' + block('Main Deck', deck.main) + block('Extra Deck', deck.extra, true) + block('Side Deck', deck.side, true) + '</div>';
    const pages = ['<article class="page"><header><h1>' + esc(deckName) + '</h1><p>' + shown + ' · ' + matchups.length + ' siding pattern' + (matchups.length === 1 ? '' : 's') + '</p></header>' + score + deckView + '</article>'];
    for (const m of matchups) {
      const { states } = sidingStates(m, deck, null), halves = [];
      for (const [key, title] of SIDING_ORDERS) {
        const plan = m[key], state = states[key], { check } = state;
        if (sidingPlanEmpty(plan)) { halves.push('<section><h2>' + title + '</h2><p class="none">No plan.</p></section>'); continue; }
        const odds = showOdds && sidingOddsText(sidingOddsChange(plan, state, marks), key);
        const status = check.ok ? '<p class="ok">✓ ' + check.inTotal + ' in, ' + check.outTotal + ' out · Main ' + check.sizes.main + ', Extra ' + check.sizes.extra + ', Side ' + check.sizes.side + '</p>' : '<p class="miss">⚠ ' + check.problems.map(p => esc(p.text)).join(' · ') + '</p>';
        halves.push('<section><h2>' + title + '</h2>' + status +
          '<h3 class="in">+ In · ' + check.inTotal + '</h3><ul class="cards">' + (cards(check.inRows) || '<li class="none">Nothing</li>') + '</ul>' +
          '<h3 class="out">− Out · ' + check.outTotal + '</h3><ul class="cards">' + (cards(check.outRows) || '<li class="none">Nothing</li>') + '</ul>' +
          (odds ? '<p class="odds">🎲 ' + esc(odds.text) + (odds.delta != null ? ' (' + sidingPoints(odds.delta) + ')' : '') + '</p>' : '') + '</section>');
      }
      pages.push('<article class="page"><header class="matchup">' + (m.card ? pic(m.card) : '') + '<div><h1>' + esc(sidingName(m)) + '</h1>' +
        (m.card && m.label ? '<p>' + esc(m.card.name) + '</p>' : '') + (m.note ? '<p class="note">' + esc(m.note) + '</p>' : '') + '</div></header><div class="orders">' + halves.join('') + '</div></article>');
    }
    const c = sidingExportColours();
    // The page is coloured to its edges: no printer margin, 12 mm inside each page instead.
    const css = ':root{--bg:' + c.bg + ';--bg2:' + c.bg2 + ';--text:' + c.text + ';--muted:' + c.muted + ';--accent:' + c.accent + ';--on-accent:' + c.onAccent + ';--out:' + c.out + ';--line:' + c.line + '}' +
      '@page{size:A4;margin:0}*{box-sizing:border-box}html,body{background:var(--bg)}body{margin:0;font:11px/1.35 system-ui,"Segoe UI",sans-serif;color:var(--text);-webkit-print-color-adjust:exact;print-color-adjust:exact}.page{padding:12mm}' +
      '.page{page-break-after:always;break-after:page}.page:last-child{page-break-after:auto;break-after:auto}h1{margin:0;font-size:20px}h2{margin:0 0 4px;font-size:14px;border-bottom:2px solid var(--accent);padding-bottom:2px}' +
      'h3{margin:8px 0 3px;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}h3.in{color:var(--accent)}h3.out{color:var(--out)}header{margin-bottom:8px}header p{margin:2px 0 0;color:var(--muted)}' +
      '.matchup{display:flex;gap:12px;align-items:flex-start}.matchup>img{width:70px;border-radius:3px}.note{font-style:italic}' +
      '.grid{display:grid;grid-template-columns:repeat(10,1fr);gap:3px}.grid.wide{grid-template-columns:repeat(15,1fr);gap:2px}' +
      '.mini{display:flex;flex-direction:column;aspect-ratio:59/86;padding:5% 6%;border-radius:3px;background:#c86f2d;overflow:hidden;box-shadow:inset 0 0 0 1px #0004}' +
      '.mini b{display:block;margin-bottom:5%;padding:1px 2px;border-radius:1px;background:#fffc;color:#111;font:700 5.5px/1.25 system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.grid.wide .mini b{font-size:4.5px}.mini img,.mini i{display:block;width:100%;aspect-ratio:1;object-fit:cover;background:#0003;box-shadow:0 0 0 1px #0005}' +
      '.mini.normal{background:#d6b46a}.mini.ritual{background:#5a7bc6}.mini.fusion{background:#8a4fae}.mini.synchro{background:#d9d9d9}.mini.xyz{background:#2b2b2b}.mini.link{background:#2a5ea8}.mini.token{background:#9a9a9a}' +
      '.mini.spell{background:#1d9c8a}.mini.trap{background:#b03a7f}.mini.xyz b,.mini.link b{background:#fffd}.lists section{break-inside:avoid;margin-bottom:10px}.orders{display:grid;grid-template-columns:1fr 1fr;gap:18px}' +
      'ul.cards{list-style:none;margin:0;padding:0}ul.cards li{display:flex;align-items:center;gap:6px;min-height:24px;break-inside:avoid}ul.cards img,ul.cards i{width:17px;height:24px;object-fit:cover;border-radius:2px;flex:none;background:var(--bg2)}' +
      'ul.cards b{min-width:12px;text-align:right}.none{color:var(--muted)}.ok{color:var(--accent);margin:0}.miss{color:var(--out);margin:0}.odds{margin:6px 0 0}' +
      // On every printed page (a fixed element repeats on each page).
      '.brand{position:fixed;right:12mm;bottom:6mm;display:flex;align-items:center;gap:5px;font-size:9px;color:var(--muted)}.brand img{width:14px;height:14px}' +
      '.shot{margin-top:6px}@media screen{body{max-width:820px;margin:0 auto;padding:16px}}.howto{margin:0 0 14px;padding:10px 14px;border-radius:8px;background:var(--accent);color:var(--on-accent);font-size:13px}@media print{.howto{display:none}}';
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(deckName + ' - siding patterns') + '</title><style>' + (shot?.fonts || '') + css + '</style></head><body>' +
      '<p class="howto">To save it as a PDF: press Ctrl+P (⌘P on a Mac) and choose <b>Save as PDF</b>. You can close this tab afterwards.</p><footer class="brand"><img src="' + SPELLSPEED_ICON + '" alt="">Made with Spellspeed · spellspeed.com' +
      // The colours come from a DBuddy theme when one is on (Spellspeed's tokens follow it): credit it (user, 2026-11-12).
      (window.DBLiteRules?.dbuddy?.().theme ? ' · theme by DBuddy' : '') + '</footer>' + pages.join('') + '</body></html>';
  }
  // Download PDF (user, 2026-11-10: "it automatically triggers the download … save as PDF might be too much for them").
  // Each page of the export is drawn to a picture: its HTML, with every picture and font inlined, inside an SVG
  // foreignObject drawn on a canvas (DuelingBook's image server allows reading its pictures, so the canvas stays
  // readable). The pictures become an A4 PDF, one JPEG per page, written here (PDF 1.4: catalog, pages, one image
  // per page); the browser downloads it. Nothing is printed, and DuelingBook's page keeps running.
  const PDF_PAGE = { width: 794, height: 1123, margin: 45, scale: 2, quality: .85 };
  function sidingPdf(pages) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let size = 0;
    const push = chunk => { const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk; parts.push(bytes); size += bytes.length; };
    const object = (n, body, stream) => {
      offsets[n] = size;
      push(n + ' 0 obj\n' + body + (stream ? '\nstream\n' : '\nendobj\n'));
      if (stream) { push(stream); push('\nendstream\nendobj\n'); }
    };
    push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    const kids = pages.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>');
    pages.forEach((page, i) => {
      const n = 3 + i * 3, draw = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      object(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>');
      object(n + 1, '<< /Length ' + draw.length + ' >>', enc.encode(draw));
      object(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + page.width + ' /Height ' + page.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + page.bytes.length + ' >>', page.bytes);
    });
    const count = 3 + pages.length * 3, xref = size;
    push('xref\n0 ' + count + '\n0000000000 65535 f \n' + offsets.slice(1, count).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    push('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(size); let at = 0; for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }
  const sidingDataUrl = blob => new Promise((done, fail) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.onerror = fail; reader.readAsDataURL(blob); });
  async function sidingPdfPages(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html'), cache = new Map();
    const inline = url => {
      if (!url || url.startsWith('data:')) return Promise.resolve(url);
      const full = new URL(url, location.href).href;
      const safe = window.DBLiteRules?.pageImage(full);
      if (!safe) return Promise.resolve('');
      if (!cache.has(full)) cache.set(full, fetch(safe, { mode: 'cors', credentials: 'omit' }).then(r => r.ok ? r.blob() : null).then(b => b ? sidingDataUrl(b) : '').catch(() => ''));
      return cache.get(full);
    };
    const inlineCss = async css => { let out = css; for (const m of [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)]) { const data = await inline(m[2]); const css = data && sidingCssUrl(data); if (css) out = out.split(m[0]).join(css); } return out; };
    doc.querySelector('.howto')?.remove();
    await Promise.all([...doc.images].map(async img => { const safe = window.DBLiteRules?.pageImage(await inline(img.getAttribute('src'))); if (safe) img.setAttribute('src', safe); else img.removeAttribute('src'); }));
    for (const node of doc.querySelectorAll('[style*="url"]')) node.setAttribute('style', await inlineCss(node.getAttribute('style')));
    const css = await inlineCss([...doc.querySelectorAll('style')].map(s => s.textContent).join('\n'));
    const brand = doc.querySelector('.brand'), { width, height, margin, scale, quality } = PDF_PAGE, out = [], colours = sidingExportColours();
    for (const page of doc.querySelectorAll('article.page')) {
      const holder = document.createElement('div');
      holder.setAttribute('style', 'position:relative;width:' + width + 'px;height:' + height + 'px;box-sizing:border-box;background:' + colours.bg + ';color:' + colours.text + ';font:11px/1.35 "Segoe UI",system-ui,Roboto,Arial,sans-serif;overflow:hidden');
      const style = document.createElement('style'); style.textContent = css + '.brand{position:absolute;right:' + margin + 'px;bottom:' + (margin / 2) + 'px}';
      holder.append(style, document.importNode(page, true));
      if (brand) holder.append(document.importNode(brand, true));
      const svg = '<svg xmlns="' + SVG + '" width="' + width + '" height="' + height + '"><foreignObject width="100%" height="100%">' + new XMLSerializer().serializeToString(holder) + '</foreignObject></svg>';
      const safe = window.DBLiteRules?.pageImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)); if (!safe) throw new Error('Page picture');
      const picture = new Image(); picture.src = safe; await picture.decode();
      const canvas = document.createElement('canvas'); canvas.width = width * scale; canvas.height = height * scale;
      const g = canvas.getContext('2d'); g.fillStyle = colours.bg; g.fillRect(0, 0, canvas.width, canvas.height); g.scale(scale, scale); g.drawImage(picture, 0, 0);
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));
      out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
      await new Promise(done => setTimeout(done, 0));
    }
    return out;
  }
  // The pages as pictures (one JPEG each), shared by the PDF and the images: waits for the deck view's pictures, takes the
  // deck view as it is on screen, draws every page.
  async function sidingRenderedPages(deckName) {
    const loading = [...document.querySelectorAll('#deck_constructor :is(.deck_bg,.side_bg,.extra_bg) img')].filter(img => !img.complete);
    await Promise.race([Promise.all(loading.map(img => new Promise(done => { img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true }); }))), new Promise(done => setTimeout(done, 3000))]);
    const shot = sidingDeckSnapshot();
    // The deck view's fonts travel inline too.
    const pages = await sidingPdfPages(sidingPrintHtml(deckName, undefined, shot));
    if (!pages.length) throw new Error('No page');
    return pages;
  }
  async function downloadSidingPdf(deckName) {
    const pages = await sidingRenderedPages(deckName);
    const url = URL.createObjectURL(new Blob([sidingPdf(pages)], { type: 'application/pdf' }));
    const link = document.createElement('a'); link.href = url; link.download = (deckName.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Deck') + ' - siding patterns.pdf';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return pages.length;
  }
  // Images (user, 2026-12-02: "image export alongside the PDF, easy phone save/share"): the same pages as the PDF, as JPEG files.
  // A phone browser that can share files gets every page as its own picture in one share sheet (Save to Photos, a chat…);
  // chat apps shrink a picture by its longest side, so the pages are not stacked there. Where files cannot be shared (a
  // computer, the Android app's page), one file is saved through the download link (the app turns that into Android's Save
  // as): the page itself, or all the pages stacked in one tall picture, scaled down to what a canvas can hold.
  const IMAGE_LIMITS = { pixels: 16e6, height: 16384 };
  const sidingImageName = deckName => (String(deckName).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Deck') + ' - siding patterns';
  function sidingImageFiles(pages, deckName) {
    const base = sidingImageName(deckName), digits = String(pages.length).length;
    return pages.map((page, i) => new File([page.bytes], base + (pages.length > 1 ? ' ' + String(i + 1).padStart(digits, '0') : '') + '.jpg', { type: 'image/jpeg' }));
  }
  const sidingStitchScale = (width, heights) => { const height = heights.reduce((a, b) => a + b, 0); return Math.min(1, Math.sqrt(IMAGE_LIMITS.pixels / (width * height)), IMAGE_LIMITS.height / height); };
  async function sidingStitchedImage(files) {
    const maps = await Promise.all(files.map(file => createImageBitmap(file)));
    try {
      const width = Math.max(...maps.map(m => m.width)), k = sidingStitchScale(width, maps.map(m => m.height));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(width * k); canvas.height = Math.round(maps.reduce((sum, m) => sum + m.height, 0) * k);
      const g = canvas.getContext('2d'); g.fillStyle = sidingExportColours().bg; g.fillRect(0, 0, canvas.width, canvas.height); g.scale(k, k);
      let y = 0; for (const m of maps) { g.drawImage(m, 0, y); y += m.height; }
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', PDF_PAGE.quality));
      if (!blob) throw new Error('Tall picture');
      return blob;
    } finally { for (const m of maps) m.close?.(); }
  }
  // Sharing only on a touch screen: a computer's share dialog is not what "download" means there.
  function sidingCanShare(files) {
    try { return !!window.matchMedia?.('(pointer: coarse)').matches && typeof navigator.share === 'function' && !!navigator.canShare?.({ files }); } catch { return false; }
  }
  const sidingImagesLabel = () => sidingCanShare([new File([''], 'a.jpg', { type: 'image/jpeg' })]) ? 'Share images' : 'Download image';
  // 'shared', 'saved', 'cancelled', or 'again': the browser wants a fresh tap before it opens the share sheet (drawing the
  // pages took seconds), so the pictures wait for it. A second refusal after a tap saves the file instead.
  async function exportSidingImages(deckName, files, tapped = false) {
    if (sidingCanShare(files)) {
      try { await navigator.share({ files, title: sidingImageName(deckName) }); return 'shared'; }
      catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
        if (error?.name === 'NotAllowedError' && !tapped) return 'again';
      }
    }
    const one = files.length === 1 ? files[0] : new File([await sidingStitchedImage(files)], sidingImageName(deckName) + '.jpg', { type: 'image/jpeg' });
    const url = URL.createObjectURL(one);
    const link = document.createElement('a'); link.href = url; link.download = one.name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  }
  // The print view, if the PDF cannot be made here: in a tab of its own, unlinked from DuelingBook's (noopener), where you print it. Printing from
  // DuelingBook's page itself (the first version, a hidden frame) froze that page while the print dialog was open, and
  // DuelingBook lost its connection (user, 2026-11-10: "it disconnected me and told me lost connection").
  function openSidingExport(deckName) {
    const url = URL.createObjectURL(new Blob([sidingPrintHtml(deckName, undefined, sidingDeckSnapshot())], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    return url;
  }
  function closeSiding() {
    sidingWatch?.(); sidingWatch = null; setSidingSlowDrag(false); sidingUnresize?.(); sidingUnresize = null;
    if (sidingClick) { document.removeEventListener('click', sidingClick, true); document.removeEventListener('pointerdown', sidingPress, true); } sidingClick = sidingPress = null;
    sidingPanel?.remove(); sidingPanel = null; sidingButton?.setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.dblite-siding-mark').forEach(n => n.remove());
  }
  function placeSiding(panel) {
    const dock = oddsDock();
    panel.classList.toggle('dblite-odds-docked', !!dock);
    if (dock) {
      const left = Math.max(8, dock.left), top = Math.max(8, dock.top), right = Math.min(innerWidth - 8, dock.left + dock.width), bottom = Math.min(innerHeight - 8, dock.top + dock.height);
      Object.assign(panel.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' }); return;
    }
    Object.assign(panel.style, { width: '', height: '' });
    const r = anchorRect(sidingButton), width = panel.offsetWidth || 460;
    panel.style.left = Math.max(8, Math.min(r.right, innerWidth - width - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - panel.offsetHeight - 8)) + 'px';
  }
  function showSiding() {
    // The button toggles the menu; a menu no longer on the page is only cleared away.
    if (sidingPanel) { const open = sidingPanel.isConnected; closeSiding(); if (open) return; }
    const name = window.deck?.data || 'This deck';
    closeSoloSettings(); closeDeckChat(); if (oddsPanel) closeOdds();
    const panel = sidingPanel = element('section', '', 'dblite-solo-settings dblite-odds dblite-siding');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Siding patterns'); sidingButton?.setAttribute('aria-expanded', 'true');
    const header = element('header'), close = element('button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close siding patterns');
    close.onclick = () => { closeSiding(); sidingButton?.focus(); };
    const oddsToggle = element('button', '🎲', 'dblite-siding-odds-toggle'); oddsToggle.type = 'button';
    const showToggle = () => { const on = sidingShowOdds(); oddsToggle.setAttribute('aria-pressed', String(on)); oddsToggle.title = on ? 'Hide the opening odds (here and in the export)' : 'Show the opening odds (here and in the export)'; };
    oddsToggle.onclick = () => { setSidingShowOdds(!sidingShowOdds()); showToggle(); if (editing) refresh(); else renderList(); };
    showToggle();
    const tools = element('span', '', 'dblite-siding-header-tools'); tools.append(oddsToggle, close);
    header.append(element('strong', 'Siding patterns · ' + name), tools);
    const body = element('div', '', 'dblite-siding-body');
    panel.append(header, body);
    const matchups = sidingPatterns(name);
    // order: the plan shown, going first or second; kept while the menu is open.
    let editing = null, status = '', order = 'first';
    const save = () => saveSidingPatterns(name, matchups.filter(m => !sidingEmpty(m) || m === editing));
    const art = (card, cls) => {
      const box = element('span', '', cls);
      const known = card && (catalogCard(card.id, card.name) || card);
      const safe = known?.id != null ? window.DBLiteRules?.pageImage(imageUrl(known)) : null;
      if (safe) { const img = element('img'); img.alt = ''; img.loading = 'lazy'; img.src = safe; img.onerror = () => img.remove(); box.append(img); }
      else box.textContent = '?';
      return box;
    };
    const preview = (node, card) => node.addEventListener('mouseenter', () => {
      const full = catalogCard(card.id, card.name);
      if (full && typeof window.previewFront === 'function' && window.jQuery) window.previewFront(window.jQuery('<div>').data({ ...full, effect: full.effect || '', pendulum_effect: full.pendulum_effect || '' }));
    });
    const button = (text, cls, title) => { const b = element('button', text, cls); b.type = 'button'; if (title) b.title = title; return b; };
    // The matchups: each one's card, name and plan.
    function renderList() {
      editing = null; paintMarks(null, false); setSidingSlowDrag(false);
      const hint = element('p', 'For each deck you face in best-of-3: the cards you side in from your Side Deck and the ones you take out. Saved in this browser for this deck.', 'dblite-odds-note');
      const list = element('div', '', 'dblite-siding-list');
      const deck = sidingDeck(), marks = sidingOddsMarks(name);
      for (const m of matchups) {
        const { states, sidedFor } = sidingStates(m, deck, name, matchups), tile = button('', 'dblite-siding-tile');
        const text = element('span', '', 'dblite-siding-tile-text'), top = element('span', '', 'dblite-siding-tile-top');
        top.append(element('strong', sidingName(m)));
        text.append(top);
        const says = [];
        // A line per order: what goes in and out, whether it can be sided, the odds; the cards on the line below.
        for (const [key, title] of SIDING_ORDERS) {
          const state = states[key], { check } = state, sided = sidedFor === key, plan = m[key];
          const line = element('span', '', 'dblite-siding-tile-order'); line.dataset.order = key;
          line.append(element('b', title, 'dblite-siding-tile-when'));
          if (sidingPlanEmpty(plan)) { line.append(element('small', 'no plan yet', 'dblite-siding-tile-none')); text.append(line); says.push(`${title}: no plan`); continue; }
          const mark = element('em', sided ? 'sided now' : check.ok ? '✓' : '⚠', check.ok ? 'dblite-odds-ok' : 'dblite-odds-miss');
          if (sided) mark.title = 'The deck in the constructor is sided for this plan';
          else if (!check.ok) mark.title = check.problems.map(p => p.text).join('\n');
          line.append(element('b', `+${check.inTotal}`, 'dblite-siding-plus'), element('b', `−${check.outTotal}`, 'dblite-siding-minus'), mark);
          const odds = sidingShowOdds() && sidingOddsText(sidingOddsChange(plan, state, marks), key);
          if (odds) {
            const o = element('small', '🎲 ' + odds.text.replace(/^.*?: /, '') + (odds.delta != null ? ` (${sidingPoints(odds.delta)})` : ''), 'dblite-siding-tile-odds');
            o.title = '🎲 ' + odds.text; if (odds.delta != null) o.dataset.trend = odds.delta > 0.0005 ? 'up' : odds.delta < -0.0005 ? 'down' : '';
            line.append(o);
          }
          text.append(line);
          const cards = [check.inRows.length ? 'In: ' + check.inRows.map(r => `${r.n} ${r.name}`).join(', ') : '', check.outRows.length ? 'Out: ' + check.outRows.map(r => `${r.n} ${r.name}`).join(', ') : ''].filter(Boolean).join(' · ');
          if (cards) { const c = element('small', cards, 'dblite-siding-tile-cards'); c.title = cards; text.append(c); }
          says.push(`${title}: ${check.inTotal} in, ${check.outTotal} out`);
        }
        if (m.note) text.append(element('small', m.note, 'dblite-siding-tile-note'));
        tile.setAttribute('aria-label', `${sidingName(m)}. ${says.join('. ')}`);
        tile.append(art(m.card, 'dblite-siding-art'), text);
        tile.onclick = () => renderEdit(m);
        list.append(tile);
      }
      const add = button('+ New matchup', 'dblite-siding-new');
      add.disabled = matchups.length >= SIDING_MATCHUPS;
      const exporting = button('Download PDF', 'dblite-siding-export', 'A PDF file: the deck as shown here, then a page per matchup with its plans for going first and second');
      exporting.disabled = !matchups.length;
      exporting.onclick = async () => {
        save(); exporting.disabled = true; exporting.textContent = 'Making the PDF…';
        let said = 'Downloaded';
        try { await downloadSidingPdf(name); }
        catch (error) { console.warn('Spellspeed siding PDF:', error); openSidingExport(name); said = 'Opened to print'; }
        if (!exporting.isConnected) return;
        exporting.textContent = said; exporting.disabled = false;
        setTimeout(() => { if (exporting.isConnected) exporting.textContent = 'Download PDF'; }, 3000);
      };
      // The same pages as pictures: Share images on a phone (one share sheet with every page), Download image elsewhere.
      const imagesLabel = sidingImagesLabel(), images = button(imagesLabel, 'dblite-siding-images', imagesLabel === 'Share images'
        ? 'Pictures of the same pages: opens your phone\'s share sheet (Save to Photos, a chat…), one picture per page'
        : 'A picture of the same pages (one tall JPEG when there are several), to save or send');
      images.disabled = !matchups.length;
      let ready = null; // The pictures, made and waiting for a tap the browser accepts.
      images.onclick = async () => {
        const tapped = !!ready;
        save(); images.disabled = true;
        let said = '';
        try {
          if (!ready) { images.textContent = 'Making the images…'; ready = sidingImageFiles(await sidingRenderedPages(name), name); }
          const result = await exportSidingImages(name, ready, tapped);
          if (result === 'again') { if (images.isConnected) { images.textContent = 'Share ' + ready.length + ' image' + (ready.length === 1 ? '' : 's'); images.disabled = false; } return; }
          said = result === 'shared' ? 'Shared' : result === 'saved' ? 'Saved' : '';
        } catch (error) { console.warn('Spellspeed siding images:', error); openSidingExport(name); said = 'Opened to print'; }
        ready = null;
        if (!images.isConnected) return;
        images.textContent = said || imagesLabel; images.disabled = false;
        if (said) setTimeout(() => { if (images.isConnected) images.textContent = imagesLabel; }, 3000);
      };
      const actions = element('div', '', 'dblite-siding-actions'); actions.append(add, exporting, images);
      add.onclick = () => { const m = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), label: '', note: '', card: null, first: { in: {}, out: {} }, second: { in: {}, out: {} } }; matchups.push(m); order = 'first'; renderEdit(m, true); };
      const pane = element('div', '', 'dblite-odds-pane');
      pane.append(hint, matchups.length ? list : element('p', 'No matchup yet.', 'dblite-siding-none'), actions);
      body.replaceChildren(pane);
    }
    // One matchup: its card and name, the cards in and out, and the deck's cards to pick them from.
    let refresh = () => {};
    function renderEdit(m, fresh = false) {
      editing = m; status = ''; setSidingSlowDrag(true);
      const leave = () => { if (sidingEmpty(m)) matchups.splice(matchups.indexOf(m), 1); save(); renderList(); };
      const nav = element('div', '', 'dblite-siding-nav'), back = button('‹ Matchups', '', 'Back to the list of matchups'), remove = button('Delete', 'dblite-siding-delete');
      back.onclick = leave;
      let armed = 0;
      remove.onclick = () => {
        if (!armed) { remove.textContent = 'Delete this matchup?'; remove.classList.add('dblite-siding-armed'); armed = setTimeout(() => { armed = 0; remove.textContent = 'Delete'; remove.classList.remove('dblite-siding-armed'); }, 3000); return; }
        clearTimeout(armed); matchups.splice(matchups.indexOf(m), 1); save(); renderList();
      };
      nav.append(back, remove);
      // The opposing deck: a card picked from the catalog by name, and a name for it.
      const head = element('div', '', 'dblite-siding-head'), picture = button('', 'dblite-siding-pick', 'Pick the card that stands for this deck');
      const fields = element('div', '', 'dblite-siding-fields');
      const label = element('input'); label.type = 'text'; label.maxLength = 40; label.value = m.label; label.placeholder = 'Deck you face, e.g. Snake-Eye'; label.setAttribute('aria-label', 'Name of the deck you face');
      const find = element('input'); find.type = 'search'; find.placeholder = m.card ? m.card.name : 'Its card: type a card name'; find.setAttribute('aria-label', 'Card that stands for the deck you face');
      const found = element('div', '', 'dblite-siding-found'); found.hidden = true; found.setAttribute('role', 'listbox');
      const note = element('input'); note.type = 'text'; note.maxLength = 160; note.value = m.note; note.placeholder = 'Note, e.g. their key cards, what to play around'; note.setAttribute('aria-label', 'Note for this matchup');
      const drawPicture = () => { picture.replaceChildren(art(m.card, 'dblite-siding-art dblite-siding-art-big')); if (m.card) preview(picture, m.card); };
      drawPicture(); picture.onclick = () => find.focus();
      label.oninput = () => { m.label = label.value.trim().slice(0, 40); save(); };
      note.oninput = () => { m.note = note.value.trim().slice(0, 160); save(); };
      const choose = card => { m.card = { id: card.id, name: card.name }; find.value = ''; find.placeholder = card.name; found.hidden = true; drawPicture(); save(); label.focus(); };
      find.oninput = () => {
        const q = find.value.trim().toLowerCase(); found.replaceChildren(); found.hidden = q.length < 2; if (found.hidden) return;
        const cards = Array.isArray(window.Cards) ? window.Cards : [], seen = new Set(), starts = [], has = [];
        for (const c of cards) { const n = String(c?.name || '').toLowerCase(); if (!n.includes(q) || seen.has(c.name)) continue; seen.add(c.name); (n.startsWith(q) ? starts : has).push(c); if (starts.length >= 8) break; }
        const hits = [...starts, ...has].slice(0, 8);
        if (!hits.length) { found.append(element('small', 'No card by that name.')); return; }
        for (const c of hits) { const item = button('', 'dblite-siding-found-item'); item.setAttribute('role', 'option'); item.append(art(c, 'dblite-siding-art dblite-siding-art-mini'), element('span', c.name)); item.onclick = () => choose(c); preview(item, c); found.append(item); }
      };
      find.onkeydown = event => {
        if (event.key === 'Enter') { const first = found.querySelector('.dblite-siding-found-item'); if (first) { event.preventDefault(); first.click(); } }
        else if (event.key === 'ArrowDown') { const first = found.querySelector('button'); if (first) { event.preventDefault(); first.focus(); } }
      };
      found.onkeydown = event => {
        const items = [...found.querySelectorAll('button')], i = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); (items[i + (event.key === 'ArrowDown' ? 1 : -1)] || find).focus(); }
      };
      fields.append(label, find, found, note);
      head.append(picture, fields);
      // Going first or going second: the plan shown below. An empty plan can start as a copy of the other one.
      const orders = element('div', '', 'dblite-siding-orders'), copy = button('', 'dblite-siding-copy');
      orders.setAttribute('role', 'tablist'); orders.setAttribute('aria-label', 'Plan for going first or going second');
      const orderButtons = SIDING_ORDERS.map(([key]) => {
        const b = button(''); b.setAttribute('role', 'tab'); b.dataset.order = key;
        b.onclick = () => { if (order === key) return; order = key; status = ''; openTab(); refresh(); };
        orders.append(b); return [b, key];
      });
      copy.onclick = () => { const [, , other] = SIDING_ORDERS.find(([key]) => key === order); m[order] = sidingPlan(m[other]); save(); status = ''; openTab(); refresh(); };
      orders.append(copy);
      // What goes in and out, always in view; the lists to pick from below.
      const summary = element('div', '', 'dblite-siding-summary'), problems = element('div', '', 'dblite-siding-problems'), oddsLine = element('div', '', 'dblite-siding-oddsline');
      const tabs = element('div', '', 'dblite-odds-tabs'), sidePane = element('div', '', 'dblite-odds-pane dblite-siding-pane-in'), mainPane = element('div', '', 'dblite-odds-pane dblite-siding-pane-out');
      tabs.setAttribute('role', 'tablist');
      const tabButtons = [[sidePane, 'Side in'], [mainPane, 'Take out']].map(([pane]) => {
        const b = button(''); b.setAttribute('role', 'tab'); b.onclick = () => showTab(pane); tabs.append(b); return [b, pane];
      });
      const showTab = pane => tabButtons.forEach(([b, p]) => { p.hidden = p !== pane; b.setAttribute('aria-selected', String(p === pane)); });
      const footer = element('div', '', 'dblite-siding-footer'), sideIn = button('Side in', 'dblite-siding-apply'), sideBack = button('Side back to game 1', 'dblite-siding-apply'), said = element('p', '', 'dblite-odds-note');
      said.setAttribute('role', 'status');
      footer.append(sideIn, sideBack, said);
      // sidedFor: the plan the deck is sided for now (this order's or the other's), which Side back reverses.
      // sidedOther: another matchup the deck is sided for ({ matchup, order }); Side back reverses that one.
      let sidedFor = null, sidedOther = null;
      const apply = reverse => {
        const key = reverse && sidedFor ? sidedFor : order, title = SIDING_ORDERS.find(([k]) => k === key)[1].toLowerCase();
        const why = applySiding(reverse && sidedOther ? sidedOther.matchup[sidedOther.order] : m[key], reverse);
        seen = deckSignature();
        if (!why) setSidedRecord(name, reverse ? null : { id: m.id, order: key, signature: seen });
        status = why || (reverse ? `Back to game 1. Not saved: ↶ or Ctrl+Z undoes it.` : `Sided in for ${sidingName(m)}, ${title}. Not saved: ↶ or Ctrl+Z undoes it; Save Deck keeps it.`);
        refresh();
      };
      sideIn.onclick = () => apply(false); sideBack.onclick = () => apply(true);
      // A row per card of the deck (and per planned card no longer in it): − copies +.
      let locked = false, rowMarks = sidingOddsMarks(name);
      const row = (plan, entry, max) => {
        const n = plan[entry.name] || 0, line = element('div', '', 'dblite-siding-row');
        line.dataset.on = String(n > 0); if (!max) line.dataset.gone = 'true'; if (locked) line.dataset.locked = 'true';
        const minus = button('−', '', 'One copy fewer'), plus = button('+', '', 'One copy more'), count = element('output', max ? `${n}/${max}` : `${n}`);
        minus.disabled = !n || locked; plus.disabled = n >= max || locked;
        const set = k => {
          if (k > 0) plan[entry.name] = k; else delete plan[entry.name];
          const p = editing[order], picks = p.picks?.[plan === p.in ? 'in' : 'out'];
          if (picks?.[entry.name] && picks[entry.name].length > k) { if (k > 0) picks[entry.name] = picks[entry.name].slice(0, k); else delete picks[entry.name]; }
          save(); status = ''; refresh();
        };
        minus.onclick = event => { event.stopPropagation(); set(n - 1); };
        plus.onclick = event => { event.stopPropagation(); set(n + 1); };
        const title = element('span', entry.name); title.title = max ? `${entry.name}: ${max} in this deck. Click to add a copy` : `${entry.name}: no longer in this list of the deck`;
        line.onclick = () => { if (max && !locked) set(n >= max ? 0 : n + 1); };
        const roles = element('span', '', 'dblite-siding-roles');
        if (max && sidingShowOdds()) for (const [key, one, , letter, what] of ODDS_ROLES) {
          const on = sidingRolesOf(rowMarks, entry.name).includes(key), toggle = button(letter, '', what);
          toggle.setAttribute('aria-pressed', String(on)); toggle.setAttribute('aria-label', `${one}: ${entry.name}`);
          toggle.onclick = event => { event.stopPropagation(); setSidingRole(name, entry.name, key, !on); refresh(); };
          roles.append(toggle);
        }
        line.append(art(entry, 'dblite-siding-art dblite-siding-art-mini'), title, roles, element('span', '', 'dblite-siding-step'));
        line.lastChild.append(minus, count, plus);
        if (!max) line.lastChild.prepend(element('em', 'not in deck'));
        preview(line, entry);
        return line;
      };
      const unique = list => { const map = new Map(); for (const c of list) { const e = map.get(c.name); if (e) e.n++; else map.set(c.name, { ...c, n: 1 }); } return [...map.values()]; };
      const fill = (pane, groups, plan) => {
        const top = pane.scrollTop; pane.replaceChildren();
        const listed = new Set(groups.flatMap(([, list]) => list.map(c => c.name)));
        const gone = Object.keys(plan).filter(cardName => !listed.has(cardName));
        if (gone.length) { pane.append(element('h3', 'No longer in the deck', 'dblite-odds-heading')); for (const cardName of gone) { const c = catalogCard(null, cardName) || { name: cardName }; pane.append(row(plan, c, 0)); } }
        for (const [title, list] of groups) {
          if (!list.length) continue;
          pane.append(element('h3', title, 'dblite-odds-heading'));
          for (const c of unique(list)) pane.append(row(plan, c, c.n));
        }
        if (!groups.some(([, list]) => list.length)) pane.append(element('p', groups.length === 1 ? 'Your Side Deck is empty: add the cards you side in to it first.' : 'Your deck is empty.', 'dblite-odds-note'));
        else pane.append(element('p', 'Tip: click a card in the deck to side it in or take it out; click a marked card for one copy fewer.', 'dblite-odds-note'));
        pane.scrollTop = top;
      };
      refresh = () => {
        if (editing !== m) return;
        const all = sidingStates(m, sidingDeck(), name, matchups), plan = m[order], state = all.states[order], { check, deck } = state;
        sidedFor = all.sidedFor; sidedOther = all.other || null; locked = !!sidedFor || !!sidedOther;
        for (const [b, key] of orderButtons) {
          const c = all.states[key].check, title = SIDING_ORDERS.find(([k]) => k === key)[1];
          b.textContent = sidingPlanEmpty(m[key]) ? title : `${title} · +${c.inTotal} −${c.outTotal}`;
          b.setAttribute('aria-selected', String(key === order)); b.title = `The cards you side when ${title.toLowerCase()}`;
        }
        const [, , other] = SIDING_ORDERS.find(([key]) => key === order), otherTitle = SIDING_ORDERS.find(([key]) => key === other)[1];
        copy.textContent = `Copy from ${otherTitle.toLowerCase()}`; copy.title = `Start this plan as a copy of the plan for ${otherTitle.toLowerCase()}`;
        copy.hidden = locked || !sidingPlanEmpty(plan) || sidingPlanEmpty(m[other]);
        tabButtons[0][0].textContent = `Side in (${check.inTotal})`; tabButtons[1][0].textContent = `Take out (${check.outTotal})`;
        const column = (title, rows, cls, empty) => {
          const col = element('div', '', 'dblite-siding-col ' + cls), list = element('ul');
          col.append(element('h3', title, 'dblite-odds-heading'));
          for (const r of rows) { const item = element('li'); item.append(element('b', String(r.n)), element('span', r.name)); if (r.problem) { item.dataset.problem = r.problem; item.title = r.problem === 'missing' ? 'No longer in the deck' : `Only ${r.have} in the deck`; } list.append(item); }
          if (!rows.length) list.append(element('li', empty, 'dblite-siding-empty'));
          col.append(list); return col;
        };
        summary.replaceChildren(column(`+ In · ${check.inTotal}`, check.inRows, 'dblite-siding-in', 'Nothing yet'), column(`− Out · ${check.outTotal}`, check.outRows, 'dblite-siding-out', 'Nothing yet'));
        problems.replaceChildren();
        if (sidedFor === order) problems.append(element('p', `✓ Sided in now (${check.inTotal} in, ${check.outTotal} out). Side back to change the plan.`, 'dblite-odds-ok'));
        else if (sidedFor) problems.append(element('p', `The deck is sided for ${otherTitle.toLowerCase()} now: side back to game 1 first.`, 'dblite-odds-miss'));
        else if (sidedOther) problems.append(element('p', `The deck is sided for ${sidingName(sidedOther.matchup)}, ${SIDING_ORDERS.find(([k]) => k === sidedOther.order)[1].toLowerCase()} now: side back to game 1 first.`, 'dblite-odds-miss'));
        else if (check.ok) problems.append(element('p', `✓ ${check.inTotal} in, ${check.outTotal} out · after siding: Main ${check.sizes.main}, Extra ${check.sizes.extra}, Side ${check.sizes.side}`, 'dblite-odds-ok'));
        // One line, so the lists below never move under the pointer; the others in its tooltip.
        else if (check.inTotal + check.outTotal) { const line = element('p', '⚠ ' + check.problems[0].text + (check.problems.length > 1 ? ` (+${check.problems.length - 1} more)` : ''), 'dblite-odds-miss'); line.title = check.problems.map(p => p.text).join('\n'); problems.append(line); }
        rowMarks = sidingOddsMarks(name);
        const change = sidingOddsChange(plan, state, rowMarks), odds = sidingOddsText(change, order);
        oddsLine.replaceChildren(); oddsLine.hidden = !sidingShowOdds();
        if (!odds) oddsLine.append(element('p', '🎲 Give cards roles (S, NE, B, NS below, or in Opening odds) to see what siding does to your opening odds.', 'dblite-odds-note'));
        else {
          const p = element('p', '🎲 ' + odds.text);
          if (odds.delta != null) { const b = element('b', ` (${sidingPoints(odds.delta)})`); b.dataset.trend = odds.delta > 0.0005 ? 'up' : odds.delta < -0.0005 ? 'down' : ''; p.append(b); }
          const { before, after } = change;
          p.title = `${order === 'first' ? 'Going first: a 5-card hand' : 'Going second: a 6-card hand'}. Game 1: first ${sidingPct(before.score?.first)}, second ${sidingPct(before.score?.second)}` + (after?.score ? `; after siding: first ${sidingPct(after.score.first)}, second ${sidingPct(after.score.second)}` : '');
          const moved = after ? ODDS_ROLES.filter(([key]) => before.roles[key] !== after.roles[key]).map(([key, , many]) => `${many} ${before.roles[key]} → ${after.roles[key]}`) : [];
          oddsLine.append(p, element('small', moved.length ? moved.join(' · ') : after ? 'No role changes in the Main Deck.' : 'After siding: once the plan can be sided.'));
        }
        fill(sidePane, [['Side Deck', deck.side]], plan.in);
        fill(mainPane, [['Main Deck', deck.main], ['Extra Deck', deck.extra]], plan.out);
        // Once sided in, the same plan read backwards puts the deck back.
        sideIn.hidden = locked; sideIn.disabled = !check.ok; sideIn.title = check.ok ? 'Swap these cards in the deck constructor now (not saved; ↶ undoes it)' : check.problems[0].text;
        sideBack.hidden = !locked; sideBack.title = 'Put the cards back as in game 1 (not saved; ↶ undoes it)';
        said.textContent = status; said.hidden = !status;
        paintMarks(sidedOther ? sidedOther.matchup[sidedOther.order] : sidedFor ? m[sidedFor] : plan, !!(sidedFor || sidedOther));
      };
      const view = element('div', '', 'dblite-siding-edit');
      view.append(nav, head, orders, summary, problems, oddsLine, tabs, sidePane, mainPane, footer);
      body.replaceChildren(view);
      // A plan with cards in and none out yet opens on Take out.
      const openTab = () => showTab(Object.keys(m[order].in).length && !Object.keys(m[order].out).length ? mainPane : sidePane);
      // A matchup the deck is sided for opens on that plan.
      order = sidingStates(m, sidingDeck(), name, matchups).sidedFor || order;
      openTab();
      refresh();
      if (fresh) find.focus({ preventScroll: true });
    }
    // While a matchup is open, the deck shows which copies go out and which Side Deck cards come in (once sided in:
    // the last copies of what came in, in the Main or Extra Deck, and of what went out, in the Side Deck).
    let marked = 0, markScale = '', markSided = false, markPlan = null;
    function paintMarks(plan = markPlan, sided = markSided) {
      document.querySelectorAll('.dblite-siding-mark').forEach(n => n.remove()); marked = 0; markSided = sided; markPlan = plan;
      const m = editing && plan; if (!m || sidingPanel !== panel) return;
      const lists = [['deck_filled_arr', 'deck_arr'], ['side_filled_arr', 'side_arr'], ['extra_filled_arr', 'extra_arr']];
      const nameOf = card => card?.data?.('name');
      const filled = lists.map(([list]) => Array.isArray(window[list]) ? window[list] : []);
      const chosen = filled.map(() => new Set());
      const pick = (i, plan, fromEnd) => { const order = filled[i].map((_, k) => k); if (fromEnd) order.reverse(); for (const k of order) { const n = nameOf(filled[i][k]); if (plan[n] > 0) { plan[n]--; chosen[i].add(k); } } };
      if (sided) { const came = { ...m.in }; pick(0, came, true); pick(2, came, true); pick(1, { ...m.out }, true); }
      else {
        chosen[1] = sidingChosen(filled[1], m.in, m.picks?.in, false, nameOf);
        const kept = sidingChosen([...filled[0], ...filled[2]], m.out, m.picks?.out, true, nameOf);
        for (const i of kept) (i < filled[0].length ? chosen[0] : chosen[2]).add(i < filled[0].length ? i : i - filled[0].length);
      }
      lists.forEach(([, slots], i) => {
        const fronts = Array.isArray(window[slots]) ? window[slots] : [];
        for (const k of chosen[i]) {
          const node = fronts[k]?.[0]; if (!node?.isConnected || nameOf(fronts[k]) !== nameOf(filled[i][k])) continue;
          const matrix = /matrix\(([^)]+)\)/.exec(getComputedStyle(node).transform)?.[1].split(',').map(Number);
          const sx = matrix?.[0] > 0 ? matrix[0] : 1, sy = matrix?.[3] > 0 ? matrix[3] : 1; markScale = String(sx);
          const side = sided ? i !== 1 : i === 1, frame = element('span', '', 'dblite-siding-mark dblite-siding-frame ' + (side ? 'dblite-siding-mark-in' : 'dblite-siding-mark-out'));
          frame.style.boxShadow = `inset 0 0 0 ${4 / sx}px var(${side ? '--ssp-accent' : '--ssp-you'})`;
          // A band across the card, readable at a glance: as wide as the card on screen, a little above its middle.
          const badge = element('span', side ? 'IN' : 'OUT', 'dblite-siding-mark dblite-siding-badge ' + (side ? 'dblite-siding-mark-in' : 'dblite-siding-mark-out'));
          // The card's own layout size (its screen box also holds DuelingBook's overflowing parts).
          const w = node.offsetWidth || 0, h = node.offsetHeight || 0;
          Object.assign(badge.style, { transform: `scale(${1 / sx}, ${1 / sy})`, left: '0px', top: h * .38 + 'px', width: Math.max(24, w * sx) + 'px' });
          node.append(frame, badge); marked++;
        }
      });
    }
    // While a matchup is open, a click on a card of the deck plans it (user, 2026-11-10: "just simple click, mark them in
    // and out"): a Side Deck card comes in, a Main or Extra Deck card goes out, one copy per click; a click on a card
    // already marked IN or OUT takes one copy off. A press that moved (a card dragged elsewhere) is no click.
    let pressed = null;
    sidingPress = event => { pressed = { x: event.clientX, y: event.clientY }; };
    sidingClick = event => {
      if (sidingPanel !== panel || !editing || window.currentLabel !== 'deck_constructor' || event.button) return;
      if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > SIDING_CLICK_SLOP) return;
      const lists = [['deck_arr', 'deck_filled_arr', 'out'], ['side_arr', 'side_filled_arr', 'in'], ['extra_arr', 'extra_filled_arr', 'out']];
      for (const [slots, list, key] of lists) {
        const fronts = Array.isArray(window[slots]) ? window[slots] : [], k = fronts.findIndex(f => f?.[0]?.contains?.(event.target));
        if (k < 0) continue;
        const cardName = window[list]?.[k]?.data?.('name'); if (!cardName) return;
        event.preventDefault(); event.stopImmediatePropagation();
        const now = sidingStates(editing, sidingDeck(), name, matchups); if (now.sidedFor || now.other) { status = 'Side back to game 1 first to change the plan.'; refresh(); return; }
        const p = editing[order], plan = p[key], nameOf = card => card?.data?.('name');
        const pool = key === 'in' ? window.side_filled_arr || [] : [...window.deck_filled_arr || [], ...window.extra_filled_arr || []];
        const at = key === 'in' || list === 'deck_filled_arr' ? k : (window.deck_filled_arr || []).length + k;
        const copies = pool.map((c, i) => nameOf(c) === cardName ? i : -1).filter(i => i >= 0), occ = copies.indexOf(at);
        const chosen = sidingChosen(pool, { [cardName]: plan[cardName] || 0 }, p.picks?.[key], key === 'out', nameOf);
        const marked = copies.map((i, o) => chosen.has(i) ? o : -1).filter(o => o >= 0);
        const next = marked.includes(occ) ? marked.filter(o => o !== occ) : marked.length < copies.length ? [...marked, occ] : null;
        if (!next || occ < 0) return;
        p.picks ||= { in: {}, out: {} }; p.picks[key] ||= {};
        if (next.length) { plan[cardName] = next.length; p.picks[key][cardName] = next; } else { delete plan[cardName]; delete p.picks[key][cardName]; }
        save(); status = ''; refresh(); return;
      }
    };
    document.addEventListener('pointerdown', sidingPress, true); document.addEventListener('click', sidingClick, true);
    renderList();
    for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'click', 'wheel']) panel.addEventListener(type, event => {
      event.stopPropagation();
      if (type === 'keydown' && event.key === 'Escape') { event.preventDefault(); closeSiding(); sidingButton?.focus(); }
    });
    document.body.append(panel);
    placeSiding(panel);
    let resizing = 0; const onResize = () => { clearTimeout(resizing); if (!document.hidden) resizing = setTimeout(() => { if (!document.hidden && sidingPanel === panel) { placeSiding(panel); queueBuilderRefresh(); } }, 150); };
    addEventListener('resize', onResize); sidingUnresize = () => { clearTimeout(resizing); removeEventListener('resize', onResize); };
    // The menu follows the deck as you build it; the opening odds menu takes its place.
    let seen = deckSignature();
    sidingWatch = watchDeckPanel(() => {
      if (sidingPanel !== panel) return;
      if (!panel.isConnected || oddsPanel || window.currentLabel !== 'deck_constructor' || (window.deck?.data || 'This deck') !== name) { closeSiding(); return; }
      // Opened before the search panel was laid out: it docks once the panel is there.
      if (!panel.classList.contains('dblite-odds-docked') && oddsDock()) placeSiding(panel);
      const now = deckSignature();
      // A change made elsewhere (a card dragged, ↶ Undo) clears the note of the last Side in or Side back.
      if (now !== seen) { seen = now; status = ''; if (editing) { setSidingSlowDrag(true); refresh(); } else renderList(); return; }
      const first = document.querySelector('.dblite-siding-badge')?.parentElement, sx = first && /matrix\(([^)]+)\)/.exec(getComputedStyle(first).transform)?.[1].split(',')[0];
      if (editing && (document.querySelectorAll('.dblite-siding-badge').length !== marked || first && String(Number(sx)) !== markScale)) paintMarks();
    });
  }
  // A floating menu closes on a click outside it; the docked one stays while you build the deck.
  // A press on a card of the deck is for the menu (a click plans the card), not a click outside it.
  document.addEventListener('pointerdown', e => { if (sidingPanel && !sidingPanel.classList.contains('dblite-odds-docked') && !sidingPanel.contains(e.target) && e.target !== sidingButton && !e.target.closest?.('#deck_constructor :is(.deck_cards,.side_cards,.extra_cards)')) closeSiding(); });
  // Announced Genesys points (user, 2026-11-23): Konami posts a new set's points before DuelingBook lists them.
  // While on, a card DuelingBook gives no points gets the announced value, in DuelingBook's own badges, deck total
  // and the points filter; a card DuelingBook already lists keeps DuelingBook's value, so the list expires by itself.
  // Local to this browser: DuelingBook's lobby and duels still use its own list.
  // Keyed by DuelingBook id. Konami's TCG names differ from DuelingBook's (OCG translations): exact unless marked guessed.
  // Source: Konami's Genesys blog post "Glorious Victors Points Update" (yugiohblog.konami.com, 2026/genesys/glorious-victors-points-update).
  const ANNOUNCED_GENESYS = Object.freeze({ set: 'Glorious Victors', posted: '22 Nov 2026',
    cards: [ // [DuelingBook id, Konami's name, points, how sure]
      [18301, 'Zenet Revelator Nefertari', 5, 'guessed'], [18302, 'Zenet Revelator Amenhotep', 3, 'guessed'],
      [18303, 'Zenet-Nakhte Sphinx', 25, ''], [18307, 'Zenet Per Aarkh', 7, 'guessed'], [18310, 'Zenet Cataract', 20, ''],
      [18312, 'Cielo, the Veil of Raise Moon', 7, ''], [18315, 'Sharna, the Blade of Raise Moon', 4, 'guessed'],
      [18316, 'Kulshe, the Beacon of Raise Moon', 4, 'guessed'], [18317, 'Squeeze, the New Moon of Raise Moon', 10, 'guessed'],
      [18322, 'The Bright Lights of Raise Moon', 10, 'unsure'], [18331, 'Trirealm Rift Vilvortex', 20, 'guessed'],
      [18332, 'Trirealm Rift Delectation', 13, 'unsure']] });
  const ANNOUNCED_KEY = 'spellspeed-genesys-announced';
  let announcedOn = (() => { try { return localStorage.getItem(ANNOUNCED_KEY) === '1'; } catch { return false; } })();
  const announcedCards = new Set(); // card objects given an announced value (they had none)
  function applyAnnounced() {
    const cards = window.Cards, list = window.GenesysCards;
    if (!Array.isArray(cards) || !Array.isArray(list)) return false;
    const changed = new Set();
    if (!announcedOn) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i]?.dbliteAnnounced) { changed.add(list[i].id); list.splice(i, 1); }
      for (const card of announcedCards) { if (card.dbliteAnnounced) { delete card.points; delete card.dbliteAnnounced; changed.add(card.id); } }
      announcedCards.clear();
    } else {
      for (const [id, , points] of ANNOUNCED_GENESYS.cards) {
        const official = list.find(g => g.id == id && !g.dbliteAnnounced);
        if (!official && !list.some(g => g.id == id)) { list.push({ id, p: points, dbliteAnnounced: true }); changed.add(id); }
        for (const card of cards) {
          if (card.id != id || card.dbliteAnnounced && card.points === points) continue;
          if (official || card.points && !card.dbliteAnnounced) continue;
          card.points = points; card.dbliteAnnounced = true; announcedCards.add(card); changed.add(id);
        }
      }
    }
    if (!changed.size) return false;
    // Cards already on screen keep the points they were dealt: give them the new value, then let DuelingBook recount.
    for (const arr of [window.deck_arr, window.side_arr, window.extra_arr, window.search_arr]) for (const front of arr || []) {
      const id = front?.data?.('id');
      if (!changed.has(id) && !changed.has(Number(id))) continue;
      front.data('points', window.getPoints?.(id) ?? 0);
      if (window.ShowingPoints) front.showPoints?.(); else front.clearPoints?.();
      if (front[0]) delete front[0].dbliteSearchKey;
    }
    try { window.setLimits?.(); window.countPoints?.(); } catch { /* DuelingBook recounts on its next change. */ }
    return true;
  }
  function setAnnounced(on) {
    announcedOn = !!on;
    try { localStorage.setItem(ANNOUNCED_KEY, announcedOn ? '1' : '0'); } catch { /* Kept for this page. */ }
    if (controls.announced) controls.announced.checked = announcedOn;
    if (applyAnnounced() && query) run();
  }
  // Card finishes, set here as in the duel view (DBLiteSpace.rarities/rarityOf/setRarity, the one store of them; rarity.js reads them):
  // a row under the card preview, "Finish" and the presets as chips, then Custom ▸, which opens three small segmented rows (Art, Card,
  // Title) over the card text, and the Rise toggle; a pip in the corner of each Deck, Extra and Side card that has a finish of its
  // own other than Plain. Only while Looks are on and the 3D/looks script offers finishes (Spellspeed's duel view, where they are
  // seen). The presets, their names and colours are the API's; right-click stays DuelingBook's.
  const RARITY_CSS = `
html #deck_constructor #preview_txt>.dblite-rarity-row{position:absolute;left:4px;right:4px;top:calc(3px * var(--dblite-ui-k,1));z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:calc(3px * var(--dblite-ui-k,1));font-size:calc(10px * var(--dblite-ui-k,1));line-height:1.2}
.sp-rise-target{z-index:31;display:block;padding:0!important;margin:0!important;border:0!important;background:transparent!important;pointer-events:none;opacity:0}
.sp-rise-target[hidden]{display:none}
.sp-rise-target>canvas{display:block;width:100%;height:100%}
.sp-rise-target.sp-lit,.sp-rise-target:focus-visible{opacity:.9}
.sp-rise-target:focus-visible{outline:2px solid #fff4bd;outline-offset:2px}
.sp-rare-stage:has(.sp-rise-target.sp-lit)>.od-card{box-shadow:0 0 0 1px #fff4bd75,0 calc(var(--cw) * .04) calc(var(--cw) * .1) #0008}
#deck_constructor .dblite-rarity-row>b{font-weight:700;opacity:.7;margin-right:calc(1px * var(--dblite-ui-k,1))}
#deck_constructor .dblite-finish-chip{display:inline-flex;align-items:center;gap:calc(3px * var(--dblite-ui-k,1));height:calc(18px * var(--dblite-ui-k,1));margin:0;padding:0 calc(5px * var(--dblite-ui-k,1));min-height:0;min-width:0;box-sizing:border-box;font:inherit;font-weight:600;text-transform:none;letter-spacing:0;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:calc(9px * var(--dblite-ui-k,1));cursor:pointer;white-space:nowrap;line-height:1}
#deck_constructor .dblite-finish-chip:is(:hover,:focus-visible){border-color:color-mix(in srgb,currentColor 70%,transparent);outline:none}
#deck_constructor .dblite-finish-chip:is([aria-pressed=true],[aria-expanded=true]){background:color-mix(in srgb,var(--dblite-rarity-colour,#e7c35a) 30%,transparent);border-color:color-mix(in srgb,var(--dblite-rarity-colour,#e7c35a) 80%,transparent)}
#deck_constructor .dblite-finish-chip.dblite-finish-rise[aria-pressed]{background:transparent;border-color:color-mix(in srgb,currentColor 35%,transparent)}
#deck_constructor .dblite-rise-switch{position:relative;flex:none;width:calc(18px * var(--dblite-ui-k,1));height:calc(10px * var(--dblite-ui-k,1));border-radius:calc(5px * var(--dblite-ui-k,1));background:color-mix(in srgb,currentColor 28%,transparent)}
#deck_constructor .dblite-rise-switch::after{content:"";position:absolute;top:calc(1px * var(--dblite-ui-k,1));left:calc(1px * var(--dblite-ui-k,1));width:calc(8px * var(--dblite-ui-k,1));height:calc(8px * var(--dblite-ui-k,1));border-radius:50%;background:currentColor;transition:transform .15s}
#deck_constructor .dblite-finish-rise[aria-pressed=true] .dblite-rise-switch{background:#e7c35a}
#deck_constructor .dblite-finish-rise[aria-pressed=true] .dblite-rise-switch::after{transform:translateX(calc(8px * var(--dblite-ui-k,1)));background:#1b1f27}
@media(prefers-reduced-motion:reduce){#deck_constructor .dblite-rise-switch::after{transition:none}}
#deck_constructor .dblite-finish-chip[aria-disabled=true]{cursor:default;opacity:.65;border-style:dashed}
#deck_constructor .dblite-finish-preset::before{content:"";flex:none;width:calc(6px * var(--dblite-ui-k,1));height:calc(6px * var(--dblite-ui-k,1));border-radius:50%;background:var(--dblite-rarity-colour,#e7c35a);opacity:.45}
#deck_constructor .dblite-finish-preset[aria-pressed=true]::before{opacity:1}
#deck_constructor .dblite-rarity-pop{position:absolute;left:0;right:0;top:calc(100% + 2px * var(--dblite-ui-k,1));display:grid;grid-template-columns:auto 1fr;align-items:center;gap:calc(3px * var(--dblite-ui-k,1)) calc(5px * var(--dblite-ui-k,1));padding:calc(4px * var(--dblite-ui-k,1));border-radius:calc(7px * var(--dblite-ui-k,1));background:var(--dbetter-panel,#141b2b);color:var(--dbetter-text,#e9edf5);border:1px solid #ffffff2e;box-shadow:0 8px 22px #0009;font-size:calc(10px * var(--dblite-ui-k,1))}
html:not(.dbetter-night) #deck_constructor .dblite-rarity-pop{background:#fbfaf6;color:#1b1f27;border-color:#0003}
#deck_constructor .dblite-rarity-pop[hidden]{display:none}
#deck_constructor .dblite-rarity-pop>b{font-weight:700;opacity:.7}
#deck_constructor .dblite-finish-seg{position:static!important;display:flex;flex-wrap:wrap;gap:calc(2px * var(--dblite-ui-k,1))}
#deck_constructor .dblite-finish-seg>button{margin:0;padding:calc(2px * var(--dblite-ui-k,1)) calc(5px * var(--dblite-ui-k,1));min-height:0;min-width:0;font:inherit;font-weight:600;text-transform:none;letter-spacing:0;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:4px;cursor:pointer;line-height:1.2}
#deck_constructor .dblite-finish-seg>button:is(:hover,:focus-visible){background:color-mix(in srgb,currentColor 14%,transparent);outline:none}
#deck_constructor .dblite-finish-seg>button[aria-checked=true]{background:color-mix(in srgb,#e7c35a 30%,transparent);border-color:color-mix(in srgb,#e7c35a 80%,transparent)}
html #deck_constructor.dblite-rarity-on #preview_txt{box-sizing:border-box!important;padding-top:var(--dblite-finish-pad,calc(30px * var(--dblite-ui-k,1)))!important}
/* The row is a band of its own (user, 2026-11-28): OverlayScrollbars moves the host padding into the scrolling viewport, so the text scrolled under the row. The viewport starts below the band instead, and so does its scrollbar. */
html #deck_constructor.dblite-rarity-on #preview_txt>.os_viewport{top:0!important;padding-top:4px!important;height:calc(100% + 4px)!important}
html #deck_constructor.dblite-rarity-on #preview_txt>.os-scrollbar-vertical{top:var(--dblite-finish-pad,calc(30px * var(--dblite-ui-k,1)))!important}
#deck_constructor .dblite-rarity-pip{position:absolute;z-index:6;top:calc(5px * var(--dblite-pip-k,1));right:calc(5px * var(--dblite-pip-k,1));width:calc(10px * var(--dblite-pip-k,1));height:calc(10px * var(--dblite-pip-k,1));border-radius:50%;background:var(--dblite-rarity-colour,#e7c35a);box-shadow:0 0 0 calc(1px * var(--dblite-pip-k,1)) #000b;pointer-events:auto}`;
  const RARITY_CARDS = '#deck_constructor :is(.deck_card,.extra_card,.side_card)';
  let rarityStyle = null, rarityRow = null, rarityShown = '', rarityPips = '', rarityVersion = 0, rarityOutside = null, rarityBuilt = '';
  window.addEventListener('dblite-rarity', () => { rarityVersion++; });
  window.addEventListener('storage', event => { if (event.key === 'dblite-finish-cards' || event.key === 'dblite-rarity-cards' || event.key === null) rarityVersion++; });
  function rarityApi() {
    const S = window.DBLiteSpace;
    if (typeof S?.rarities !== 'function' || typeof S.rarityOf !== 'function' || typeof S.setRarity !== 'function' || window.DBLiteLooks?.on?.() !== true) return null;
    let list = [];
    try { list = Array.from(S.rarities() || []).map(r => (typeof r === 'string' ? { id: r, label: r } : r && r.id != null ? { id: String(r.id), label: String(r.label || r.name || r.id), colour: typeof (r.colour || r.color) === 'string' ? r.colour || r.color : '' } : null)).filter(Boolean); } catch { return null; }
    return list.length ? { S, list } : null;
  }
  const rarityOfName = (api, name) => { try { return api.S.rarityOf(name) ?? null; } catch { return null; } };
  const safeColour = value => /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(value || '') ? value : '';
  const tint = (node, r) => { const colour = safeColour(r?.colour); if (colour) node.style.setProperty('--dblite-rarity-colour', colour); else node.style.removeProperty('--dblite-rarity-colour'); };
  // Plain (as printed): nothing laid over the card. Without rarity.js, the first preset is.
  const plainFinish = (id, api) => { if (!id) return true; const R = window.DBLiteRarity; return typeof R?.isPlain === 'function' ? R.isPlain(id) : id === api?.list?.[0]?.id; };
  // A finish's name and colour: a preset's from the API, a mix of its own from rarity.js ("Custom: Foil art · Gold title").
  function finishInfo(api, id) {
    const preset = api.list.find(r => r.id === id), R = window.DBLiteRarity;
    if (preset) return preset;
    if (!id || typeof R?.describe !== 'function') return null;
    return { id, label: `${R.label(id)}: ${R.describe(id)}`, colour: R.colour(id) };
  }
  // The card's own finish, else Customize's: what the Custom rows start from.
  function finishBase(api, name) {
    const R = window.DBLiteRarity; let base = 'plain'; try { base = api.S.get?.()?.rarity || 'plain'; } catch { /* Plain. */ }
    return R.parts(rarityOfName(api, name) || base);
  }
  function closeRarityList(focusLine = false) {
    const pop = rarityRow?.querySelector('.dblite-rarity-pop'), line = rarityRow?.querySelector('.dblite-finish-custom');
    if (rarityOutside) { document.removeEventListener('pointerdown', rarityOutside, true); rarityOutside = null; }
    if (!pop || pop.hidden) return;
    pop.hidden = true; line?.setAttribute('aria-expanded', 'false'); if (line) line.textContent = 'Custom ▸'; previewTry = null;
    if (focusLine) line?.focus();
  }
  // Custom ▸: the three parts, each a segmented row; a choice is set at once and the rows stay open (three parts in one go).
  function openRarityList(api, name, root) {
    const R = window.DBLiteRarity, pop = rarityRow.querySelector('.dblite-rarity-pop'), line = rarityRow.querySelector('.dblite-finish-custom');
    if (!R?.PARTS || !pop || !line) return;
    const rows = [];
    for (const [part, title] of [['art', 'Art'], ['card', 'Card'], ['title', 'Title']]) {
      const seg = element('div', '', 'dblite-finish-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', title);
      for (const [value, label] of Object.entries(R.PARTS[part])) {
        const b = element('button', label); b.type = 'button'; b.dataset.part = part; b.dataset.value = value; b.setAttribute('role', 'radio');
        const mix = () => R.compose({ ...finishBase(api, name), [part]: value });
        b.addEventListener('mouseenter', () => { riseHalt(); previewTry = mix(); rarityControls(root); });
        b.addEventListener('mouseleave', () => { previewTry = null; rarityControls(root); });
        b.addEventListener('click', event => {
          event.stopPropagation(); previewTry = null;
          try { api.S.setRarity(name, mix()); } catch { /* Not stored. */ }
          rarityVersion++; rarityControls(root);
        });
        seg.append(b);
      }
      rows.push(element('b', title), seg);
    }
    pop.replaceChildren(...rows); pop.hidden = false; line.setAttribute('aria-expanded', 'true'); line.textContent = 'Custom ▾';
    markFinish(api, name);
    (pop.querySelector('[aria-checked=true]') || pop.querySelector('button'))?.focus();
    rarityOutside = event => { if (!rarityRow?.contains(event.target)) closeRarityList(); };
    document.addEventListener('pointerdown', rarityOutside, true);
  }
  // The chips and the Custom rows say what the card has now.
  function markFinish(api, name) {
    if (!rarityRow) return;
    const R = window.DBLiteRarity, now = name ? rarityOfName(api, name) : null, custom = !!now && !api.list.some(r => r.id === now) && !plainFinish(now, api);
    for (const chip of rarityRow.querySelectorAll('.dblite-finish-preset')) {
      const r = api.list.find(x => x.id === chip.dataset.rarity), on = now === chip.dataset.rarity;
      chip.setAttribute('aria-pressed', String(on));
      chip.title = on ? `${r?.label}: chosen (choose it again: back to the default)` : `Show "${name}" with the ${r?.label} finish in Spellspeed's duel view`;
    }
    const more = rarityRow.querySelector('.dblite-finish-custom');
    if (more) { more.setAttribute('aria-pressed', String(custom)); const info = custom ? finishInfo(api, now) : null; tint(more, info); more.title = custom ? info.label : 'Mix a finish of your own: Art, Card and Title'; }
    if (typeof R?.parts === 'function') { const p = finishBase(api, name); for (const b of rarityRow.querySelectorAll('.dblite-rarity-pop [data-part]')) b.setAttribute('aria-checked', String(p[b.dataset.part] === b.dataset.value)); }
  }
  function rarityKeys(event) {
    const pop = rarityRow?.querySelector('.dblite-rarity-pop');
    if (!pop || pop.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRarityList(true); return; }
    const items = [...pop.querySelectorAll('button')], at = items.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step || at < 0) return;
    event.preventDefault(); event.stopPropagation(); items[Math.max(0, Math.min(items.length - 1, at + step))].focus();
  }
  // Rise is an action on the inspected artwork. Look up the silhouette only after a card
  // settles, and keep it through the handover from our quick preview to the same print.
  const RISE_KEY = 'dblite-preview-rise';
  let riseWanted = true; try { riseWanted = localStorage.getItem(RISE_KEY) !== '0'; } catch { /* On. */ }
  let riseCard = null, riseButton = null, riseRun = null, riseTimer = 0, risePress = null, riseRequest = 0;
  function riseHalt() { riseRequest++; const run = riseRun; riseRun = null; run?.stop(); }
  function riseCancel() {
    clearTimeout(riseTimer); riseHalt(); riseCard = null; risePress = null;
    riseButton?.remove(); riseButton = null;
  }
  function riseSource() {
    return quickFor && quick?.isConnected ? quick : document.querySelector('#deck_constructor #preview');
  }
  function risePlace() {
    if (!riseButton || !riseCard) return;
    const stage = previewStage?.isConnected && !previewStage.hidden ? previewStage.firstElementChild : null;
    const { x, y, w, h } = riseCard.window;
    const box = stage ? null : riseSource()?.getBoundingClientRect();
    if (!stage && !box?.width) { riseButton.hidden = true; return; }
    riseButton.hidden = false;
    const parent = stage || document.body;
    if (riseButton.parentElement !== parent) parent.append(riseButton);
    Object.assign(riseButton.style, stage ?
      { position: 'absolute', left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' } :
      { position: 'fixed', left: box.left + x * box.width + 'px', top: box.top + y * box.height + 'px', width: w * box.width + 'px', height: h * box.height + 'px' });
  }
  function riseStart(card) {
    if (!card || card !== riseCard) return;
    riseHalt();
    const request = riseRequest;
    const play = mask => {
      if (!mask || request !== riseRequest || card !== riseCard || !riseWanted || window.currentLabel !== 'deck_constructor') return;
      const box = riseSource()?.getBoundingClientRect();
      if (!box?.width) return;
      riseRun = window.DBLiteCast.preview(box, card.info, { alive: () => request === riseRequest && riseCard === card && window.currentLabel === 'deck_constructor', tag: card.info.key, mask });
    };
    if (card.mask) play(card.mask); else prepareRise(card).then(play);
  }
  function riseGlow(mask) {
    // Draw only the mask, never the card picture. Remove its centre to leave a narrow lit edge.
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = Math.max(1, Math.round(160 * mask.alpha.height / mask.alpha.width));
    const g = canvas.getContext('2d'); if (!g) return null;
    g.shadowColor = '#fff4bd'; g.shadowBlur = 3; g.drawImage(mask.alpha, 0, 0, canvas.width, canvas.height);
    g.shadowBlur = 0; g.globalCompositeOperation = 'destination-out'; g.drawImage(mask.alpha, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  function riseTrack(key, data) {
    const source = riseSource(), $ = window.jQuery, cast = window.DBLiteCast;
    const d = data || ($ && source ? $(source).data() : null), art = source?.querySelector('img.pic')?.getAttribute('src') || '';
    if (!riseWanted || !cast?.previewMask || !key || !d?.name || !art || source.style.display === 'none' || window.currentLabel !== 'deck_constructor' || !rarityApi()) { if (riseCard) riseCancel(); return; }
    if (riseCard?.info.key === key && riseCard.info.art === art) return;
    riseCancel();
    const info = { id: d.id, key, name: d.name, art, faceUp: true, record: { card_type: d.card_type, monster_color: d.monster_color, pendulum: d.pendulum, attribute: d.attribute } };
    // A native preview may have the new name while its previous picture is still underneath.
    const picture = /\/(?:low-res|card-pics|small)\/(\d+)\.jpg/.exec(art);
    if (!picture || String(d.id) !== picture[1]) return;
    const pend = [true, 1, '1'].includes(d.pendulum);
    const card = riseCard = { info, mask: null, window: pend ? { x: 17/268, y: 70/391, w: 234/268, h: 173/391 } : { x: 32/268, y: 71/391, w: 205/268, h: 205/391 } };
    riseTimer = setTimeout(() => prepareRise(card), 140);
  }
  function prepareRise(card) {
    if (card.ready) return card.ready;
    card.ready = window.DBLiteCast.previewMask(card.info).then(mask => {
      if (riseCard !== card) return null;
      if (!mask) {
        const toggle = rarityRow?.querySelector('.dblite-finish-rise');
        if (toggle) toggle.title = 'Rise is enabled. No usable cut-out is available for this artwork with the current motion settings.';
        return null;
      }
      card.mask = mask;
      const button = riseButton = element('button', '', 'sp-rise-target'); button.type = 'button';
      button.title = 'Raise ' + card.info.name; button.setAttribute('aria-label', button.title);
      const glow = riseGlow(mask); if (glow) button.append(glow);
      button.addEventListener('click', event => { event.stopPropagation(); riseStart(card); });
      risePlace();
      return mask;
    }).catch(() => null);
    return card.ready;
  }
  const inViewer = e => !!e.target?.closest?.('#deck_constructor #preview,.sp-rare-stage,.sp-rise-target');
  function overArt(e, card) {
    const b = riseSource()?.getBoundingClientRect(), a = card.window;
    return b?.width > 0 && e.clientX >= b.left + b.width * a.x && e.clientX <= b.left + b.width * (a.x+a.w) && e.clientY >= b.top + b.height * a.y && e.clientY <= b.top + b.height * (a.y+a.h);
  }
  // Observe the viewer's own pointer stream. Its drag (and DBuddy's inspect gesture) keeps
  // ownership of the pointer; a click or tap on the art plays the same action as the button.
  document.addEventListener('pointerdown', e => {
    if (!riseCard || e.button !== 0 || !inViewer(e) || !overArt(e,riseCard)) return;
    risePress = { id: e.pointerId, x: e.clientX, y: e.clientY, card: riseCard };
  }, true);
  document.addEventListener('pointermove', e => {
    if (risePress && risePress.id === e.pointerId && Math.hypot(e.clientX-risePress.x,e.clientY-risePress.y) > 6) risePress = null;
    if (riseButton) riseButton.classList.toggle('sp-lit', inViewer(e));
  }, true);
  document.addEventListener('pointerout', e => {
    if (riseButton && inViewer(e) && !e.relatedTarget?.closest?.('#deck_constructor #preview,.sp-rare-stage')) riseButton.classList.remove('sp-lit');
  }, true);
  document.addEventListener('pointerup', e => {
    if (!risePress || e.pointerId !== risePress.id) return;
    const press = risePress; risePress = null;
    if (press.card === riseCard && inViewer(e) && Math.hypot(e.clientX-press.x,e.clientY-press.y) <= 6 && overArt(e,press.card)) riseStart(press.card);
  }, true);
  document.addEventListener('pointercancel', e => { if (risePress?.id === e.pointerId) risePress = null; }, true);
  window.addEventListener('resize', risePlace);
  window.addEventListener('scroll', risePlace, true);
  function riseToggle(root) {
    riseWanted = !riseWanted;
    try { localStorage.setItem(RISE_KEY, riseWanted ? '1' : '0'); } catch { /* For this page. */ }
    riseCancel(); rarityControls(root);
  }
  // The preview with its rarity (user, 2026-11-26): a copy of DuelingBook's preview card laid exactly over it and dressed by rarity.js
  // (the same look as the duel view). A drag turns it in 3D, the light following the tilt so a foil shines; let go, it springs back;
  // a double click puts it straight. Hovering an entry of the Rarity list shows that rarity on it. Its own pictures only, nothing sent.
  const PREVIEW_CSS = `
.sp-rare-stage{position:fixed;z-index:30;perspective:900px;touch-action:none;cursor:grab}
.sp-rare-stage.sp-turning{cursor:grabbing}
.sp-rare-stage>.od-card{position:absolute;inset:0;border-radius:calc(var(--cw) * .035);transform-style:preserve-3d;transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .55s cubic-bezier(.2,1.5,.4,1);box-shadow:0 calc(var(--cw) * .04) calc(var(--cw) * .1) #0008}
.sp-rare-stage.sp-turning>.od-card{transition:none}
.sp-rare-stage>.od-card>.face{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none}
.sp-rare-stage>.od-card>.face>.cardfront{position:absolute!important;left:0!important;top:0!important;margin:0!important;transform-origin:0 0!important;scale:none!important;translate:none!important}
.sp-rare-stage[hidden]{display:none}
#deck_constructor.sp-preview-covered :is(#preview,.sp-quick-preview){visibility:hidden!important}
@media(prefers-reduced-motion:reduce){.sp-rare-stage>.od-card{transition:none}}`;
  let previewStage = null, previewKey = '', previewStyle = null, previewTry = null;
  // While the copy is shown, DuelingBook's card under it is hidden (its place and its updates kept): a turned copy never shows it
  // behind. Set in the same task as the copy, so no frame has both or neither.
  let coverReady = true;
  function coverPreview() { const on = !!previewStage?.isConnected && !previewStage.hidden && coverReady, root = document.getElementById('deck_constructor'); if (root && root.classList.contains('sp-preview-covered') !== on) root.classList.toggle('sp-preview-covered', on); if (riseButton && (previewStage?.hidden ? riseButton.parentElement !== document.body : !riseButton.isConnected)) risePlace(); }
  // Hovering cards stays DuelingBook's own speed (player report, 2026-11-26: the preview lagged): the copy is laid over the preview only
  // for a card with a rarity other than Common, while the Rarity list is open, or during a drag. When DuelingBook shows another card, a
  // copy of the last one is hidden at once (no layout read), and the line and the copy follow the last card hovered, 60 ms later.
  let previewWatch = null, previewWatched = null, previewTimer = 0;
  const previewPressable = new WeakSet();
  const previewName = source => source?.querySelector('.name_txt')?.textContent.trim() || '';
  function watchPreview(root) {
    const source = root?.querySelector('#preview') || null;
    if (source === previewWatched) return;
    previewWatch?.disconnect(); previewWatched = source; clearTimeout(previewTimer);
    if (!source || typeof MutationObserver !== 'function') return;
    previewWatch ||= new MutationObserver(records => {
      if (records.every(r => r.target.closest?.('.dblite-rarity-row') || r.target.parentElement?.closest('.dblite-rarity-row'))) return;
      const name = previewName(previewWatched);
      if (previewStage && !previewStage.hidden && !previewStage.classList.contains('sp-turning') && previewStage.firstElementChild?.getAttribute('aria-label') !== name) { previewStage.hidden = true; coverPreview(); }
      try { const $ = window.jQuery; if ($ && !(quickFor && quick?.isConnected) && previewWatched.style.display !== 'none') riseTrack(quickId(previewWatched, $)); } catch { /* No rise. */ }
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => requestAnimationFrame(() => { try { rarityControls(document.getElementById('deck_constructor'), true); } catch { /* The next tick draws it. */ } }), 60);
    });
    previewWatch.observe(source, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src'] });
    // A press on a Common card's preview makes the copy there and then and turns it like any other (hovering stays free).
    if (!previewPressable.has(source)) {
      previewPressable.add(source);
      source.addEventListener('pointerdown', event => {
        if (event.button !== 0 || previewStage && !previewStage.hidden) return;
        const root = document.getElementById('deck_constructor'), api = root && window.currentLabel === 'deck_constructor' ? rarityApi() : null, name = previewName(source);
        let dbuddy = false; try { dbuddy = api?.S.rarityOwner?.() === 'dbuddy'; } catch { /* Ours. */ }
        if (!api || dbuddy || !name || !root.contains(source)) return;
        try { previewRarity(root, name, rarityOfName(api, name), true); previewStage?.__start?.(event); } catch { /* DuelingBook's own preview stays. */ }
      });
    }
  }
  function unwatchPreview() { previewWatch?.disconnect(); previewWatched = null; clearTimeout(previewTimer); }
  function previewRarity(root, name, id, press = false, from = null) {
    const R = window.DBLiteRarity, source = from || root?.querySelector('#preview');
    const shown = previewTry || id || window.DBLiteSpace?.get?.()?.rarity || '', listOpen = !!previewTry && rarityRow?.querySelector('.dblite-rarity-pop')?.hidden === false, turning = !!previewStage?.classList.contains('sp-turning');
    // Common (as printed) is DuelingBook's own picture: nothing over it.
    if (R && name && source && !press && !listOpen && !turning && plainFinish(shown)) { if (previewStage) previewStage.hidden = true; coverPreview(); previewKey = ''; return; }
    const box = source?.getBoundingClientRect();
    if (!R || !name || !box?.width || !box.height) { previewStage?.remove(); previewStage = null; coverPreview(); previewKey = ''; return; }
    if (!previewStyle?.isConnected) { previewStyle = element('style'); previewStyle.id = 'dblite-rarity-preview'; previewStyle.textContent = PREVIEW_CSS; document.head.append(previewStyle); }
    R.install();
    if (!previewStage) {
      previewStage = element('div', '', 'sp-rare-stage'); previewStage.setAttribute('role', 'group'); previewStage.setAttribute('aria-label', 'Card preview');
      const card = element('div', '', 'od-card'); previewStage.append(card); document.body.append(previewStage);
      // Turned by a drag: about 25 degrees at most, the light on the side it turns to.
      let from = null;
      const tilt = (rx, ry) => { card.style.setProperty('--rx', `${rx.toFixed(1)}deg`); card.style.setProperty('--ry', `${ry.toFixed(1)}deg`); card.style.setProperty('--mx', `${Math.round(50 + ry * 2)}%`); card.style.setProperty('--my', `${Math.round(45 - rx * 2)}%`); };
      const start = event => { event.preventDefault(); event.stopPropagation(); riseHalt(); from = { x: event.clientX, y: event.clientY }; previewStage.classList.add('sp-turning'); try { previewStage.setPointerCapture?.(event.pointerId); } catch { /* The stage's own moves still turn it. */ } };
      previewStage.__start = start;
      previewStage.addEventListener('pointerdown', event => { if (event.button === 0) start(event); });
      previewStage.addEventListener('pointermove', event => {
        if (!from) { const b = previewStage.getBoundingClientRect(); card.style.setProperty('--mx', `${Math.round((event.clientX - b.left) / b.width * 100)}%`); card.style.setProperty('--my', `${Math.round((event.clientY - b.top) / b.height * 100)}%`); return; }
        const k = 50 / Math.max(120, previewStage.offsetWidth); tilt(Math.max(-25, Math.min(25, -(event.clientY - from.y) * k)), Math.max(-25, Math.min(25, (event.clientX - from.x) * k)));
      });
      const release = () => { if (!from) return; from = null; previewStage.classList.remove('sp-turning'); tilt(0, 0); card.style.removeProperty('--mx'); card.style.removeProperty('--my');
        // Once it has sprung back, a Common card's copy goes again.
        setTimeout(() => { try { if (!from) rarityControls(document.getElementById('deck_constructor'), true); } catch { /* The next tick does it. */ } }, 600); };
      for (const type of ['pointerup', 'pointercancel']) previewStage.addEventListener(type, release);
      previewStage.addEventListener('pointerleave', () => { if (!from) { card.style.removeProperty('--mx'); card.style.removeProperty('--my'); } });
      previewStage.addEventListener('dblclick', event => { event.stopPropagation(); release(); tilt(0, 0); });
      for (const type of ['mousedown', 'click', 'contextmenu']) previewStage.addEventListener(type, event => event.stopPropagation());
    }
    previewStage.hidden = false; coverPreview();
    const card = previewStage.firstElementChild, pic = source.querySelector('img.pic')?.getAttribute('src') || '';
    const place = `${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.width)},${Math.round(box.height)}`;
    if (previewStage.dataset.place !== place) { previewStage.dataset.place = place; Object.assign(previewStage.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }); previewStage.style.setProperty('--cw', `${box.width}px`); previewKey = ''; }
    const key = `${name}|${pic}|${shown}|${place}`;
    if (key === previewKey) return;
    previewKey = key;
    // A fresh copy of DuelingBook's card, scaled to its place; no ids (they are DuelingBook's).
    const copy = source.cloneNode(true); copy.removeAttribute('id'); copy.removeAttribute('style'); copy.removeAttribute('aria-hidden'); copy.classList.remove('sp-quick-preview'); copy.classList.add('cardfront'); copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    copy.style.transform = `scale(${(box.width / 813).toFixed(4)})`; copy.style.width = '813px'; copy.style.height = '1185px';
    // The duel view's own rule for a card face scales its front by --s: the same here.
    const face = element('div', '', 'face'); face.style.setProperty('--s', (box.width / 813).toFixed(4)); face.append(copy);
    R.strip(card, card.__look); card.replaceChildren(face); card.setAttribute('aria-label', name);
    // The copy's pictures may come a few frames later: until they are there, the card under it stays seen (no blank).
    const loading = [...copy.getElementsByTagName('img')].filter(img => { img.removeAttribute('loading'); return !img.complete; });
    if (loading.length) { coverReady = false; coverPreview(); Promise.all(loading.map(img => img.decode?.().catch(() => {}))).then(() => { if (window.document && previewStage?.isConnected && previewStage.firstElementChild === card && card.contains(copy)) { coverReady = true; coverPreview(); } }); }
    else { coverReady = true; coverPreview(); }
    card.__look = R.decorate(card, plainFinish(shown) ? '' : shown, { face, name });
    risePlace();
  }
  // The Deck Constructor's wait, drawn by Spellspeed (player, 2026-11-26): while DuelingBook asks its server for the decks
  // (its own #dim shown by showDim, hidden by hideDim), a deck of paper card backs is shuffled and dealt into a fan in the middle
  // of the constructor, in a loop; when DuelingBook is done, the fan flies apart (260 ms) over the deck that appears. Nothing waits
  // for it: it lies over the page without taking a click, and is gone the moment it has flown. Transform and opacity only; with
  // reduced motion a still fan. Waits under 150 ms show nothing.
  const DEAL_CSS = `
.sp-deal{position:fixed;width:0;height:0;pointer-events:none;contain:layout style}
.sp-deal.sp-soon{animation:sp-deal-in .18s .15s both}@keyframes sp-deal-in{from{opacity:0}to{opacity:1}}
.sp-deal>i{position:absolute;left:-32px;top:-47px;width:64px;height:93px;border-radius:5px;box-sizing:border-box;
  background:radial-gradient(ellipse 34% 26% at 50% 50%,#0000 58%,#1d2433 60% 66%,#0000 68%),repeating-linear-gradient(45deg,#1d243314 0 1px,#0000 1px 5px),#efe6cf;
  border:2px solid #1d2433;box-shadow:inset 0 0 0 3px #efe6cf,inset 0 0 0 4px #1d243399,0 1px 2px #0005;
  transform-origin:50% 130%;transform:translate(calc(var(--k) * -.7px),calc(var(--k) * -.7px));
  animation:sp-deal 2.6s cubic-bezier(.45,.05,.3,1) infinite;will-change:transform}
@keyframes sp-deal{
  0%,6%{transform:translate(calc(var(--k) * -.7px),calc(var(--k) * -.7px))}
  15%{transform:translate(calc(var(--side) * 36px),calc(var(--k) * -.7px)) rotate(calc(var(--side) * 5deg))}
  27%,34%{transform:translate(calc(var(--k) * -.7px),calc(var(--k) * -.7px))}
  55%,80%{transform:rotate(var(--a)) translateY(-10px)}
  94%,100%{transform:translate(calc(var(--k) * -.7px),calc(var(--k) * -.7px))}}
.sp-deal.sp-out>i{animation:none;transition:transform .26s cubic-bezier(.3,0,.8,.6),opacity .26s linear;opacity:0}
@media(prefers-reduced-motion:reduce){.sp-deal>i{animation:none;transform:rotate(var(--a)) translateY(-10px)}.sp-deal.sp-out>i{transition:opacity .15s linear}}
html.sp-deck-loading #dim>:not(.background),html.sp-deck-loading .sa-load{visibility:hidden!important}`;
  let dealStyle = null, dealNode = null, dealTimer = 0, dimWatch = null, dimWatched = null, dealCheck = null;
  const dimShown = dim => !!dim && dim.style.display !== 'none' && dim.isConnected && getComputedStyle(dim).display !== 'none';
  // SS-128 (user, 2026-12-03): the deal plays on every real wait of DuelingBook's screens (opening a deck, the Duel Room's lists,
  // opening a duel to watch), never in a duel itself, and never when the dim is only the backdrop of one of DuelingBook's windows
  // (Export's choice, a message, a question): nothing is loading then.
  const DEAL_WINDOWS = ['msg', 'link', 'confirm2', 'confirm', 'input', 'input2', 'combo'];
  // A duel's own screens (duel, duel_start*, rps_start, tp_start*, siding) never get it; the Duel Room does (Codex review, 2026-12-03).
  const DUEL_LABEL = /^(?:duel(?!_room)|rps_|tp_start|siding)/;
  // DuelingBook's abortDim() can leave the dim shown with the page usable: after the 10 s safety, no new deal until the dim goes.
  let dealGaveUp = false;
  const dealWindowOpen = () => DEAL_WINDOWS.some(id => { const node = document.getElementById(id); return !!node && node.style.display !== 'none' && getComputedStyle(node).display !== 'none' && node.getBoundingClientRect().width > 0; });
  const dealScreen = () => !!window.currentLabel && !DUEL_LABEL.test(window.currentLabel) && !window.replay && !document.documentElement.classList.contains('dblite-own-on');
  const dealWanted = dim => { const shown = dimShown(dim); if (!shown) dealGaveUp = false; return shown && !dealGaveUp && dealScreen() && !dealWindowOpen(); };
  let dealAt = 0;
  function dealStart(opening = false) {
    if (dealNode || !opening && !dealScreen()) return;
    const root = window.currentLabel === 'deck_constructor' ? document.getElementById('deck_constructor') : null, laid = root?.getBoundingClientRect();
    // Opening, the constructor may not be laid out yet, and the other screens: the middle of the window.
    const box = laid?.width ? laid : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (!dealStyle?.isConnected) { dealStyle = element('style'); dealStyle.id = 'dblite-deck-deal'; dealStyle.textContent = DEAL_CSS; document.head.append(dealStyle); }
    dealNode = element('div', '', 'sp-deal'); dealNode.setAttribute('aria-hidden', 'true');
    const z = parseInt(getComputedStyle(document.getElementById('dim')).zIndex, 10);
    // Spellspeed's own screens (app.js, #dblite-app at 2147483000) lie over DuelingBook's dim: the deal goes just above them.
    const own = document.documentElement.dataset.saKind === 'own';
    Object.assign(dealNode.style, { left: `${box.left + box.width / 2}px`, top: `${box.top + box.height / 2}px`, zIndex: String(own ? 2147483001 : Number.isFinite(z) ? z + 1 : 9999) });
    for (let k = 0; k < 7; k++) {
      const card = element('i');
      card.style.setProperty('--k', String(k)); card.style.setProperty('--side', k % 2 ? '1' : '-1'); card.style.setProperty('--a', `${(k - 3) * 10}deg`);
      dealNode.append(card);
    }
    dealAt = performance.now(); if (opening) dealNode.classList.add('sp-soon');
    document.body.append(dealNode); document.documentElement.classList.add('sp-deck-loading');
    clearTimeout(dealSafety); dealSafety = setTimeout(() => { dealGaveUp = true; dealEnd(); }, 10000);
  }
  let dealSafety = 0;
  function dealEnd() {
    clearTimeout(dealTimer); dealTimer = 0;
    document.documentElement.classList.remove('sp-deck-loading');
    const node = dealNode; dealNode = null; clearTimeout(dealSafety);
    if (!node) return;
    // Over before it was seen (it fades in after 150 ms): gone at once.
    if (node.classList.contains('sp-soon') && performance.now() - dealAt < 160) { node.remove(); return; }
    // Each card flies off from where it is now, outward along its place in the fan.
    const cards = [...node.children], now = cards.map(card => getComputedStyle(card).transform);
    cards.forEach((card, k) => { card.style.animation = 'none'; card.style.transform = now[k] === 'none' ? '' : now[k]; });
    node.classList.add('sp-out');
    void node.offsetWidth;
    cards.forEach((card, k) => { const a = (k - 3) * 10; card.style.transform = `rotate(${a * 1.6}deg) translate(${(k - 3) * 46}px,${-150 - Math.abs(k - 3) * 10}px) scale(.9)`; });
    setTimeout(() => node.remove(), 300);
  }
  function dealWatch() {
    const dim = document.getElementById('dim');
    if (!dim || dim === dimWatched || typeof MutationObserver !== 'function') return;
    dimWatch?.disconnect(); dimWatched = dim;
    const check = dealCheck = () => {
      if (dealWanted(dimWatched)) { if (!dealNode && !dealTimer) dealTimer = setTimeout(() => { dealTimer = 0; if (dealWanted(dimWatched)) dealStart(); }, 150); }
      else if (dealNode || dealTimer) dealEnd();
    };
    dimWatch = new MutationObserver(check);
    dimWatch.observe(dim, { attributes: true, attributeFilter: ['style', 'class'] });
    check();
  }
  // The hovered card at once (player, 2026-11-26: "we can do the hover better than them"). DuelingBook shows a hovered card only once
  // the pointer has rested 50 ms on it (its preview timer, started again by every move over the card). Spellspeed shows the same card
  // at the same frame, from DuelingBook's own preview of it: what its preview settled on for a card is kept (its markup, read once),
  // and a card not previewed yet is made ahead, in idle time, by DuelingBook's card maker (CardFront, filled from the card's data as
  // its preview is, in the preview's own box). On hover that markup becomes a card of Spellspeed's own laid just after the preview,
  // its pictures taken from the browser's memory at once (a fresh picture element with a picture already loaded is complete before
  // the next paint; DuelingBook's own are lazy and come frames later). DuelingBook's preview then takes over and ours goes in the
  // same task. A rarity is laid over it at once. Pointer moved off before DuelingBook showed it: the card goes and DuelingBook's
  // preview is seen again. A card with no markup yet, or a picture not loaded yet, leaves the hover to DuelingBook.
  const QUICK_CARDS = '#deck_constructor :is(.search_card,.deck_card,.side_card,.extra_card)';
  let quick = null, quickFor = null, quickLeave = 0, quickWatch = null, quickWatched = null;
  const quickId = (node, $) => { const data = node && $(node).data(); return data ? `${data.id}|${data.pic ?? ''}` : ''; };
  // key -> { html, db: true when it is DuelingBook's own settled preview }
  const prepared = new Map();
  const keepPrepared = (key, html, db) => { if (prepared.size > 300) prepared.delete(prepared.keys().next().value); prepared.set(key, { html, db }); };
  const markupOf = node => node.outerHTML.replace(/^<div([^>]*?) id="preview"/, '<div$1');
  // Pictures kept loaded, ready to be shown at once: a picture element of our own that has loaded keeps its picture, while a new one,
  // even for a picture the browser has, may come frames later (measured: none complete before the next paint on a busy page). Each
  // picture a preview shows has its loaded elements here (as many as one card shows, the Level stars 12); our card borrows them
  // and gives them back when it goes. About 300 elements for a full constructor.
  const pool = new Map(); let pooled = 0;
  const visibleIn = (node, img) => { for (let n = img; n && n !== node; n = n.parentElement) if (n.style.display === 'none') return false; return true; };
  function poolFill(node) {
    const need = new Map();
    for (const img of node.getElementsByTagName('img')) { const src = img.getAttribute('src'); if (src && !/loading\.gif$/.test(src) && visibleIn(node, img)) need.set(src, (need.get(src) || 0) + 1); }
    for (const [src, n] of need) {
      const list = pool.get(src) || []; pool.set(src, list);
      while (list.length + (list.out || 0) < n && pooled < 900) { const safe = window.DBLiteRules?.pageImage(src); if (!safe) break; const img = new Image(); img.decoding = 'async'; img.src = safe; img.__spPool = src; list.push(img); pooled++; }
    }
  }
  function poolTake(node) {
    const taken = [], swaps = [];
    for (const img of [...node.getElementsByTagName('img')]) {
      const src = img.getAttribute('src');
      if (!src || /loading\.gif$/.test(src) || !visibleIn(node, img)) continue;
      const list = pool.get(src), at = list ? list.findIndex(one => one.complete && one.naturalWidth) : -1;
      if (at < 0) { for (const [, one] of taken) poolGive(one); return false; }
      const one = list.splice(at, 1)[0]; list.out = (list.out || 0) + 1; taken.push([img, one]);
    }
    for (const [img, one] of taken) { for (const { name, value } of img.attributes) if (name !== 'src' && name !== 'loading') one.setAttribute(name, value); img.replaceWith(one); swaps.push(one); }
    node.__spPooled = swaps; return true;
  }
  function poolGive(one) {
    const list = pool.get(one.__spPool); if (!list) return;
    one.remove(); for (const name of [...one.getAttributeNames()]) if (name !== 'src') one.removeAttribute(name);
    list.out = Math.max(0, (list.out || 0) - 1); list.push(one);
  }
  function quickDrop() {
    clearTimeout(quickLeave); quickFor = null;
    if (quick) { if (quick.isConnected) quick.remove(); for (const one of quick.__spPooled || []) poolGive(one); quick.__spPooled = null; quick = null; }
  }
  // A Pendulum's picture as DuelingBook's preview lays it: fitted to the picture's shape only when the picture was loaded as the preview
  // was filled (seldom: its pictures are lazy), else 707 px tall. Its last Pendulum tells which; markup made ahead follows it.
  let pendulumFitted = false, settledTimer = 0;
  // DuelingBook's preview takes a card's data and text at once, but its pictures later: content.js stages each picture written there
  // until a copy has loaded (no blank), so for that time (a frame, or the whole loading time) the preview shows the new card's
  // name with the previous card's art (player report, 2026-11-27: "the artwork flashes"). Its pictures are this card's once every
  // one shown is one of ours (`want`, the sources our card shows) and loaded; without `want`, once its art is its own picture.
  function previewPictured(preview, want, id) {
    for (const img of preview.getElementsByTagName('img')) {
      const src = img.getAttribute('src');
      if (!src || !visibleIn(preview, img)) continue;
      if (/loading\.gif$/.test(src) || want && !want.has(src) || !img.complete || !img.naturalWidth) return false;
    }
    if (want) return true;
    // In low-res/, card-pics/ (High) or small/ (Low), by DuelingBook's card image setting.
    const pic = /\/(?:low-res|card-pics|small)\/(\d+)\.jpg/.exec(preview.querySelector('img.pic')?.getAttribute('src') || '');
    return !pic || id == null || pic[1] === String(id);
  }
  function readSettled() {
    const $ = window.jQuery, preview = quickWatched, data = preview && $?.(preview).data();
    if (!data?.name || data.id == null || preview.style.display === 'none') return;
    // Its pictures still the previous card's: read when they come (each one written is a mutation, which asks again).
    if (!previewPictured(preview, null, data.id)) return;
    if (data.pendulum) { const height = preview.querySelector('.pic')?.style.height; if (height) pendulumFitted = height !== '707px'; }
    keepPrepared(`${data.id}|${data.pic ?? ''}`, markupOf(preview), true); poolFill(preview);
  }
  // Our card goes once DuelingBook's preview shows the same card with its own pictures there; until then it stays over it (the two
  // are the same card). A picture lands as a mutation; one that loads after landing is waited for frame by frame. At most 4.5 s
  // (content.js gives a picture up after 4 s), then ours goes anyway. DuelingBook moved on to another card: ours goes.
  let quickPoll = 0;
  const QUICK_WAIT = 4500;
  const quickPictured = () => !!quick && !!quickWatched && previewPictured(quickWatched, new Set((quick.__spPooled || []).map(one => one.__spPool)));
  function quickHandOver() {
    clearTimeout(settledTimer); settledTimer = setTimeout(readSettled, 400);
    quickCheck();
  }
  function quickCheck() {
    const $ = window.jQuery;
    if (!quickFor || !$ || !quickWatched) return;
    if (quickId(quickWatched, $) !== quickFor.key) { if (quickFor.met) quickDrop(); return; }
    quickFor.met ||= performance.now();
    if (quickPictured() || performance.now() - quickFor.met >= QUICK_WAIT) { quickDrop(); return; }
    if (!quickPoll) quickPoll = requestAnimationFrame(() => { quickPoll = 0; quickCheck(); });
  }
  function watchQuick(preview) {
    if (quickWatched === preview) return;
    quickWatch?.disconnect(); quickWatched = preview;
    quickWatch ||= new MutationObserver(quickHandOver);
    quickWatch.observe(preview, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'style'] });
  }
  function quickShow(card, force = false) {
    const $ = window.jQuery, root = document.getElementById('deck_constructor'), preview = root?.querySelector('#preview');
    if (!$ || !preview || window.currentLabel !== 'deck_constructor') return false;
    const data = $(card).data();
    if (!data?.name || data.id == null) return false;
    watchQuick(preview);
    const key = `${data.id}|${data.pic ?? ''}`, there = quickId(preview, $) === key && preview.style.display !== 'none';
    clearTimeout(quickLeave);
    let source = preview;
    // DuelingBook shows this card already: ours goes, unless its pictures are not there yet (then ours stays, or is made).
    if (there && !force && (quickFor?.key === key && quick?.isConnected ? quickPictured() : previewPictured(preview, null, data.id))) quickDrop();
    else if (force || quickFor?.key !== key || !quick?.isConnected) {
      const made = prepared.get(key);
      if (!made) { quickDrop(); queuePreviews(); return false; }
      // Parsed with its pictures lazy (none is fetched by the parse); each one shown is a loaded element of the pool.
      const box = document.createElement('template'); box.innerHTML = made.html;
      const node = document.importNode(box.content.firstElementChild, true);
      const old = quick; quickFor = null; quick = null;
      if (!poolTake(node)) { if (old) { if (old.isConnected) old.remove(); for (const one of old.__spPooled || []) poolGive(one); } poolFill(node); return false; }
      node.classList.add('sp-quick-preview'); node.setAttribute('aria-hidden', 'true');
      // The preview's own place (main.css: #preview{left:3px;top:7px}) and scale, from the preview's style, not its layout.
      const cs = getComputedStyle(preview);
      node.style.cssText = `position:absolute;left:${cs.left};top:${cs.top};transform:${preview.style.transform || cs.transform};transform-origin:0 0;opacity:1;display:block;pointer-events:none`;
      if (old?.isConnected) old.replaceWith(node); else preview.after(node);
      if (old) for (const one of old.__spPooled || []) poolGive(one);
      quick = node; quickFor = { key, name: data.name, data }; source = node;
    } else source = quick;
    // Its rarity, at once, laid over Spellspeed's card (DuelingBook's preview matches it once it takes over).
    try {
      const api = rarityApi(); let dbuddy = false; try { dbuddy = api?.S.rarityOwner?.() === 'dbuddy'; } catch { /* Ours. */ }
      const listOpen = rarityRow?.querySelector('.dblite-rarity-pop')?.hidden === false;
      if (api && !dbuddy && !listOpen && !previewStage?.classList.contains('sp-turning')) previewRarity(root, data.name, rarityOfName(api, data.name), false, source);
    } catch { /* DuelingBook's own preview. */ }
    // A new print replaces the previous Rise action.
    try { riseTrack(key, data); } catch { /* No rise. */ }
    // Shown over DuelingBook's preview of the same card, its pictures still coming: ours goes when they are there.
    if (there && quickFor?.key === key) quickCheck();
    return true;
  }
  // Made ahead, in idle time: each card on screen with no markup yet, by DuelingBook's card maker in the preview's box (not seen:
  // it is out of sight for the few milliseconds it takes), its pictures fetched. A card already previewed by DuelingBook keeps that.
  let maker = null, prepareAsked = false, previewQueue = [], previewFactory = null;
  function queuePreviews() {
    const $ = window.jQuery;
    if (document.hidden || window.currentLabel !== 'deck_constructor' || typeof window.CardFront !== 'function' || !$) return;
    if (previewFactory !== window.CardFront) { previewFactory = window.CardFront; maker = null; }
    const todo = new Map();
    for (const card of document.querySelectorAll(QUICK_CARDS)) {
      const d = $(card).data();
      if (!d?.name || d.id == null) continue;
      const key = `${d.id}|${d.pic ?? ''}`;
      if (!prepared.has(key)) todo.set(key, d);
    }
    previewQueue = [...todo]; prepareSoon();
  }
  function prepareSoon() {
    if (prepareAsked || !previewQueue.length || document.hidden) return;
    prepareAsked = true;
    (window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 50)))(deadline => { prepareAsked = false; try { prepareVisible(deadline); } catch { /* Made by the hovers. */ } }, { timeout: 1000 });
  }
  function prepareVisible(deadline) {
    const $ = window.jQuery, preview = document.querySelector('#deck_constructor #preview');
    if (document.hidden || window.DBETTERRebuilding || window.currentLabel !== 'deck_constructor' || typeof window.CardFront !== 'function' || !$ || !preview?.parentElement || !previewQueue.length) return;
    maker ||= new window.CardFront();
    const node = maker[0], cs = getComputedStyle(preview);
    node.style.cssText = `position:absolute;left:${cs.left};top:${cs.top};transform:${preview.style.transform || cs.transform};transform-origin:0 0;visibility:hidden;pointer-events:none`;
    preview.after(node);
    try {
      let first = true;
      while (previewQueue.length && (deadline.timeRemaining() >= 6 || (first && deadline.didTimeout))) {
        const [key, d] = previewQueue.shift(); first = false;
        if (prepared.has(key)) continue;
        maker.initializeFromData({ ...d });
        if (d.pendulum && !pendulumFitted) { const pic = node.querySelector('.pic'); if (pic) pic.style.height = '707px'; }
        const html = markupOf(node).replace(/ style="[^"]*visibility: hidden;[^"]*"/, '');
        keepPrepared(key, html, false); poolFill(node);
      }
    } finally { node.remove(); }
    prepareSoon();
  }
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || event.buttons || window.currentLabel !== 'deck_constructor') return;
    const card = event.target?.closest?.(QUICK_CARDS);
    if (!card || card.contains(event.relatedTarget)) return;
    panelOver = card;
    if (!panelTakes(card, event)) return;
    try { quickShow(card); } catch { quickDrop(); }
  }, true);
  document.addEventListener('pointerout', event => {
    if (!quickFor || !event.target?.closest?.(QUICK_CARDS) || event.relatedTarget?.closest?.(QUICK_CARDS)) return;
    clearTimeout(quickLeave);
    // DuelingBook shows nothing for a card left before its timer ran: after it, the card drawn early goes.
    quickLeave = setTimeout(() => {
      const $ = window.jQuery, shown = quickFor && $ && quickWatched && quickId(quickWatched, $) === quickFor.key;
      // DuelingBook shows it, its pictures still coming: ours goes with the hand-over (quickCheck), not before.
      if (shown && quickFor.met && performance.now() - quickFor.met < QUICK_WAIT && !quickPictured()) { quickCheck(); return; }
      quickDrop();
      if (!shown) try { rarityControls(document.getElementById('deck_constructor'), true); } catch { /* The tick does it. */ }
    }, 140);
  }, true);
  // Reaching the card panel (user, 2026-11-27): on its way from a card in the middle to the panel on the left, the pointer crosses
  // other cards, and each took the panel over. Two things keep the card it rested on there. A pointer moving fast toward the panel
  // lets a card it crosses take over only once it has stayed on it 150 ms (menus wait for the pointer's aim the same way); and a
  // middle click on a Deck, Extra, Side or search card pins it (user, 2026-12-02; the pin button on the panel does the same by touch
  // or keyboard; a plain click elsewhere or Esc lets it go; a plain click on a card never pins). Only the
  // previews wait: DuelingBook's right-click add/remove, its drag and the click itself stay its own.
  // The wait is the pointer's own: it ends as soon as the pointer slows down on the card or stops on it (no move for 32 ms), and
  // 150 ms at most; a hover that is not a fast move toward the panel shows the card at once, as before (user: fluid first).
  // 24 ms without a move, confirmed in a frame callback (panelIdle): a moving mouse sends one move each frame, handed over before
  // that frame's callbacks, so a slow frame (28 ms seen on a busy constructor) never reads as a stop.
  const HOLD_MS = 150, HOLD_IDLE = 24, AIM_SPEED = 0.3, SLOW_SPEED = 0.12; // px/ms: 300 and 120 px a second
  const PANEL_PARTS = '#deck_constructor :is(#preview,#preview_txt,.sp-quick-preview),.sp-rare-stage,.sp-rise,.dblite-pin-mark,.dblite-card-peek';
  const trail = [];
  // panelOver: the card under the pointer; panelHold: { card, timer } a crossed card waiting; panelPin: { key } the pinned card;
  // panelPress: { card, x, y, t } a left press on a card (its own preview goes through: it is the card being clicked).
  let panelOver = null, panelHold = null, panelPin = null, panelPress = null, panelPassing = null, pinMark = null;
  const cardKey = node => { const $ = window.jQuery, d = node && $?.(node).data(); return d?.id != null ? `${d.id}|${d.pic ?? ''}` : ''; };
  const shownKey = () => { const $ = window.jQuery, preview = document.querySelector('#deck_constructor #preview'); return $ && preview ? quickFor?.key && quick?.isConnected ? quickFor.key : quickId(preview, $) : ''; };
  // The panel's box, read at most once a second (no layout read on each hover).
  let panelBoxed = null;
  function panelBox() {
    const now = performance.now();
    if (panelBoxed && now - panelBoxed.at < 1000) return panelBoxed.box;
    const root = document.getElementById('deck_constructor'), boxes = ['#preview', '#preview_txt'].map(s => root?.querySelector(s)?.getBoundingClientRect()).filter(b => b?.width && b.height);
    const box = boxes.length ? { left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)), right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom)) } : null;
    // Nothing previewed yet (the panel hidden): read again next time rather than keep "no panel" for a second.
    panelBoxed = box ? { box, at: now } : null; return box;
  }
  // The pointer's speed over its last `ms` (px/ms), null with fewer than two samples there.
  function speedOver(ms) {
    const now = performance.now(), recent = trail.filter(p => now - p.t <= ms), a = recent[0], b = recent[recent.length - 1];
    return recent.length < 2 || b.t - a.t < 4 ? null : Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t);
  }
  // Fast toward the panel: the pointer's last 80 ms, carried on, meet the panel's box (24 px around it).
  function aiming(x, y) {
    const now = performance.now(); while (trail.length && now - trail[0].t > 80) trail.shift();
    const first = trail[0], dt = first ? now - first.t : 0;
    if (!first || dt < 8) return false;
    const vx = (x - first.x) / dt, vy = (y - first.y) / dt, p = Math.hypot(vx, vy) >= AIM_SPEED ? panelBox() : null;
    if (!p) return false;
    const box = [[x, vx, p.left - 24, p.right + 24], [y, vy, p.top - 24, p.bottom + 24]];
    if (box.every(([o, , lo, hi]) => o >= lo && o <= hi)) return false;
    let near = 0, far = Infinity;
    for (const [o, v, lo, hi] of box) {
      if (Math.abs(v) < 1e-6) { if (o < lo || o > hi) return false; continue; }
      const a = (lo - o) / v, b = (hi - o) / v; near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
      if (near > far) return false;
    }
    return true;
  }
  // Whether a card the pointer comes onto takes the panel now; a crossed one waits, a pinned panel keeps its card.
  function panelTakes(card) {
    const key = cardKey(card), last = trail[trail.length - 1];
    if (panelPin) return key === panelPin.key;
    if (panelHold?.card === card) return false;
    panelDrop();
    if (!key || key === shownKey() || !last || !aiming(last.x, last.y)) return true;
    panelHold = { card, timer: setTimeout(() => panelRelease(card), HOLD_MS), idle: setTimeout(() => panelIdle(card), HOLD_IDLE) };
    return false;
  }
  // Stopped on it: no move for HOLD_IDLE. Asked in the next frame: the browser hands a frame's pointer moves over before its frame
  // callbacks, so a timer run late after a busy task never mistakes a move still waiting to be delivered for a stop.
  function panelIdle(card) {
    requestAnimationFrame(() => {
      if (panelHold?.card !== card) return;
      const last = trail[trail.length - 1], since = last ? performance.now() - last.t : Infinity;
      if (since < HOLD_IDLE - 2) { clearTimeout(panelHold.idle); panelHold.idle = setTimeout(() => panelIdle(card), HOLD_IDLE - since); return; }
      panelRelease(card);
    });
  }
  function panelDrop() { if (!panelHold) return; clearTimeout(panelHold.timer); clearTimeout(panelHold.idle); panelHold = null; }
  // Still on it after the wait: it takes over, as it would have (Spellspeed's quick card, then DuelingBook's own preview).
  function panelRelease(card) {
    if (panelHold?.card !== card) return;
    panelDrop();
    if (panelOver !== card || !card.isConnected || panelPin || window.currentLabel !== 'deck_constructor') return;
    let ours = false; try { ours = quickShow(card); } catch { quickDrop(); }
    // Spellspeed's quick card is painted first; DuelingBook's own preview (its text, 20-40 ms of work) follows after that frame.
    // Still this card, on this screen, when it runs: a card the pointer went on meanwhile keeps the panel (audit, 2026-11-28).
    if (ours) requestAnimationFrame(() => setTimeout(() => {
      if (!panelPin && !panelHold && panelOver === card && card.isConnected && window.currentLabel === 'deck_constructor') panelShow(card);
    }, 0)); else panelShow(card);
  }
  function panelShow(card) {
    const $ = window.jQuery;
    if (!$ || typeof window.previewFront !== 'function' || cardKey(card) === shownKey() && !quick?.isConnected) return;
    panelPassing = card;
    try { window.previewFront($(card)); } catch { /* DuelingBook's next hover shows it. */ } finally { panelPassing = null; }
  }
  function panelPinTo(card) {
    const key = cardKey(card);
    if (!key) return;
    panelDrop();
    panelPin = { key }; panelShow(card); markPin();
  }
  function panelUnpin() { if (!panelPin) return; panelPin = null; markPin(); }
  // The card in the panel itself, whichever way it got there (the pin button: touch and keyboard have no middle click).
  function panelPinShown() { const key = shownKey(); if (!key || /^(?:undefined|null)?\|/.test(key)) return; panelDrop(); panelPin = { key }; markPin(); } // no card in the panel (no id): nothing to pin
  // The pin button, on the panel's card at its upper right corner, whenever the panel shows a card (user, 2026-12-02: a plain click
  // no longer pins; a middle click on a card, or this button by touch or keyboard, does). Pressed = pinned; pressing it again lets go.
  function markPin() {
    const preview = document.querySelector('#deck_constructor #preview'), b = window.currentLabel === 'deck_constructor' ? preview?.getBoundingClientRect() : null;
    if (!b?.width) { if (pinMark?.isConnected) pinMark.remove(); return; }
    if (!pinMark) {
      pinMark = element('button', '📌', 'dblite-pin-mark'); pinMark.type = 'button';
      pinMark.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); if (panelPin) panelUnpin(); else panelPinShown(); });
    }
    const pinned = !!panelPin;
    if (pinMark.getAttribute('aria-pressed') !== String(pinned)) {
      pinMark.setAttribute('aria-pressed', String(pinned)); pinMark.classList.toggle('is-pinned', pinned);
      pinMark.setAttribute('aria-label', pinned ? 'Unpin the card' : 'Pin this card');
      pinMark.title = pinned ? 'Pinned: this card stays here while you point at others. Click here, click elsewhere or press Esc to let it go.' : 'Pin this card: it stays here while you point at others (middle click on a card does the same).';
    }
    if (!pinMark.isConnected) document.body.append(pinMark);
    const left = `${Math.round(b.right - (pinMark.offsetWidth || 20) - 2)}px`, top = `${Math.round(b.top + 4)}px`;
    if (pinMark.style.left !== left) pinMark.style.left = left;
    if (pinMark.style.top !== top) pinMark.style.top = top;
  }
  // DuelingBook shows a hovered card through previewFront (after 50 ms on it, or at a press): a crossed card waiting, or another card
  // than the pinned one, is not shown. Spellspeed's own calls (a card made for the preview, not one of the page's cards) go through.
  function hookPanel() {
    const original = window.previewFront;
    if (typeof original !== 'function' || window.DBLiteRules?.hasHook?.(original, 'dblitePanelHold') || original.dblitePanelHold) return;
    const wrapped = function (...args) {
      const node = args[0]?.[0];
      if (node !== panelPassing && (panelPin || panelHold) && window.currentLabel === 'deck_constructor' && node?.nodeType === 1 && node.isConnected && node.matches?.(QUICK_CARDS)) {
        const pressed = panelPress?.card === node && panelPress.button === 0 && performance.now() - panelPress.t < 800;
        if (!pressed && (panelHold || cardKey(node) !== panelPin.key)) return undefined;
      }
      return original.apply(this, args);
    };
    Object.defineProperty(wrapped, 'dblitePanelHold', { value: true });
    window.DBLiteRules?.markHook?.(wrapped, original); Reflect.set(window, 'previewFront', wrapped);
  }
  document.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || window.currentLabel !== 'deck_constructor') return;
    trail.push({ x: event.clientX, y: event.clientY, t: performance.now() }); if (trail.length > 32) trail.shift();
    // A crossed card waiting: the pointer slowing down on it, or stopping there, lets it take over at once.
    const hold = panelHold;
    if (!hold || panelOver !== hold.card) return;
    const speed = speedOver(40);
    if (speed !== null && speed < SLOW_SPEED) { panelRelease(hold.card); return; }
    clearTimeout(hold.idle); hold.idle = setTimeout(() => panelIdle(hold.card), HOLD_IDLE);
  }, { capture: true, passive: true });
  document.addEventListener('pointerout', event => {
    if (!panelOver || !event.target?.closest?.(QUICK_CARDS) || event.relatedTarget?.closest?.(QUICK_CARDS)) return;
    // Off the cards: a crossed card waiting does not take over. It stays held 70 ms more: DuelingBook's own timer for it (50 ms
    // after the pointer came on it) reads a mouse position a few ms old and could still show it (seen live in a gap between cards).
    panelOver = null;
    const hold = panelHold;
    if (hold) { clearTimeout(hold.idle); clearTimeout(hold.timer); hold.timer = setTimeout(() => { if (panelHold === hold) panelDrop(); }, 70); }
  }, true);
  // A link of the panel (Access, an archetype…) runs its search: the pin lets go, so the results can be read by pointing at them.
  document.addEventListener('click', event => { if (panelPin && event.target?.closest?.('#preview_txt .dblite-card-ref')) setTimeout(panelUnpin, 0); }, true);
  // Pinning is explicit (user, 2026-12-02: a plain click pinned cards by accident): a middle click on a card pins it, or lets it go
  // when it is the pinned one; the pin button on the panel does the same for touch and keyboard. A plain press on another card stays
  // DuelingBook's (it shows that card) and lets the pin go; a press on the pinned card itself, or a right-click, keeps it.
  document.addEventListener('pointerdown', event => {
    if (window.currentLabel !== 'deck_constructor') return;
    const card = event.target?.closest?.(QUICK_CARDS), mouse = event.pointerType !== 'touch';
    if (card) {
      if (panelPin && event.button === 0 && panelPin.key !== cardKey(card)) panelUnpin();
      // A middle click on a result of an Access, Starters or Ideas list takes it out of that list (above): it does not pin; the pin button does.
      panelPress = mouse && (event.button === 0 || event.button === 1 && !card.hasAttribute('data-dblite-result')) ? { card, x: event.clientX, y: event.clientY, t: performance.now(), button: event.button } : null; return;
    }
    panelPress = null;
    if (panelPin && !event.target?.closest?.(PANEL_PARTS)) panelUnpin();
  }, true);
  // The middle press on a card would start the browser's scroll-by-drag; the middle click is the pin's.
  document.addEventListener('mousedown', event => { if (event.button === 1 && window.currentLabel === 'deck_constructor' && event.target?.closest?.(QUICK_CARDS)) event.preventDefault(); }, true);
  // A middle click (a press let go where it began, on the same card) pins the card, or lets go when it is the pinned one.
  document.addEventListener('pointerup', event => {
    const press = panelPress; panelPress = null;
    if (!press || press.button !== 1 || event.button !== 1 || event.pointerType === 'touch' || window.currentLabel !== 'deck_constructor') return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6 || event.target?.closest?.(QUICK_CARDS) !== press.card) return;
    if (panelPin && panelPin.key === cardKey(press.card)) panelUnpin(); else panelPinTo(press.card);
  }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && panelPin && window.currentLabel === 'deck_constructor') panelUnpin(); }, true);
  // hover: called for a new card in the preview, so the Deck's pips (unchanged by a hover) wait for the tick.
  function rarityControls(root, hover = false) {
    const api = root && window.currentLabel === 'deck_constructor' ? rarityApi() : null;
    if (!api) {
      previewStage?.remove(); previewStage = null; coverPreview(); previewKey = ''; unwatchPreview(); riseCancel();
      if (rarityRow || rarityPips) { closeRarityList(); rarityRow?.remove(); rarityRow = null; rarityShown = ''; rarityBuilt = ''; rarityPips = ''; document.querySelectorAll('#deck_constructor .dblite-rarity-pip').forEach(n => n.remove()); root?.classList.remove('dblite-rarity-on'); }
      return;
    }
    if (!rarityStyle) { rarityStyle = element('style'); rarityStyle.id = 'dblite-constructor-rarity'; rarityStyle.textContent = RARITY_CSS; }
    if (!rarityStyle.isConnected) document.head.append(rarityStyle);
    // The row, for the card in the preview: made once (its chips stay; what is pressed follows the card), its Custom rows when opened.
    const text = root.querySelector('#preview_txt'), name = root.querySelector('#preview .name_txt')?.textContent.trim() || '';
    // DBuddy's foils on: the finishes are DBuddy's rarities, set there; ours are not offered and no pip is drawn.
    let dbuddy = false; try { dbuddy = api.S.rarityOwner?.() === 'dbuddy'; } catch { /* Ours. */ }
    const R = window.DBLiteRarity, mixes = !!R?.PARTS && typeof R.compose === 'function';
    const now = name && !dbuddy ? rarityOfName(api, name) : null, shown = JSON.stringify([name, now, rarityVersion, dbuddy, riseWanted]);
    const build = JSON.stringify([dbuddy, mixes, api.list.map(r => r.id + r.label + (r.colour || ''))]);
    if (text && name && (shown !== rarityShown || build !== rarityBuilt || rarityRow?.parentElement !== text)) {
      const sameCard = rarityShown && JSON.parse(rarityShown)[0] === name;
      rarityShown = shown;
      if (rarityRow && build !== rarityBuilt) { closeRarityList(); rarityRow.remove(); rarityRow = null; }
      if (!rarityRow) {
        rarityBuilt = build;
        rarityRow = element('div', '', 'dblite-rarity-row'); rarityRow.setAttribute('role', 'group'); rarityRow.setAttribute('aria-label', 'Finish');
        const chips = [element('b', 'Finish')];
        if (dbuddy) {
          const off = element('button', 'set in DBuddy', 'dblite-finish-chip'); off.type = 'button'; off.setAttribute('aria-disabled', 'true');
          off.title = "DBuddy's foils are on: card finishes are its rarities, set in DBuddy"; chips.push(off);
        } else {
          for (const r of api.list) {
            const chip = element('button', r.label, 'dblite-finish-chip dblite-finish-preset'); chip.type = 'button'; chip.dataset.rarity = r.id; tint(chip, r);
            const tryOn = () => { riseHalt(); previewTry = r.id; rarityControls(root, true); }, tryOff = () => { if (previewTry === r.id) { previewTry = null; rarityControls(root, true); } };
            chip.addEventListener('mouseenter', tryOn); chip.addEventListener('focus', tryOn); chip.addEventListener('mouseleave', tryOff); chip.addEventListener('blur', tryOff);
            chip.addEventListener('click', event => {
              event.stopPropagation(); previewTry = null;
              const card = root.querySelector('#preview .name_txt')?.textContent.trim() || '', api2 = rarityApi();
              if (!card || !api2) return;
              try { api2.S.setRarity(card, rarityOfName(api2, card) === r.id ? null : r.id); } catch { /* Not stored. */ }
              rarityVersion++; rarityControls(root);
            });
            chips.push(chip);
          }
          if (mixes) {
            const more = element('button', 'Custom ▸', 'dblite-finish-chip dblite-finish-custom'); more.type = 'button'; more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-haspopup', 'true');
            more.addEventListener('click', event => {
              event.stopPropagation();
              const card = root.querySelector('#preview .name_txt')?.textContent.trim() || '', api2 = rarityApi(), pop = rarityRow.querySelector('.dblite-rarity-pop');
              if (!pop.hidden || !card || !api2) closeRarityList(); else openRarityList(api2, card, root);
            });
            chips.push(more);
          }
        }
        // Rise is a switch, not a finish (user, 2026-11-27: could not find how to turn it off): a small on/off track before its name.
        const rise = element('button', '', 'dblite-finish-chip dblite-finish-rise'); rise.type = 'button';
        const track = element('span', '', 'dblite-rise-switch'); track.setAttribute('aria-hidden', 'true'); rise.append(track, 'Rise');
        rise.addEventListener('click', event => { event.stopPropagation(); riseToggle(root); });
        const pop = element('div', '', 'dblite-rarity-pop'); pop.setAttribute('role', 'group'); pop.setAttribute('aria-label', 'Custom finish'); pop.hidden = true;
        rarityRow.append(...chips, rise, pop);
        for (const type of ['mousedown', 'pointerdown', 'contextmenu', 'dblclick']) rarityRow.addEventListener(type, event => event.stopPropagation());
        rarityRow.addEventListener('keydown', rarityKeys);
      }
      if (!sameCard || dbuddy) closeRarityList();
      const rise = rarityRow.querySelector('.dblite-finish-rise');
      rise.setAttribute('aria-pressed', String(riseWanted));
      rise.title = riseWanted ? 'Click or tap the artwork to raise its cut-out. Drag to turn the card.' : 'Enable click-to-rise for artwork with a cut-out';
      if (!dbuddy) markFinish(api, name);
      if (rarityRow.parentElement !== text) text.append(rarityRow);
      // DuelingBook scales its whole stage: the row is the same size on screen whatever that scale (read when the row is drawn),
      // and the text starts below it, however many lines its chips take.
      const box = text.getBoundingClientRect(), k = box.height && text.offsetHeight ? Math.round(text.offsetHeight / box.height * 1000) / 1000 : 1;
      if (root.style.getPropertyValue('--dblite-ui-k') !== String(k)) root.style.setProperty('--dblite-ui-k', String(k));
      const pad = `${Math.round(rarityRow.offsetHeight + 8 * k)}px`;
      if (rarityRow.offsetHeight && root.style.getPropertyValue('--dblite-finish-pad') !== pad) root.style.setProperty('--dblite-finish-pad', pad);
    }
    const on = !!(text && name && rarityRow?.parentElement === text);
    if (!on && rarityRow) { closeRarityList(); rarityRow.remove(); rarityShown = ''; }
    try { if (dbuddy) unwatchPreview(); else watchPreview(root); if (!(quickFor && quick?.isConnected)) previewRarity(root, on && !dbuddy ? name : '', now); } catch { /* The preview is an extra: the row works without it. */ }
    try { const $ = window.jQuery, preview = root.querySelector('#preview'); if (!(quickFor && quick?.isConnected) && $ && preview && preview.style.display !== 'none') riseTrack(quickId(preview, $)); } catch { /* No rise. */ }
    root.classList.toggle('dblite-rarity-on', on);
    if (hover) return;
    const pipSettings = JSON.stringify([rarityVersion, build, dbuddy]);
    if (!builderPipsDirty && pipSettings === builderPipSettings) return;
    builderPipsDirty = false; builderPipSettings = pipSettings;
    // The pips: drawn again when a card, a finish or the presets change (DuelingBook rebuilds its card elements on each change).
    const cards = [...document.querySelectorAll(RARITY_CARDS)], names = cards.map(card => card.querySelector('.name_txt')?.textContent.trim() || '');
    const pips = JSON.stringify([names, rarityVersion, build, dbuddy, cards.length && cards.filter(card => card.querySelector(':scope>.dblite-rarity-pip')).length]);
    if (pips === rarityPips) return;
    if (dbuddy) { for (const pip of document.querySelectorAll('#deck_constructor .dblite-rarity-pip')) pip.remove(); rarityPips = JSON.stringify([names, rarityVersion, build, dbuddy, 0]); return; }
    let count = 0;
    cards.forEach((card, i) => {
      const id = names[i] ? rarityOfName(api, names[i]) : null, r = id && !plainFinish(id, api) ? finishInfo(api, id) : null, had = card.querySelector(':scope>.dblite-rarity-pip');
      if (!r) { had?.remove(); return; }
      const pip = had || element('span', '', 'dblite-rarity-pip'); pip.title = r.label; pip.dataset.rarity = r.id; count++;
      const colour = safeColour(r.colour); if (colour) pip.style.setProperty('--dblite-rarity-colour', colour); else pip.style.removeProperty('--dblite-rarity-colour');
      if (!had) card.append(pip);
    });
    // A pip is 10 px on screen whatever the cards' scale (read once per redraw of the pips).
    if (count) { const card = cards.find(c => c.querySelector(':scope>.dblite-rarity-pip')), w = card?.getBoundingClientRect().width || 0, k = w && card.offsetWidth ? card.offsetWidth / w : 1; root.style.setProperty('--dblite-pip-k', String(Math.round(k * 1000) / 1000)); }
    rarityPips = JSON.stringify([names, rarityVersion, build, dbuddy, count]);
  }
  // The pictures of each deck shown here (its Main and Extra Deck), kept in this browser by the deck's name: the duel view loads them
  // when a duel or Solo with that deck starts, so a card drawn shows its face at once (M'boss review of trial 2: a first draw showed its
  // sleeve 70-170 ms while its picture came). Pictures' addresses only, 12 decks at most; nothing is sent anywhere.
  const DECK_PICTURES_KEY = 'spellspeed-deck-pictures';
  let deckPicturesSeen = '';
  function noteDeckPictures() {
    const name = window.currentLabel === 'deck_constructor' && typeof window.deck?.data === 'string' ? window.deck.data : '';
    if (!name) return;
    const pics = [];
    for (const list of [window.deck_filled_arr, window.extra_filled_arr]) for (const front of Array.isArray(list) ? list : []) {
      const shown = front?.[0]?.querySelector?.('img.pic')?.getAttribute('src') || '', id = Number(front?.data?.('id'));
      const usable = /^https:\/\/images\.duelingbook\.com\/[\w/.-]+$/.test(shown) && !/blank\.|loading\./.test(shown);
      const pic = usable ? shown : (id > 0 ? `https://images.duelingbook.com/low-res/${id}.jpg` : '');
      if (pic && !pics.includes(pic)) pics.push(pic);
    }
    const seen = name + '\n' + pics.join('\n');
    if (!pics.length || seen === deckPicturesSeen) return;
    deckPicturesSeen = seen;
    try {
      const all = JSON.parse(localStorage.getItem(DECK_PICTURES_KEY) || '{}'), next = { [name]: pics };
      for (const [key, value] of Object.entries(all && typeof all === 'object' ? all : {})) if (key !== name && Object.keys(next).length < 12) next[key] = value;
      localStorage.setItem(DECK_PICTURES_KEY, JSON.stringify(next));
    } catch { /* Only a head start: the duel view loads the pictures as they come without it. */ }
  }
  let builderRoot = null, builderFrame = null, builderCheckedAt = -Infinity, builderDeck = null;
  const deckPanelUpdates = new Set();
  let builderStorageCheck = false;
  function watchDeckPanel(refresh) {
    deckPanelUpdates.add(refresh);
    const fallback = setInterval(() => { if (!document.hidden && !window.DBETTERRebuilding) queueBuilderRefresh(true); }, 2000);
    return () => { deckPanelUpdates.delete(refresh); clearInterval(fallback); };
  }
  let builderPipsDirty = true, builderPipSettings = '', builderPreviewsDirty = true, builderPicturesDirty = true;
  const builderVisible = () => window.document && !document.hidden && !window.DBETTERRebuilding && window.currentLabel === 'deck_constructor';
  const builderCards = '.search_card,.deck_card,.side_card,.extra_card';
  const builderDeckCards = '.deck_card,.side_card,.extra_card';
  function builderDeckChanged() {
    if (!builderVisible()) return;
    builderPreviewsDirty = builderPicturesDirty = builderPipsDirty = true;
    queueBuilderRefresh();
  }
  function builderMutations(records) {
    let previews = false, deck = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target?.closest('.name_txt') || record.attributeName === 'src' && target?.matches('img.pic')) {
        previews ||= !!target.closest(builderCards); deck ||= !!target.closest(builderDeckCards);
      }
      if (record.type === 'childList') for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node.nodeType !== 1) continue;
        if (node.matches(builderCards) || node.querySelector(builderCards)) previews = true;
        if (node.matches(builderDeckCards) || node.querySelector(builderDeckCards)) deck = true;
        if (node.matches('.name_txt') || node.querySelector('.name_txt')) {
          previews ||= !!target?.closest(builderCards); deck ||= !!target?.closest(builderDeckCards);
        }
      }
    }
    if (deck) builderPipsDirty = builderPicturesDirty = true;
    if (previews) builderPreviewsDirty = true;
    return previews || deck;
  }
  function refreshBuilderCards(root, fullRarity = false) {
    if (builderPicturesDirty) { builderPicturesDirty = false; try { noteDeckPictures(); } catch { /* Optional prefetch. */ } }
    if (fullRarity || builderPipsDirty) try { rarityControls(root); } catch { /* The finishes are optional. */ }
    if (builderPreviewsDirty || typeof window.CardFront === 'function' && previewFactory !== window.CardFront) {
      builderPreviewsDirty = false; queuePreviews();
    }
  }
  function queueBuilderRefresh(checkStorage = false) {
    builderStorageCheck ||= checkStorage;
    if (builderFrame !== null || document.hidden || window.DBETTERRebuilding || !builderRoot && !deckPanelUpdates.size) return;
    builderFrame = requestAnimationFrame(() => {
      builderFrame = null;
      if (builderVisible() && builderRoot?.isConnected && (builderPipsDirty || builderPreviewsDirty || builderPicturesDirty)) refreshBuilderCards(builderRoot);
      if (document.hidden || window.DBETTERRebuilding) return;
      const checkStorage = builderStorageCheck; builderStorageCheck = false;
      for (const refresh of deckPanelUpdates) refresh(checkStorage);
    });
  }
  const builderObserver = new MutationObserver(records => { if (builderVisible() && builderMutations(records)) queueBuilderRefresh(); });
  function watchBuilder(root) {
    if (builderRoot === root) return;
    builderObserver.disconnect(); builderRoot = root; builderDeck = null; builderCheckedAt = -Infinity;
    builderPipsDirty = builderPreviewsDirty = builderPicturesDirty = true; previewQueue = [];
    if (root) builderObserver.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src'] });
  }
  document.addEventListener('visibilitychange', () => {
    if (!builderVisible()) { watchBuilder(null); return; }
    watchBuilder(document.getElementById('deck_constructor')); queueBuilderRefresh(true);
  });
  window.addEventListener('dblite-rarity', () => { if (builderVisible()) { builderPipsDirty = true; queueBuilderRefresh(); } });
  function tick() {
    if (window.DBETTERRebuilding) return;
    if (document.getElementById('deck_constructor')) warmDescribe();
    // A window opened or closed over the dim, or the screen changed, without a change to the dim itself: checked again here.
    try { dealWatch(); dealCheck?.(); } catch { /* DuelingBook's own wait. */ }
    navigation();
    advancePractice();
    hookDeckHistory();
    hookNeuronExport();
    duelSideControls();
    document.documentElement.classList.toggle('dblite-in-constructor', window.currentLabel === 'deck_constructor');
    // Here the chat buttons' own tooltips would cover the deck controls (night.css): a title by the cursor instead.
    for (const [id, title] of [['chat_btn', 'Public Chat'], ['private_btn', 'Private Chat'], ['online_btn', 'Online Users']]) {
      const button = document.getElementById(id), want = window.currentLabel === 'deck_constructor' ? title : null;
      if (button && button.getAttribute('title') !== want) want ? button.setAttribute('title', want) : button.removeAttribute('title');
    }
    // The kept Access, Starters and Ideas ranks do not follow a card changed in place: they go with the constructor.
    if (window.currentLabel !== 'deck_constructor') { watchBuilder(null); if (panelPin || pinMark?.isConnected) panelUnpin(); panelDrop(); panelOver = null; riseCancel(); closeSoloSettings(); closeOverviewSettings(); closeDeckMenu(); if (wasConstructor && active) restoreCards(); if (wasConstructor) { fetchRankCache.clear(); stopDeckWorker(); } wasConstructor = false; return; }
    if (document.hidden) return;
    // The catalog's name order, made while the page is idle, before the first search needs it.
    if (!nameRankAsked && Array.isArray(window.Cards) && window.Cards.length) { nameRankAsked = true; (window.requestIdleCallback || (fn => setTimeout(fn, 200)))(() => { try { nameRanks(); } catch { /* Made by the first search. */ } }, { timeout: 5000 }); }
    soloControls();
    applyOverview(); if (!ui && overviewExtra()) applyDeckScale(currentWidth());
    compactControls(document.getElementById('deck_constructor'));
    deckUndoControls(document.getElementById('deck_constructor'));
    const constructorRoot = document.getElementById('deck_constructor');
    deckNameWarning(constructorRoot);
    watchBuilder(constructorRoot);
    builderMutations(builderObserver.takeRecords());
    if (builderDeck !== window.deck) { builderDeck = window.deck; builderPicturesDirty = true; }
    // Native slot data can change without a DOM mutation.
    const now = performance.now();
    if (now - builderCheckedAt >= 3000) {
      builderCheckedAt = now; builderPipsDirty = builderPreviewsDirty = builderPicturesDirty = true;
    }
    refreshBuilderCards(constructorRoot, true);
    try { hookPanel(); markPin(); } catch { /* The panel follows the pointer as DuelingBook's does. */ }
    for (const [cls, on] of [['dblite-has-name-warning', !!nameWarning.box && !nameWarning.box.hidden && nameWarning.box.parentElement === constructorRoot], ['dblite-has-guide', !!constructorRoot?.querySelector('.dbetter-guide-button')]]) if (constructorRoot && constructorRoot.classList.contains(cls) !== on) constructorRoot.classList.toggle(cls, on);
    if (soloButton && !practicePlan) soloButton.disabled = false;
    if (!ui && window.cards_fingerprint && window.Cards?.length && !window.awaiting_cards) build();
    if (!ui || !active) return;
    const deckChanged = prepareStarterDeck();
    if (!wasConstructor || deckChanged && reverseOf(controls.fetches?.value)?.mode === 'starters') { wasConstructor = true; run(); }
    const genesys = !!window.ShowingPoints;
    controls.pointsRow.hidden = !genesys;
    if (applyAnnounced() && query) run();
    if (lastGenesys !== undefined && lastGenesys !== genesys && query) run();
    lastGenesys = genesys;
  }
  const helperCache = {};
  window.DBETTERConstructor = Object.freeze({ tick, autoColumns, quickTry: card => quickShow(card, true), quickState: card => { const d = card && window.jQuery?.(card).data(), made = d && prepared.get(`${d.id}|${d.pic ?? ''}`); return { prepared: prepared.size, pooled, shown: !!quick?.isConnected, fitted: pendulumFitted, has: !!made, db: !!made?.db }; }, resize: () => { if (active && wasConstructor) render(); }, aliases,
    // A card's names for a name search, normalized: its own and the names it is always treated as ("Power Patron" for Theorealized Medius).
    names: card => card?.name ? indexedText(card).name : [], textMatch, inRange, matches, effectCategories: card => [...categoriesOf(card)], statMatch, searchWidth: currentWidth,
    searchFor, searchFetchers, catalogCard, archetypesOf, fetches, fetchRank: relatedRank, fetchClauses, fitsPhrase, phraseRequest, materialRecipe,
    searchSupport, searchNeed, searchLabWay, openingOdds, handChances, oddsClasses, suggestOddsRoles, showOdds, undoDeck, historyEncode, historyDecode, historyStore, recordDeckVersion, deckHistoryDiff, historyChangeText, historyWhen, loadDeckVersion, showHistory, hookDeckHistory, ratedRecords, ratedText, sidingCheck, sidingLists, sidingState, sidingPatterns, showSiding, applySiding, sidingStability, sidingOddsMarks, sidingStates, sidingPrintHtml, sidingDeckSnapshot, openSidingExport, sidingPdf, downloadSidingPdf, sidingImageFiles, sidingStitchScale, exportSidingImages,
    // Describe search: the query read, a card's rank against it, and why a result of the current search matched ([{ label, text }]).
    describeRead: raw => describeRead(String(raw ?? '')), describeRank: (card, raw) => describeRank(card, describeRead(String(raw ?? ''))),
    describeWhy: card => query?.described?.active && card ? environmentCache?.describeHits?.get(card)?.why || null : null,
    summonLabEnabled: SUMMON_LAB_ENABLED, synergyEnabled: SYNERGY_ENABLED,
    labNeeds: (card, ids, mode = 'includes') => !ids && !SUMMON_LAB_ENABLED ? null : labNeeds(card, ids ? labOf(`${mode}:${ids.map(labItemValue).join(',')}`) : labOf(controls.lab?.value)),
    labDetail: (card, ids, mode = 'includes') => !ids && !SUMMON_LAB_ENABLED ? null : labDetail(card, ids ? labOf(`${mode}:${ids.map(labItemValue).join(',')}`) : labOf(controls.lab?.value)),
    starterStep: card => { const reverse = reverseOf(controls.fetches?.value); return ['starters', 'ideas'].includes(reverse?.mode) && card ? environmentCache?.starterSteps?.get(card) || null : null; },
    // How the starter reaches its step: { move: 'get' | 'summon' (from the Extra Deck) | 'destroy' (in the Deck), self: the step destroys itself },
    // action: what the step does to the card; or the card on its own: { move: 'direct', action, chance }. An Ideas line
    // adds idea: { starter, step: what each needs, generic: the step finds any card of that kind }.
    starterHow: card => { const reverse = reverseOf(controls.fetches?.value); return ['starters', 'ideas'].includes(reverse?.mode) && card ? environmentCache?.starterHow?.get(card) || null : null; },
    // For checks outside a search: the step list and the members are worked out once per card / archetype.
    starterRank: (card, target) => { if (helperCache.target !== target) helperCache.target = target, helperCache.via = starterVia(target), helperCache.steps = null; return starterRank(card, target, helperCache.via); },
    ideaRank: (card, target) => { if (helperCache.target !== target) helperCache.target = target, helperCache.via = starterVia(target), helperCache.steps = null; helperCache.steps ||= ideaVia(target); return ideaRank(card, target, helperCache.via, helperCache.steps); },
    supportRank: (card, name) => { if (helperCache.name !== name) helperCache.name = name, helperCache.members = archetypeMembers(name); return supportRank(card, name, helperCache.members); },
    labGenericLabel, labItemValue,
    evaluateLab: (ids, mode = 'exact', callbacks) => evaluateLab(`${mode}:${ids.map(labItemValue).join(',')}`, callbacks),
    labRank: (card, ids, mode = 'exact') => labRank(card, labOf(`${mode}:${ids.map(labItemValue).join(',')}`)),
    searchMaterials: (ids, mode = 'exact') => { if (!SUMMON_LAB_ENABLED || !ui || !active || window.currentLabel !== 'deck_constructor') return false; recordQuery(true); clearSearch(); controls.lab.value = `${mode}:${ids.map(labItemValue).join(',')}`; run(); recordQuery(true); return !!labOf(controls.lab.value); },
    accessActions: (deck = 'main') => [...accessActions[deck]], setAccessActions: (list, deck = 'main') => { setAccessActions(list, deck); if (active) run(); },
    returnToDeck: plan => {
      if (!window.solo || !window.duelist || window.replay || typeof window.exitDuel !== 'function' || typeof window.gotoDeckConstructor !== 'function') return false;
      const deck = window.decks?.find(d => Number(d.id) === Number(plan.deckId));
      if (!deck) return false;
      window.exitDuel(false); window.deck = deck;
      // Native options use deck labels as values; select by index like DuelingBook so its proxy shows the name.
      const index = window.decks.indexOf(deck);
      if (index >= 0 && typeof window.decklist_cb.selectedIndex === 'function') window.decklist_cb.selectedIndex(index); else window.decklist_cb.val(deck.label ?? String(deck.id));
      window.gotoDeckConstructor(true); return true;
    },
    takePractice: () => { if (!practicePlan || practicePlan.stage !== 'opening' || !window.solo || !window.duelist || window.replay || !window.duel_active) return null; const plan = practicePlan; plan.showStatus(''); practicePlan = null; return plan; }
  });
})();
