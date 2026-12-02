/* DBETTER, GPL-3.0-only. See NOTICE.txt. */
(function (root) {
  'use strict';
  const defaults = Object.freeze({ animations: true, sounds: true, replay: true, drag: true, doubleClick: true, declare: true, declareEffects: false, effectGuess: false, ownDuelView: false, looks: true, effectText: true, effectOcg: false, effectColors: true, normalSummon: true, fan: true, contextMenu: true, quickActions: true, shortcuts: true, handHover: true, pileHover: true, autoRps: true, skipIntro: true, hideDeclarationChat: true, dragDefense: true, dragSet: true, dropWheel: true, dragReveal: true, dragAttack: true, doubleClickPiles: true, doubleClickSet: true, signalKeys: true, zoneKeys: true, cardKeys: true, sortKey: true, peekKey: true, quickButtons: true, cardMacros: true, cardMotion: true, lively: true, steadyMotion: false, softEffects: false, refinedEffects: true, declareGlow: false, replaySpeed: true, replayRewind: true, replayNotes: true, replayVideo: true, refinedSounds: true, ownSounds: false, ownMellow: false, volumeControl: true, adaptiveLayout: true, adaptiveDock: false, adaptiveConstructor: true, hideZoomNotice: true, hideScreenshotButton: true, hideSummonSpiral: false, blockAutoFocus: true, zoneKeysSend: true, previewLinks: true, namePeek: true, keepHandRevealed: true, clickDrop: true, chatWheel: true, touchControls: true, touchLayout: true, touchTapMenu: true, actionHistory: true, duelLayout: true, darkTextBoxes: true, retryLogin: true, guideButton: true });
  const themeIds = Object.freeze(['night', 'classic', 'abyss', 'ember', 'dusk']);
  const themeId = name => name === 'mist' ? 'classic' : themeIds.includes(name) ? name : undefined;
  // Quick chat wheel: up to 8 short messages (each deck can add its own in the constructor).
  const defaultChat = Object.freeze(['gg', 'glhf', 'mc', 'ty', 'gl', 'np', 'wait', 'ok']);
  function chatList(value, fallback = defaultChat) {
    if (!Array.isArray(value)) return [...fallback];
    return [...new Set(value.filter(text => typeof text === 'string').map(text => text.replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean))].slice(0, 8);
  }
  function preferenceGroups(android = false) { return [
    ['Drag & drop', [
      ['drag', 'Drag and drop', 'Drag cards to play them, send them or attack.'],
      ['dragDefense', 'Shift modifiers', 'Shift while dropping: Defense, Set a Spell or Trap, bottom of the Deck, face-down banish.', 'drag'],
      ['dragSet', 'Alt to Set', 'Alt while dropping Sets a monster from your hand.', 'drag'],
      ['dragReveal', 'Reveal to opponent', 'Drop a hand card on the opponent’s hand to show it.', 'drag'],
      ['dragAttack', 'Attack opponent targets', 'Drop a monster on an opponent’s monster or hand to attack.', 'drag'],
      ['normalSummon', 'Ctrl-drag to Normal Summon', 'Ctrl while dropping a hand card on an empty Monster Zone.', 'drag'],
      ['dropWheel', 'Position wheel', 'Dropping a card on an empty zone asks how to play it. Shift, Ctrl and Alt still choose directly; W turns it on or off in a duel.', 'drag'],
      ['clickDrop', 'Click, then click a zone', 'In an open pile, click a card, then click where it goes. Esc or right-click cancels.', 'drag'],
      ['doubleClick', 'Double-click actions', 'Double-click a pile to open it, a Set card to flip it.'],
      ['doubleClickPiles', 'Double-click piles', 'Open Deck, Extra, GY, banished and material viewers.', 'doubleClick'],
      ['doubleClickSet', 'Double-click set cards', 'Flip set field cards face-up.', 'doubleClick']
    ]],
    ['Keyboard & card actions', [
      ['shortcuts', 'Keyboard shortcuts', ''],
      ['signalKeys', 'Signal keys', 'OK and thinking. Hold them for keep going and big think.', 'shortcuts'],
      ['zoneKeys', 'Zone keys', 'Open Extra Deck, Deck, GY and banished.', 'shortcuts'],
      ['zoneKeysSend', 'Zone keys send hovered card', 'With the pointer on one of your cards, a zone key sends it there.', 'shortcuts'],
      ['cardKeys', 'Card keys', 'Declare or target the hovered card.', 'shortcuts'],
      ['sortKey', 'Sort key', 'Toggle sorting in the pile viewer.', 'shortcuts'],
      ['peekKey', 'See-through key', 'Makes an open pile see-through.', 'shortcuts'],
      ['blockAutoFocus', 'Block DuelingBook auto-focus', 'DuelingBook no longer moves your cursor into chat and search boxes, so keys keep working.'],
      ['declare', 'Double-click to declare', 'In the hand, on the field, in the GY, banished and face-up Extra Deck Pendulums.'],
      ['declareEffects', 'Say which effect', 'Declaring a card with several effects asks which one and says it in the duel chat.'],
      ['effectGuess', 'Guess which effect (beta)', 'In the Spellspeed duel view, the log says which effect a declaration most likely means. Nothing is sent.'],
      ['effectText', 'Separate effects in card text', 'Each effect on its own line, with its number (①②③).'],
      ['effectOcg', 'OCG-style card text', 'Summoning conditions and once-per-turn limits first, as on OCG cards. Off: the printed order.', 'effectText'],
      ['effectColors', 'Effect colours', 'A light colour for each effect in the card text.', 'effectText'],
      ['previewLinks', 'Clickable names in card preview', 'Click a quoted name, archetype or stat in the card text to list the cards it means.'],
      ['namePeek', 'Hover a named card to see it', 'Point at a quoted card name to see that card.', 'previewLinks'],
      ['chatWheel', 'Quick chat wheel', 'A Chat button in duels with short messages (gg, glhf…), your deck’s own first.'],
      ['contextMenu', 'Right-click actions', 'Right-click a card for its actions, or use DuelingBook’s hover menu.'],
      ['keepHandRevealed', 'Keep hand revealed', 'DuelingBook’s Show hand also offers to keep your whole hand revealed until you choose Stop.'],
      ['quickActions', 'Game actions & macros', 'Buttons and guided actions in a duel.'],
      ['quickButtons', 'Draw / Deck buttons', 'Draw, shuffle, mill and banish from the Deck.', 'quickActions'],
      ['cardMacros', 'Card macros', 'Vidolium and Fifty Fifty? on eligible cards.', 'quickActions']
    ]],
    ['Layout', [
      ['adaptiveLayout', 'Adaptive layout', 'Fit DuelingBook to your window.'],
      ['adaptiveDock', 'Dock chat and panels', 'Use the side or bottom band.', 'adaptiveLayout'],
      ['adaptiveConstructor', 'Wider search', 'Use spare width for the search results.'],
      ['guideButton', 'Guide button', 'The Guide button above Solo in the deck builder.'],
      ['hideZoomNotice', 'Hide zoom notice', 'Hide DuelingBook’s zoom warning. Your zoom does not change.', 'adaptiveLayout']
    ]],
    ['Touch & phone', [
      ['touchControls', 'Touch controls', 'Tap to click, double-tap for actions, hold for the right-click menu, drag cards with a finger. Swipe lists to scroll; hold, then drag, to pull a card out.'],
      ['touchTapMenu', 'Double-tap opens actions', 'Double-tap a card for its actions (Declare first), or a pile to view it.', 'touchControls'],
      ['touchLayout', 'Fit phone screen', 'On phones, size the page to the screen so the board fills it, and show a full-screen button.', 'touchControls']
    ]],
    ['Visuals', [
      ['animations', 'Smooth animations', 'Movement and declaration effects.'],
      ['cardMotion', 'Card motion', 'Gentle glides and fades in Spellspeed’s viewers and menus, smooth scrolling.', 'animations'],
      ['lively', 'Lively duel motion', 'DuelingBook’s card moves 1.6× faster with smooth easing, field and fan cards that lift under the pointer, and a counting Rated card. Off: DuelingBook’s own speed.', 'animations'],
      ['steadyMotion', 'Steady card moves', 'Cards keep DuelingBook’s own move time but start and stop softly; only long trips (across the board, to the Extra Deck) take a little longer, so no card moves too fast to follow. Replaces Lively’s faster moves while on.', 'animations'],
      ['ownDuelView', 'Use rebuilt duel tables', 'Spellspeed’s own screens for duels, spectating and replays. Reload DuelingBook after changing it; its menu can go back at any time.'],
      ['looks', 'Customizing (beta)', 'The Customize panel of the duel view: colours, table, layout and sounds. Reload DuelingBook after changing it.', 'ownDuelView'],
      ['softEffects', 'Soft duel effects', 'Soft summon rings, a tumbling die and coin. Turns DuelingBook+ effects off.', 'animations'],
      ['refinedEffects', 'DuelingBook+ effects', 'DuelingBook’s own effects, gentler. Turns Soft duel effects off.', 'animations'],
      ['declareGlow', 'Declare glow', 'A glow in the card’s colour when it is declared.', 'animations'],
      ['fan', 'Animated card fans', 'Open piles as a fan or a grid.'],
      ['handHover', 'Hand hover lift', 'Raise your hand cards under the pointer.'],
      ['pileHover', 'Pile hover lift', 'Raise non-empty Deck, Extra Deck, GY and banished piles.'],
      ['darkTextBoxes', 'Dark text boxes', 'Card text, chat and text fields on a dark background, whatever the theme.'],
      ['duelLayout', 'Compact duel layout', 'Spellspeed’s phase buttons, Turn button and life points.'],
      ['actionHistory', 'Action histories', 'Each player’s recent actions beside their avatar.'],
      ['hideDeclarationChat', 'Hide declarations in duel chat', 'Keep declarations in player action histories.'],
      ['hideScreenshotButton', 'Hide screenshot button', 'Remove the camera icon from duel and menu screens.'],
      ['hideSummonSpiral', 'Hide native summon spiral', 'Never show DuelingBook’s spinning summon spiral.']
    ]],
    ['Sounds', [
      ['sounds', 'Sound enhancements', 'Softer or richer duel sounds. Follows DuelingBook’s mute; steps aside for DBuddy’s sounds.'],
      ['refinedSounds', 'Refined sound effects', 'Card riffles and restrained chimes; thinking from either player.', 'sounds'],
      ['ownSounds', 'Spellspeed sound packs (beta)', 'Spellspeed’s own pack, Expressive: paper, a wooden table and a soft wooden instrument. Used instead of the Refined effects while on.', 'sounds'],
      ['ownMellow', 'Spellspeed Mellow pack', 'The calmer of the two Spellspeed packs.', 'ownSounds'],
      ['volumeControl', 'Show VFX volume control', 'A volume slider beside DuelingBook’s mute button.', 'sounds']
    ]],
    ['Replay & startup', [
      ['replayRewind', 'Replay rewind', '← goes back one play, Shift+← to the start of the turn.', 'replay'],
      ['replayNotes', 'Replay notes', 'Written notes pinned to a play. N writes one.', 'replayRewind'],
      ['replay', 'Replay tools', android ? 'Timeline and speed.' : 'Timeline, speed and video.'],
      ['replaySpeed', 'Replay speed control', 'Native, 2×, 4×, 8× or 16× fast-forward.', 'replay'],
      ['replayVideo', 'Replay to video', 'A Record button saves a replay as a video file. Your browser asks which tab to share.', 'replay'],
      ['skipIntro', 'Skip site intro', 'Go straight to the front page.'],
      ['autoRps', 'Random RPS', 'Choose Rock, Paper or Scissors for you.'],
      ['retryLogin', 'Retry when “already logged in”', 'Press DUEL again every 5 seconds while the server still keeps your old connection.']
    ]]
  ]; }
  const shortcutActions = {ok: 'OK / keep going', think: 'Thinking / big think', extra: 'Extra Deck (open / send)', deck: 'Deck (open / send)', grave: 'GY (open / send)', banished: 'Banished (open / send)', hand: 'Hand (hovered card)', declare: 'Declare hovered card', target: 'Target hovered card', sort: 'Sort pile', peek: 'See through', wheel: 'Position wheel on / off'};
  const defaultKeys = Object.freeze({ ok: 'a', think: 'z', extra: 'e', deck: 'd', grave: 'c', banished: 'r', hand: 'h', declare: 'q', target: 't', sort: 's', peek: ' ', wheel: 'w' });
  // Keys added after people saved their own: a key someone already uses for another action is not taken from them.
  const newKeys = Object.freeze({ wheel: ['w', 'x', 'v', 'g', 'u', 'y', 'n', 'm'] });
  // 0.6.5 changed the defaults (Q declare, D Deck, T target, R banished, H hand). A saved set that is
  // still exactly the old defaults was never customised, so it follows the new defaults.
  const legacyKeys = { ok: 'a', think: 'z', extra: 'e', deck: 'f', grave: 'c', banished: 'b', declare: 'd', target: 'r', sort: 's', peek: ' ' };
  // One printable character or a named navigation/function key; no chords,
  // control characters, reserved activation keys or modifier/lock keys.
  function validKey(key) {
    if (typeof key !== 'string') return false;
    return key === ' ' || /^[^\p{C}\p{Z}]$/u.test(key.toLowerCase()) ||
      /^(?:arrow(?:up|down|left|right)|home|end|page(?:up|down)|insert|delete|backspace|f(?:[1-9]|1[0-9]|2[0-4]))$/i.test(key);
  }
  function settings(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) value = {};
    if (value.keys && !value.keys.hand && Object.entries(legacyKeys).every(([action, key]) => String(value.keys[action] ?? '').toLowerCase() === key)) value = { ...value, keys: undefined };
    const keys = Object.fromEntries(Object.entries(defaultKeys).map(([action, fallback]) =>
      [action, validKey(value.keys?.[action]) ? value.keys[action].toLowerCase() : fallback]));
    for (const [action, choices] of Object.entries(newKeys)) if (!validKey(value.keys?.[action])) {
      const taken = Object.entries(keys).filter(([other]) => other !== action).map(([, key]) => key);
      keys[action] = choices.find(key => !taken.includes(key)) || keys[action];
    }
    // Restore every member of a collision. Repeat because restoring a default
    // may collide with another remapping. This converges to unique defaults.
    for (;;) {
      const conflicts = Object.keys(keys).filter(action => Object.values(keys).filter(key => key === keys[action]).length > 1);
      if (!conflicts.length) break;
      conflicts.forEach(action => { keys[action] = defaultKeys[action]; });
    }
    const flags = Object.fromEntries(Object.keys(defaults).map(key => [key, typeof value[key] === 'boolean' ? value[key] : defaults[key]]));
    // The older Mellow sounds (DuelingBook's own, softened) made way for the Spellspeed Mellow pack (user, 2026-11-25).
    if (value.mellowSounds === true && typeof value.ownSounds !== 'boolean') flags.ownSounds = flags.ownMellow = true;
    // An older profile can have Soft enabled without a saved DuelingBook+ switch.
    if (flags.softEffects && flags.refinedEffects) {
      if (value.refinedEffects === true) flags.softEffects = false;
      else flags.refinedEffects = false;
    }
    const theme = Object.hasOwn(value, 'theme') ? themeId(value.theme) || 'night' : value.nightMode === false ? 'classic' : 'night';
    return { ...flags, keys, theme,
      // Compatibility for internal native-page layout branches and older settings senders.
      nightMode: theme !== 'classic',
      vfxVolume: Number.isFinite(value.vfxVolume) ? Math.max(0, Math.min(100, Math.round(value.vfxVolume))) : 100,
      boardSize: Number.isFinite(value.boardSize) ? Math.max(60, Math.min(100, Math.round(value.boardSize))) : 100,
      // Minutes a hidden tab keeps DuelingBook's own heartbeat on time (content.js, keepAwake); 0 = DuelingBook's own timers only.
      keepAwakeMinutes: Number.isFinite(value.keepAwakeMinutes) ? Math.max(0, Math.min(120, Math.round(value.keepAwakeMinutes))) : 30,
      chatPresets: chatList(value.chatPresets),
      look: value.look === 'classic' ? 'classic' : 'dbetter', lookSaved: savedLook(value.lookSaved),
      motion: ['calm', 'comfort'].includes(value.motion) ? value.motion : 'lively', motionSaved: savedMotion(value.motionSaved),
      tourSeen: Array.isArray(value.tourSeen) ? tourIds.filter(id => value.tourSeen.includes(id)) : [], tourOff: value.tourOff === true,
      guideDone: Array.isArray(value.guideDone) ? guideIds.filter(id => value.guideDone.includes(id)) : [] };
  }
  // A page's DBLITE_QUICK message: the switches a duel offers outside the settings (user, 2026-10-29: the position
  // wheel on and off, for laid-back mouse play or keyboard play). Only known settings, as booleans; null when nothing changes.
  // Also one moved key, from the DBuddy hotkey clash note's one-click fix (user, 2026-11-12): a known action and a valid
  // key that no other action uses.
  const quickKeys = Object.freeze(['declareEffects', 'effectGuess', 'dropWheel', 'refinedSounds', 'ownSounds', 'ownMellow', 'adaptiveLayout', 'actionHistory', 'adaptiveConstructor', 'darkTextBoxes']);
  function quickPatch(current, message) {
    const config = settings(current), patch = {};
    for (const key of quickKeys) if (typeof message?.[key] === 'boolean' && message[key] !== config[key]) patch[key] = message[key];
    if (['db', 'spellspeed', 'original'].includes(message?.duelScreen)) {
      const rebuilt = message.duelScreen !== 'original';
      if (config.ownDuelView !== rebuilt) patch.ownDuelView = rebuilt;
      if (rebuilt && !config.looks) patch.looks = true;
    }
    if (Object.hasOwn(layouts, message?.originalLayout)) Object.assign(patch, layoutPatch(current, message.originalLayout));
    if (['night', 'abyss', 'ember', 'dusk', 'classic'].includes(message?.pageTheme) && config.theme !== message.pageTheme) {
      patch.theme = message.pageTheme;
      patch.nightMode = message.pageTheme !== 'classic';
    }
    const move = message?.key;
    if (move && typeof move === 'object' && Object.hasOwn(defaultKeys, move.action) && validKey(move.value)) {
      const value = move.value.toLowerCase();
      if (config.keys[move.action] !== value && !Object.entries(config.keys).some(([action, key]) => action !== move.action && key === value))
        patch.keys = { ...config.keys, [move.action]: value };
    }
    return Object.keys(patch).length ? patch : null;
  }
  // Onboarding (tour.js): the welcome card, then one tip per part. Seen tips and Skip are saved in the settings.
  // 'guide': the invitation to the deck builder guide was answered (first-launch card, welcome page or the toast).
  const tourIds = Object.freeze(['welcome', 'duel', 'viewer', 'replay', 'constructor', 'guide', 'showcase']);
  // Deck builder guide (guide.js; user, 2026-11-14, design B): a checklist of the deck builder's tools in five groups.
  // An item is done the first time the player uses the tool; `guideDone` keeps those ids in this order.
  const guideGroups = Object.freeze([['find', 'Find cards'], ['read', 'Read a card'], ['extra', 'Extra Deck'], ['test', 'Test the deck'], ['match', 'Matches']]);
  const guideItems = Object.freeze([
    ['search', 'find', 'Search for cards'], ['describe', 'find', 'Describe a card in your own words'], ['recent', 'find', 'Go back to a recent search'],
    ['links', 'read', 'Follow a link in card text'], ['access', 'read', 'Access: what gets a card out of the Deck'],
    ['starters', 'read', 'Starters: what reaches it from your hand'], ['ideas', 'read', 'Ideas: every one- or two-card line'],
    ['lab', 'extra', 'Summon Lab'], ['labMain', 'extra', 'Summon Lab from your Main Deck'],
    ['odds', 'test', 'Opening odds'], ['lines', 'test', 'Combo lines in Solo'],
    ['siding', 'match', 'Siding patterns'], ['history', 'match', 'Deck history'], ['chat', 'match', 'Quick chat for this deck']
  ].map(([id, group, title]) => Object.freeze({ id, group, title })));
  const guideIds = Object.freeze(guideItems.map(item => item.id));
  // YouTube links (user, 2026-11-14): filled in once the release video and the shorts are public. Empty: no video
  // button or clip link is shown anywhere.
  const guideVideos = Object.freeze({ tour: '', items: Object.freeze({}) });
  // The settings patch for a page's DBLITE_TOUR message: only known tips, Skip, a look and guide items used. null when nothing changes.
  function tourPatch(current, message) {
    const config = settings(current), patch = {};
    if (tourIds.includes(message?.seen) && !config.tourSeen.includes(message.seen)) patch.tourSeen = tourIds.filter(id => id === message.seen || config.tourSeen.includes(id));
    if (guideIds.includes(message?.done) && !config.guideDone.includes(message.done)) patch.guideDone = guideIds.filter(id => id === message.done || config.guideDone.includes(id));
    if (message?.off === true && !config.tourOff) patch.tourOff = true;
    if (['dbetter', 'classic'].includes(message?.look)) Object.assign(patch, lookPatch(current, message.look));
    // The showcase's choice (docs/spellspeed-onboarding-showcase.md A7): Spellspeed's duel view on (with DuelingBook's layout or its
    // own, which the page keeps), or DuelingBook as it was (the Classic look, the duel view off).
    if (message?.view === 'book' || message?.view === 'spellspeed') {
      if (config.ownDuelView !== true) patch.ownDuelView = true;
      // The 0.9.5 look choice also saves Customizing on: both looks come with it (db-layout.js needs it).
      if (message.looks === true && current?.looks !== true) patch.looks = true;
    }
    else if (message?.view === 'classic') { if (config.ownDuelView !== false) patch.ownDuelView = false; Object.assign(patch, lookPatch(current, 'classic')); }
    // The 0.9.5 look choice's Not now (look-choice.js): the duel view off, written even when never saved (the app's default is on), nothing else.
    else if (message?.view === 'off') { if (current?.ownDuelView !== false) patch.ownDuelView = false; }
    return Object.keys(patch).length ? patch : null;
  }
  // The 0.9.5 look choice (user, 2026-12-01; look-choice.js): every player, installed or updated, is asked once in the page which duel
  // look to use. `lookChoice` in the extension's storage: { version, shown } until answered, then { version, choice, at, shown }.
  // Each choice and the duel view setting it writes through tourPatch (null: nothing). Closing the card (Esc, ×) answers nothing;
  // after `shows` showings it counts as 'later'.
  const lookChoice = Object.freeze({ version: '0.9.5', shows: 3,
    views: Object.freeze({ duelingbook: 'book', spellspeed: 'spellspeed', 'not-now': 'off', later: 'off', already: null }) });
  const lookAnswered = record => record?.version === lookChoice.version && Object.hasOwn(lookChoice.views, record.choice);
  // The record after a page's message ({op: 'shown'} or {op: 'choose', choice}); null when nothing changes (already answered, unknown).
  function lookChoiceNext(record, message, now = Date.now()) {
    if (lookAnswered(record)) return null;
    const shown = record?.version === lookChoice.version && Number.isInteger(record.shown) && record.shown > 0 ? record.shown : 0;
    if (message?.op === 'shown') return { version: lookChoice.version, shown: shown + 1 };
    if (message?.op === 'choose' && typeof message.choice === 'string' && Object.hasOwn(lookChoice.views, message.choice))
      return { version: lookChoice.version, choice: message.choice, at: now, shown };
    return null;
  }
  // Classic look (user, 2026-10-28): DuelingBook's own look and layout, keeping DBETTER's quality-of-life features
  // (drag and drop, Find a card, quick chat, shortcuts, the replay timeline, the constructor extras). Choosing it
  // sets these settings and keeps their previous values; the DBETTER look puts those back.
  // The adaptive layout stays: it fits the board to the window and gives the constructor's search the spare width,
  // so the deck keeps its full size (user, 2026-10-28).
  // Dark text boxes are turned off too (user, 2026-11-04: Classic should look like DuelingBook with the extras
  // optional; the dark card text, chat and log boxes stood out). They stay a setting of their own.
  const classicLook = Object.freeze({ theme: 'classic', darkTextBoxes: false, fan: false, animations: false, handHover: false, pileHover: false,
    contextMenu: false, hideSummonSpiral: false, hideScreenshotButton: false, hideDeclarationChat: false, actionHistory: false, quickButtons: false,
    duelLayout: false, softEffects: false, refinedEffects: false, declareGlow: false });
  function savedValues(value, preset) {
    const saved = Object.fromEntries(Object.keys(preset).filter(key => key !== 'theme' && typeof value[key] === 'boolean').map(key => [key, value[key]]));
    const theme = themeId(value.theme);
    if (theme) saved.theme = theme;
    return saved;
  }
  function savedLook(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const saved = savedValues(value, classicLook);
    if (saved.softEffects && saved.refinedEffects === undefined) saved.refinedEffects = false;
    if (['calm', 'comfort', 'lively'].includes(value.motion)) saved.motion = value.motion;
    return saved;
  }
  // The settings patch that switches to a look: {} when it is already the current one.
  function lookPatch(current, look) {
    const config = settings(current);
    if (!['dbetter', 'classic'].includes(look) || look === config.look) return {};
    // Classic DuelingBook also takes the Calm motion (user, 2026-11-18: DuelingBook's own look, layout, hover menu and
    // motion in one choice); leaving it puts back the motion chosen before. Its layout and hover menu are in classicLook.
    // Easy on the eyes is Calm and more, so it stays as it is.
    if (look === 'classic') return { ...(config.motion === 'lively' ? motionPatch(config, 'calm') : {}), ...classicLook, look,
      lookSaved: { ...Object.fromEntries(Object.keys(classicLook).map(key => [key, config[key]])), motion: config.motion } };
    const saved = config.lookSaved || {}, preset = motionPresets[config.motion];
    // Under a motion preset, the switches it sets (Calm: hover lifts; Easy on the eyes: also Dusk and dark text boxes)
    // keep its values when the Spellspeed look comes back.
    const keep = key => !!preset && Object.hasOwn(preset, key);
    const patch = { ...Object.fromEntries(Object.keys(classicLook).map(key => [key, keep(key) ? preset[key] : Object.hasOwn(saved, key) ? saved[key] : key === 'theme' ? 'night' : defaults[key]])), look, lookSaved: null };
    // The Calm that Classic set goes back to Lively; a preset chosen inside Classic stays.
    return saved.motion === 'lively' && config.motion === 'calm' ? { ...patch, ...motionPatch({ ...config, ...patch }, 'lively') } : patch;
  }
  // Motion presets (user, 2026-11-18, after a player's report of eye fatigue): Calm is lighter on motion (DuelingBook's
  // own card speed, no hover lifts) with the Spellspeed Mellow sounds; Lively puts the earlier values back. Every switch stays
  // changeable afterwards. Neither touches the sounds switch, the theme, the look, the layout or the duel effects.
  const calmMotion = Object.freeze({ lively: false, handHover: false, pileHover: false, ownSounds: true, ownMellow: true });
  // Easy on the eyes (user, 2026-11-19, same report): Calm, the Dusk theme with dark text boxes, slower card moves.
  const comfortMotion = Object.freeze({ ...calmMotion, steadyMotion: true, theme: 'dusk', darkTextBoxes: true });
  const motionPresets = Object.freeze({ calm: calmMotion, comfort: comfortMotion });
  const motionDefault = key => key === 'theme' ? 'night' : defaults[key];
  function savedMotion(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const was = value.mellowSounds;
    return savedValues(typeof was === 'boolean' ? { ownSounds: was, ownMellow: was, ...value } : value, comfortMotion);
  }
  // The settings patch that switches to a motion preset: {} when it is already the current one.
  function motionPatch(current, motion) {
    const config = settings(current);
    if (!['calm', 'comfort', 'lively'].includes(motion) || motion === config.motion) return {};
    // In the Classic look, the switches a preset shares with it (hover lifts, theme, text boxes) are Classic's; their
    // user value is the one Classic puts back when the Spellspeed look returns (lookSaved). A preset saves that one and
    // leaves Classic's theme; values put back go to lookSaved.
    const classic = config.look === 'classic', lookSaved = config.lookSaved || {};
    const shared = key => classic && Object.hasOwn(classicLook, key);
    const userValue = key => shared(key) ? (Object.hasOwn(lookSaved, key) ? lookSaved[key] : motionDefault(key)) : config[key];
    const saved = config.motionSaved || {}, restored = key => Object.hasOwn(saved, key) ? saved[key] : motionDefault(key);
    const putBack = keys => {
      const patch = Object.fromEntries(keys.filter(key => !shared(key)).map(key => [key, restored(key)]));
      if (classic) patch.lookSaved = { ...lookSaved, ...Object.fromEntries(keys.filter(shared).map(key => [key, restored(key)])) };
      return patch;
    };
    if (motion !== 'lively') {
      const values = motionPresets[motion], keys = Object.keys(values);
      // The user's values are saved when leaving Lively; between presets the saved ones stay, with any missing key added,
      // so Lively always puts back what the user had before any preset.
      const own = Object.fromEntries(keys.map(key => [key, userValue(key)]));
      const motionSaved = config.motion === 'lively' ? own : { ...own, ...saved };
      const patch = Object.fromEntries(keys.filter(key => !(shared(key) && classicLook[key] !== values[key])).map(key => [key, values[key]]));
      const back = config.motion === 'lively' ? [] : Object.keys(motionPresets[config.motion]).filter(key => !Object.hasOwn(values, key));
      return { ...(back.length ? putBack(back) : {}), ...patch, motion, motionSaved };
    }
    const keys = [...new Set([...Object.keys(motionPresets[config.motion]), ...Object.keys(saved)])];
    return { ...putBack(keys), motion, motionSaved: null };
  }
  // Duel layouts (user, 2026-11-18): DuelingBook's own duel layout (its profiles, phase buttons and life point controls,
  // no action histories) keeps every Spellspeed feature: drag and drop, right-click actions, the Deck dock, Find a card
  // and the Wheel. The chosen layout follows the two switches; a mix of them is neither.
  const layouts = Object.freeze({ spellspeed: Object.freeze({ duelLayout: true, actionHistory: true }), duelingbook: Object.freeze({ duelLayout: false, actionHistory: false }) });
  const layoutOf = current => { const config = settings(current); return Object.keys(layouts).find(name => Object.entries(layouts[name]).every(([key, value]) => config[key] === value)) || null; };
  // The settings patch that switches to a layout: {} when nothing would change. In the Classic look both switches are
  // Classic's, so the values it puts back when the Spellspeed look returns (lookSaved) follow the choice too.
  function layoutPatch(current, layout) {
    const config = settings(current);
    if (!Object.hasOwn(layouts, layout)) return {};
    const values = layouts[layout], classic = config.look === 'classic', lookSaved = config.lookSaved || {};
    const savedMatches = Object.entries(values).every(([key, value]) => lookSaved[key] === value);
    if (layoutOf(config) === layout && (!classic || savedMatches)) return {};
    return { ...values, ...(classic ? { lookSaved: { ...lookSaved, ...values } } : {}) };
  }
  // Duel effects (user, 2026-11-18): Spellspeed's soft ones (Declare glow, summon rings instead of the spiral, a
  // tumbling die and coin) or DuelingBook's own, apart from the motion preset. Like layouts, the chosen one follows the
  // switches; Spellspeed's need the animations switch. In the Classic look they are Classic's (lookSaved follows).
  // DuelingBook+ (user, 2026-11-18): DuelingBook's own effects made gentler (a smaller, slower spiral in the card's
  // colour, softer spark and shine, a slow zone pulse); its die and coin stay DuelingBook's.
  const effects = Object.freeze({ spellspeed: Object.freeze({ animations: true, softEffects: true, refinedEffects: false, declareGlow: true, hideSummonSpiral: true }),
    refined: Object.freeze({ animations: true, softEffects: false, refinedEffects: true, declareGlow: false, hideSummonSpiral: false }),
    duelingbook: Object.freeze({ softEffects: false, refinedEffects: false, declareGlow: false, hideSummonSpiral: false }) });
  // The effects actually seen: with the animations switch off (the Classic look) only DuelingBook's play, unless its
  // spiral is hidden.
  const effectsOf = current => {
    const config = settings(current), match = name => Object.entries(effects[name]).every(([key, value]) => config[key] === value);
    if (match('spellspeed')) return 'spellspeed';
    if (match('refined')) return 'refined';
    return !config.hideSummonSpiral && (!config.animations || (!config.softEffects && !config.refinedEffects && !config.declareGlow)) ? 'duelingbook' : null;
  };
  function effectsPatch(current, choice) {
    const config = settings(current);
    if (!Object.hasOwn(effects, choice)) return {};
    const values = effects[choice], classic = config.look === 'classic', lookSaved = config.lookSaved || {};
    const savedMatches = Object.entries(values).every(([key, value]) => lookSaved[key] === value);
    if (Object.entries(values).every(([key, value]) => config[key] === value) && (!classic || savedMatches)) return {};
    return { ...values, ...(classic ? { lookSaved: { ...lookSaved, ...values } } : {}) };
  }
  const keyLabel = key => key === ' ' ? 'Space' : key.toUpperCase();
  function replayUrl(id) {
    return /^[1-9]\d*$/.test(String(id)) ? `https://www.duelingbook.com/replay?id=${id}` : null;
  }
  function cardUrl(name) {
    return typeof name === 'string' && name.trim() ?
      `https://db.ygoresources.com/search#quick:${encodeURIComponent(name.trim())}` : null;
  }
  // Cooperative wrappers expose their predecessor. Inspect the whole chain:
  // checking only its outer function makes polling extensions wrap one another
  // forever, eventually exhausting the stack and blocking live duel packets.
  const originalKeys = ['dbliteOriginal', '__dbteOriginal', 'dbxSpectatorHistoryOriginal', 'dbxDeckHistoryOriginal', 'dbxDeckFoldersOriginal', 'dbxEnhancerOriginal'];
  function hasHook(fn, expected) {
    if (!expected) return false;
    const pending = [fn], seen = new Set();
    while (pending.length) {
      const current = pending.pop();
      if (typeof current !== 'function' || seen.has(current)) continue;
      if (typeof expected === 'function' ? current === expected : current[expected]) return true;
      seen.add(current);
      for (const key of originalKeys) if (typeof current[key] === 'function') pending.push(current[key]);
    }
    return false;
  }
  function markHook(wrapped, original) {
    Object.defineProperty(wrapped, 'dbliteOriginal', { value: original });
    // Preserve other extensions' documented chain links so their own hook
    // maintenance can also find its existing wrapper through ours.
    for (const key of originalKeys.slice(1)) if (typeof original[key] === 'function')
      Object.defineProperty(wrapped, key, { value: original });
    if (hasHook(original, '__dbteWrapped')) Object.defineProperty(wrapped, '__dbteWrapped', { value: true });
    return wrapped;
  }
  // Use native menu actions plus the requested direct placement/attachment
  // shortcuts. Source/viewer/host checks run again before native dispatch.
  // Attach is in DuelingBook's own menu only while its player controls an Xyz Monster
  // (hasXyzMonster), and only for Graveyard and banished cards. Other cards are banished
  // first (content.js), so another Xyz Monster than the dropped card must be there.
  function canAttach(card, target, actions) {
    if (!target.anyXyz) return false;
    if (card.onField || card.hand || card.viewedDeck || card.extra) return true;
    return actions.includes('Attach');
  }
  // The wheel on an Xyz Monster: Attach (under it, as material) or Overlay (on top of it).
  // [action, label, sub]; empty when there is only one way, unless every way is asked for (all).
  function hostChoices(card, target, actions, all = false) {
    if (target.kind !== 'monster' || !target.occupied || !target.overlayEligible || !target.xyz) return [];
    const has = name => actions.includes(name), list = [];
    if (canAttach(card, target, actions)) list.push(['Attach', 'Attach', 'as material']);
    if (card.extra) {
      if (has('OL ATK')) list.push(['OL ATK', 'Overlay', 'on top']);
      if (has('OL DEF') && !card.link) list.push(['OL DEF', 'Overlay', 'on top · DEF']);
    } else if (card.onField && has('Overlay')) list.push(['Overlay', 'Overlay', 'on top']);
    return all || list.length > 1 ? list : [];
  }
  function dropAction(card, target, shift, actions, ctrl = false, alt = false) {
    const has = name => actions.includes(name);
    const first = (...names) => names.find(has) || null;
    // Native Move opens the opponent monster selectors too (including solo).
    // Current menus no longer offer a separate Change control entry. A monster that is not on
    // the field yet is Special Summoned to a zone of yours first, then moved (content.js).
    if (target.kind === 'opponentZone') {
      if (target.occupied) return null;
      if (card.onField) return first('Move', 'Change control');
      return card.monster ? first(shift && !card.link ? 'SS DEF' : 'SS ATK') : null;
    }
    if (target.kind === 'opponentHand') return card.hand ? first('Reveal') : card.inMonsterZone ? first('Attack directly') : null;
    if (target.kind === 'opponentMonster') return card.inMonsterZone ? first('Attack') : null;
    if (target.occupied) {
      if (target.kind !== 'monster' || !target.overlayEligible) return null;
      // DuelingBook's two plays onto a monster (user, 2026-11-13): Attach puts the dropped card
      // under the target as material; Overlay (a field card) or OL ATK / OL DEF (an Xyz Monster
      // from the Extra Deck) puts it on top, the target going under it.
      const attach = canAttach(card, target, actions) ? 'Attach' : null;
      const over = card.extra ? first(shift && !card.link ? 'OL DEF' : 'OL ATK') : card.onField ? first('Overlay') : null;
      if (!target.xyz) return card.extra || card.onField && card.xyz ? over || attach : attach;
      if (card.onField && shift) return attach;
      return over || attach;
    }
    switch (target.kind) {
      case 'monster':
        if (card.onField) return first('Move');
        if (alt && card.hand && card.monster) return first('Set monster');
        if (ctrl && card.hand && card.monster) return first('Normal Summon');
        return first(shift && !card.link ? 'SS DEF' : 'SS ATK');
      case 'spell':
        if (card.onField) return first('Move');
        // A monster from the viewed Deck or face-up banished too (user, 2026-11-14: Bingo Machine, Go!!! shows
        // revealed monsters there). Measured in a real duel: the Hand, GY and Deck menus offer To S/T for monsters,
        // the Extra Deck and banished menus do not, yet DuelingBook's server takes the play from both.
        if ((card.viewedExtra || card.faceUpExtraPendulum || card.viewedDeck || card.faceUpBanished) && card.monster) return 'To ST';
        if (card.trap) return shift ? first('To ST') : first('Set ST', 'To ST');
        return shift ? first('Set ST', 'To ST') : first('Activate ST', 'To ST', 'Set ST');
      case 'field':
        if (!card.fieldSpell) return null;
        return card.onField ? first('Move') : first(shift ? 'Set Field Spell' : 'Activate Field Spell');
      case 'grave': return first('Remove Token', 'Detach', 'To GY');
      case 'banished': return first('Remove Token', shift ? 'Banish FD' : 'Banish');
      // Native "allowToBottom" hides a menu option; a card that can return to
      // the top can also use the bottom shortcut without changing that setting.
      case 'deck': return shift ? (has('To B Deck') || has('To T Deck') ? 'To B Deck' : null) : first('To T Deck');
      case 'extra':
        if (card.viewedDeck && card.monster && card.pendulum) return 'To ED FU';
        return first('To ED', 'To ED FU');
      case 'hand': return first('To hand');
      default: return null;
    }
  }
  function cardPalette(front, concealed = false) {
    if (concealed) return { primary: '#a7b4b1', secondary: '#a7b4b1' };
    const type = front?.data('card_type');
    const primary = type === 'Spell' ? '#38b69a' : type === 'Trap' ? '#cb70aa' :
      ({ Normal: '#d7bd73', Effect: '#d99559', Ritual: '#6b9ddd', Fusion: '#a87ad6',
        Synchro: '#e5e9e7', Xyz: '#596575', Link: '#438bd5', Token: '#a7b4b1' })[front?.data('monster_color')] || '#d99559';
    return { primary, secondary: type === 'Monster' && front?.data('pendulum') ? '#38b69a' : primary };
  }
  function layoutPlan(width, height, dock = true, duel = true, size = 100) {
    const wide = width / height >= 1.65;
    const reserve = dock && duel ? (wide ? Math.min(440, Math.max(220, width * .21)) : Math.min(300, Math.max(140, height * .27))) : 0;
    const availableWidth = width - (wide ? reserve : 0), availableHeight = height - (!wide ? reserve : 0);
    // Board size shrinks the fitted stage; the freed space stays evenly around it.
    const scale = Math.min(availableWidth / 1024, availableHeight / 640) * Math.max(.6, Math.min(1, size / 100));
    const x = (availableWidth - 1024 * scale) / 2, y = (availableHeight - 640 * scale) / 2;
    const band = !reserve ? null : wide ? { left: availableWidth + 8, top: 8, width: reserve - 16, height: height - 16 } : { left: 8, top: availableHeight + 8, width: width - 16, height: reserve - 16 };
    return { scale, x, y, wide, band };
  }
  function clampFloating(rect, width = innerWidth, height = innerHeight) {
    const w = Math.min(rect.width, width - 16), h = Math.min(rect.height, height - 16);
    return { left: Math.max(8, Math.min(rect.left, width - w - 8)), top: Math.max(8, Math.min(rect.top, height - h - 8)), width: w, height: h };
  }
  // Anchoring Spellspeed's boxes to DuelingBook's (2026-11-11): a node's box in `parent`'s own pixels, read through the
  // offset chain. Those are the stage's unscaled pixels, so screen size, zoom and the adaptive scale drop out, and the
  // theme's padding is included. Null when the node is hidden or not laid out under `parent`: callers keep their
  // stylesheet spot then.
  function offsetBox(node, parent) {
    if (!node || !parent || !(node.offsetWidth > 0) || !(node.offsetHeight > 0)) return null;
    let left = 0, top = 0, at = node;
    for (let depth = 0; at && at !== parent && depth < 12; depth++) { left += at.offsetLeft || 0; top += at.offsetTop || 0; at = at.offsetParent; }
    return at === parent ? { left, top, width: node.offsetWidth, height: node.offsetHeight } : null;
  }
  // True when a visible node among `nodes` (laid out under `parent`) overlaps `box`.
  function boxBlocked(box, nodes, parent, skip) {
    for (const node of nodes) {
      if (node === skip) continue;
      const b = offsetBox(node, parent);
      if (b && b.left < box.left + box.width && b.left + b.width > box.left && b.top < box.top + box.height && b.top + b.height > box.top) return true;
    }
    return false;
  }
  // A timeout is a loaded-image fallback, never permission to expose a broken face.
  // Network destinations (2026-10-29, for players to verify Spellspeed only talks to DuelingBook): a host that is
  // duelingbook.com or one of its subdomains.
  const duelingBookHost = host => host === 'duelingbook.com' || String(host).endsWith('.duelingbook.com');
  // An image address copied from DuelingBook's page, as given, or null: https on DuelingBook, data:/blob:, or relative
  // to the page.
  function pageImage(value, base = globalThis.location?.href || 'https://www.duelingbook.com/') {
    if (typeof value !== 'string' || !value.trim()) return null;
    if (/^(?:data:image\/|blob:)/i.test(value.trim())) return value.trim();
    try { const url = new URL(value, base); return url.protocol === 'https:' && duelingBookHost(url.hostname) ? value.trim() : null; } catch { return null; }
  }
  // DuelingBook's duel server from its HOSTNAME global, or null: only wss:// on DuelingBook (wss://duel.duelingbook.com:8443/).
  function duelServer(value) {
    try { const url = new URL(value); return url.protocol === 'wss:' && duelingBookHost(url.hostname) ? url.href : null; } catch { return null; }
  }
  function imageReady(img, timeout = 4000) {
    return new Promise(resolve => {
      let settled = false, timer;
      const finish = ok => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        img.removeEventListener?.('load', loaded); img.removeEventListener?.('error', failed);
        resolve(ok);
      };
      const failed = () => finish(false);
      const loaded = () => {
        if (typeof img.decode === 'function') {
          try { Promise.resolve(img.decode()).then(() => finish(true), () => finish(img.complete && img.naturalWidth > 0)); }
          catch { finish(img.complete && img.naturalWidth > 0); }
        } else finish(img.complete && img.naturalWidth > 0);
      };
      img.addEventListener?.('load', loaded); img.addEventListener?.('error', failed);
      timer = setTimeout(() => finish(img.complete && img.naturalWidth > 0), timeout);
      if (typeof img.decode === 'function' || img.complete) loaded();
    });
  }
  const artworkStates = new WeakMap();
  function replaceArtwork(face, clone, key) {
    let state = artworkStates.get(face);
    if (!state) { state = {}; artworkStates.set(face, state); }
    state.wanted = key;
    if (state.shown === key || state.pending === key) return;
    if (typeof clone === 'function') clone = clone();
    const images = [...clone.querySelectorAll('img[src]')];
    if (clone.matches('img[src]')) images.unshift(clone);
    const commit = () => { if (state.wanted === key) { face.replaceChildren(clone); state.shown = key; } };
    if (!images.length) { commit(); return; }
    state.pending = key;
    Promise.all(images.map(img => imageReady(img))).then(ready => {
      if (state.pending === key) state.pending = null;
      // An empty face never waits on artwork that failed: a broken image beats an invisible card.
      if (ready.every(Boolean) || !face.firstChild) commit();
    });
  }
  // DBuddy, another DuelingBook extension (docs/dbuddy-compat.md). Shared in MAIN and isolated worlds: its markers
  // (#dbte-root, its theme and rarity styles) and the tools it announced (data-dblite-dbuddy, kept by bootstrap.js).
  // Cached; an observer of <head>, <body> and that attribute refreshes it. No polling.
  let dbuddyState = null;
  const dbuddyListeners = new Set();
  function dbuddy() {
    if (dbuddyState) return dbuddyState;
    const doc = root.document, html = doc?.documentElement;
    const tools = new Set((html?.dataset.dbliteDbuddy || '').split(' ').filter(name => name && name !== 'on'));
    const state = { present: !!(root.__dbteBridge || doc?.getElementById('dbte-root') || html?.dataset.dbliteDbuddy),
      theme: !!doc?.getElementById('dbte-theme-vars'), foils: !!doc?.getElementById('dbte-rarity'), tools,
      // DBuddy's card hotkeys press items of DuelingBook's own hover menu, and its extra card actions add items to it.
      cardMenus: tools.has('cardHotkeys') || tools.has('extraActions'),
      silentPileView: tools.has('silentPileView'), replayTools: tools.has('replayTools'), sounds: tools.has('siteSounds') };
    html?.classList.toggle('dblite-dbuddy', state.present);
    html?.classList.toggle('dblite-dbuddy-theme', state.theme);
    return (dbuddyState = state);
  }
  // A DBuddy pile-wheel action in progress (marked by bootstrap.js until DBuddy's bridge answers; 1.5 s at most).
  function dbuddyPileAction() {
    const at = Number(root.document?.documentElement?.dataset.dbliteDbuddyPile);
    return at > 0 && Date.now() - at < 1500;
  }
  function onDbuddy(listener) { dbuddyListeners.add(listener); return () => dbuddyListeners.delete(listener); }
  function dbuddyChanged() {
    const before = dbuddyState; dbuddyState = null; const after = dbuddy();
    if (!before || ['present', 'theme', 'foils', 'cardMenus', 'silentPileView', 'replayTools'].some(key => before[key] !== after[key]))
      dbuddyListeners.forEach(listener => { try { listener(after); } catch (error) { console.error(error); } });
  }
  // Spellspeed's input handlers skip what another extension (DBuddy) already handled: an event already prevented when
  // it first reached Spellspeed, or one in DBuddy's own panel. A cancel by an earlier Spellspeed handler does not
  // count: the first document-capture listener (this one, injected before every other Spellspeed script) notes the
  // state on arrival. DBuddy's own key, pointer and middle-click handlers listen on window capture, so they come first.
  const preventedOnArrival = new WeakMap();
  if (typeof root.document?.addEventListener === 'function' && !root.document.dbliteArrival) {
    root.document.dbliteArrival = true;
    for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu',
      'pointerdown', 'pointerup', 'pointermove', 'mousemove', 'mouseover', 'mouseout', 'wheel', 'touchstart'])
      root.document.addEventListener(type, event => preventedOnArrival.set(event, event.defaultPrevented), { capture: true, passive: true });
  }
  // A duel Spellspeed's play tools act in. DuelingBook's duelOver() sets duel_active (and active) to false but leaves the
  // field on screen, and its own card menus still send plays that the server passes on (unrated test duel, 2026-11-20: a
  // card sent to the GY after Admit defeat showed on the opponent's screen). A duelist still on that field keeps
  // Spellspeed's tools until leaving it (user, 2026-11-20). Spectators, replays and the other screens follow duel_active.
  function duelOn(win = root) {
    return !!win.duel_active || (!!win.duelist && !win.replay && !win.resetting && !!win.player1 && /^duel_start/.test(win.currentLabel || ''));
  }
  // DuelingBook's five duel boards, in the order its gotoDueling() picks them (client 2026-11-24, read live 2026-11-30): Rush
  // (duel_start4), Speed (duel_start3), Master Rule with Link Monsters (duel_start2, the host form's default), Goat / Edison / Genesys
  // (duel_start1, its isGoat(): formats gr gu er eu yr yu) and Classic (duel_start, the host form's "Classic" box: links off).
  const GOAT_FORMATS = ['gr', 'gu', 'er', 'eu', 'yr', 'yu'];
  function duelBoard(win = root) {
    if (!win) return 'links';
    if (win.rush) return 'rush';
    if (win.speed) return 'speed';
    if (win.links) return 'links';
    let goat = false;
    try { goat = typeof win.isGoat === 'function' ? win.isGoat() === true : GOAT_FORMATS.includes(String(win.duelFormat || '')); } catch {}
    return goat ? 'goat' : 'classic';
  }
  // What each board has: Monster and Spell & Trap Zones a side, Extra Monster Zones, where Pendulum Scales go ('st': the outer
  // Spell & Trap Zones; 'apart': Pendulum Zones of their own beside them), a Skill card, a banished pile (Rush draws none).
  const BOARDS = Object.freeze({
    links: Object.freeze({ zones: 5, emz: true, pendulum: 'st', skill: false, banished: true }),
    goat: Object.freeze({ zones: 5, emz: false, pendulum: null, skill: false, banished: true }),
    classic: Object.freeze({ zones: 5, emz: false, pendulum: 'apart', skill: false, banished: true }),
    speed: Object.freeze({ zones: 3, emz: false, pendulum: null, skill: true, banished: true }),
    rush: Object.freeze({ zones: 3, emz: false, pendulum: null, skill: false, banished: false })
  });
  const boardShape = kind => BOARDS[kind] || BOARDS.links;
  function skipInput(event) {
    const prevented = preventedOnArrival.has(event) ? preventedOnArrival.get(event) : event.defaultPrevented;
    return prevented || (event.composedPath?.() || [event.target]).some(node => node?.id === 'dbte-root' || node?.id === 'dblite-inline-preferences');
  }
  // DBuddy's own layers (every class dbte-…) go; native elements it marked (e.g. .name_txt with dbte-rarity-plain-name)
  // stay, without its classes.
  function cleanFanClone(clone) {
    for (const face of [clone, ...clone.querySelectorAll('.cardfront_content,.dbte-rarity,[data-dbte-rarity]')]) {
      face.classList.remove('dbte-rarity'); face.removeAttribute('data-dbte-rarity');
      for (const layer of [...face.children]) {
        const classes = [...layer.classList], own = classes.filter(name => name.startsWith('dbte-rarity'));
        if (layer.localName === 'canvas' || own.length && own.length === classes.length) layer.remove();
        else if (own.length) layer.classList.remove(...own);
      }
    }
    clone.querySelectorAll('canvas').forEach(node => node.remove());
    return clone;
  }
  if (root.document?.documentElement && root.MutationObserver) {
    dbuddy();
    // DBuddy puts its styles in <head> and #dbte-root in <body>: their direct children are enough.
    const observer = new root.MutationObserver(dbuddyChanged), doc = root.document;
    const watch = () => {
      observer.observe(doc.documentElement, { childList: true, attributes: true, attributeFilter: ['data-dblite-dbuddy'] });
      if (doc.head) observer.observe(doc.head, { childList: true });
      if (doc.body) observer.observe(doc.body, { childList: true });
    };
    watch();
    if (!doc.body) doc.addEventListener('DOMContentLoaded', () => { watch(); dbuddyChanged(); }, { once: true });
  }
  // Export → Neuron (Konami) (user, 2026-12-01): the deck in the constructor as the deck Konami's My Deck form takes
  // (neuron-fill.js, from Card Editor: { name, monster, spell, trap, extra, side: [{ cid, name, count }] }, cid = Konami's
  // card id, never the passcode), and the cards Konami has no id for, which are left out and listed to the player first.
  // The ids: konami-ids.json (scripts/build-konami-ids.cjs). Used by the deck builder (page), the extension's background and
  // its Neuron page; every one of them checks the deck again with neuronCheck (a page message can come from any script).
  const neuronGroups = Object.freeze([['monster', 65], ['spell', 65], ['trap', 65], ['extra', 20], ['side', 20]]);
  // konami-ids.json → Map(passcode → Konami id); an empty Map when the file is not that.
  function neuronIds(file) {
    const ids = new Map();
    if (file?.v !== 1 || typeof file.p !== 'string' || typeof file.k !== 'string') return ids;
    const p = file.p.split(','), k = file.k.split(',');
    if (p.length !== k.length) return ids;
    let code = 0;
    for (let i = 0; i < p.length; i++) {
      code += parseInt(p[i], 36);
      const kid = parseInt(k[i], 36);
      if (!Number.isSafeInteger(code) || !Number.isInteger(kid) || kid <= 0) return new Map();
      ids.set(code, kid);
    }
    return ids;
  }
  // lists: { main, extra, side: [{ name, passcodes: [serial, alternate art], type: 'Monster' | 'Spell' | 'Trap', custom, rush }] },
  // one entry per copy in deck order. The Main Deck is split by card type; copies are merged by Konami id per part (an
  // alternate artwork is the same card for Konami), named after the first. Custom and Rush Duel cards have no Konami id.
  // → { deck, missing: [{ name, count }], left: copies left out }.
  function neuronDeck(lists, ids, name) {
    const deck = { name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Spellspeed Deck', monster: [], spell: [], trap: [], extra: [], side: [] };
    const missing = new Map();
    let left = 0;
    const add = (group, card) => {
      const label = String(card?.name ?? '').trim().slice(0, 200) || 'Unnamed card';
      let kid = 0;
      if (card && !card.custom && !card.rush) for (const code of card.passcodes || []) { kid = ids?.get?.(Number(code)) || 0; if (kid) break; }
      if (!kid) { missing.set(label, (missing.get(label) || 0) + 1); left++; return; }
      const cid = String(kid), row = deck[group].find(r => r.cid === cid);
      if (row) row.count++; else deck[group].push({ cid, name: label, count: 1 });
    };
    for (const card of lists?.main || []) add(card?.type === 'Spell' ? 'spell' : card?.type === 'Trap' ? 'trap' : 'monster', card);
    for (const card of lists?.extra || []) add('extra', card);
    for (const card of lists?.side || []) add('side', card);
    return { deck, missing: [...missing].map(([cardName, count]) => ({ name: cardName, count })), left };
  }
  // The checks of Card Editor's parseNeuronDeck (Neuron.kt), so that fill() takes the deck: { ok: true, deck, missing } with
  // only known fields, or { ok: false, reason } (a sentence for the player).
  function neuronCheck(given, missingGiven) {
    const unreadable = { ok: false, reason: 'The deck could not be read.' };
    if (!given || typeof given !== 'object') return unreadable;
    const name = typeof given.name === 'string' ? given.name.trim() : '';
    if (!name || name.length > 100) return unreadable;
    const deck = { name };
    let cards = 0;
    for (const [key, max] of neuronGroups) {
      const rows = given[key];
      if (!Array.isArray(rows) || rows.length > max) return unreadable;
      const seen = new Set();
      deck[key] = [];
      for (const row of rows) {
        const cid = String(row?.cid ?? ''), cardName = typeof row?.name === 'string' ? row.name.trim() : '';
        if (!/^[0-9]{1,9}$/.test(cid) || !cardName || cardName.length > 200 || !Number.isInteger(row.count) || row.count < 1 || seen.has(cid)) return unreadable;
        if (row.count > 3) return { ok: false, reason: `${cardName}: Konami's My Deck takes 1 to 3 copies of a card.` };
        seen.add(cid); cards += row.count;
        deck[key].push({ cid, name: cardName, count: row.count });
      }
    }
    const missing = [];
    if (missingGiven != null) {
      if (!Array.isArray(missingGiven) || missingGiven.length > 200) return unreadable;
      for (const item of missingGiven) {
        const cardName = typeof item?.name === 'string' ? item.name.trim() : '';
        if (!cardName || cardName.length > 200 || !Number.isInteger(item.count) || item.count < 1 || item.count > 200) return unreadable;
        missing.push({ name: cardName, count: item.count });
      }
    }
    if (!cards) return { ok: false, reason: missing.length ? 'None of these cards have a Konami card id.' : 'The deck is empty.' };
    return { ok: true, deck, missing };
  }
  const neuron = Object.freeze({ groups: neuronGroups, ids: neuronIds, deck: neuronDeck, check: neuronCheck });
  // DuelingBook bug, reproduced on its plain page (2026-11-24): with an Extra Deck card on the field, reload, Reset, then the first
  // look at the Extra Deck names the cards one place off, and the neighbour of the card you choose is Summoned: the reset puts the
  // returned cards last, the server lists them by id, and DuelingBook gives out the names by position. The list is put back in the
  // server's order at the end of the reset, before DuelingBook goes on.
  function hookResetOrder(w = root) {
    const marker = 'dbliteResetOrder';
    for (const name of ['resetGame', 'shuffleDeck']) {
      const original = w[name];
      if (typeof original !== 'function' || hasHook(original, marker)) continue;
      const wrapped = function (p, ...args) {
        try {
          if (name === 'resetGame') { if (!w.resetting) hookResetOrder.player = p; }
          else if (p && p === hookResetOrder.player) {
            hookResetOrder.player = null;
            if (Array.isArray(p.extra_arr)) p.extra_arr.sort((a, b) => Number(a.data('id')) - Number(b.data('id')));
          }
        } catch (error) { console.warn('Spellspeed reset order:', error); }
        return original.call(this, p, ...args);
      };
      markHook(wrapped, original); Object.defineProperty(wrapped, marker, { value: true });
      w[name] = wrapped;
    }
  }
  // DuelingBook's Graveyard and banished menus have no Field Zone play for a Field Spell: only To S/T, banish and
  // the like (user, 2026-11-15). Its Deck menu has Activate while the Field Zone is empty, sent as the same
  // "Activate Field Spell" play. Spellspeed adds Activate and Set there, for its menus, drags and DuelingBook's hover menu.
  function addFieldZoneEntries(card, entries, p) {
    if (!Array.isArray(entries) || !entries.length || !p || p.fieldSpell || !card?.data) return entries;
    if (card.data('cardfront')?.data('type') !== 'Field' || card.hasClass?.('xyzmaterial')) return entries;
    const inPile = pile => Array.isArray(pile) && pile.some(other => other?.[0] && other[0] === card[0]);
    if (!(inPile(p.grave_arr) || inPile(p.banished_arr) && !card.data('face_down'))) return entries;
    for (const [data, label] of [['Activate Field Spell', 'Activate in Field Zone'], ['Set Field Spell', 'Set in Field Zone']])
      if (!entries.some(entry => entry?.data === data)) entries.push({ data, label });
    return entries;
  }
  // Only a name in the moved-card position of the public sentence can supply artwork for a recording.
  function publicMoveName(text) {
    return typeof text === 'string' ? /^(?:Added|Returned|Special Summoned|Banished|Placed|Sent|Moved|Attached|Detached|Milled|Overlaid)\s+(?:banished\s+)?["“](.+?)["”](?=\s+(?:from|to|in|face[- ]down|\(\d)|$)/i.exec(text)?.[1] || '' : '';
  }
  root.DBLiteRules = { publicMoveName, addFieldZoneEntries, hookResetOrder, dbuddy, dbuddyPileAction, onDbuddy, duelOn, duelBoard, boardShape, skipInput,cleanFanClone, imageReady, replaceArtwork, defaultChat, chatList, preferenceGroups, shortcutActions, layoutPlan, clampFloating, offsetBox, boxBlocked, defaults, defaultKeys, validKey, keyLabel, settings, classicLook, lookPatch, calmMotion, comfortMotion, motionPatch, layouts, layoutOf, layoutPatch, effects, effectsOf, effectsPatch, tourIds, tourPatch, lookChoice, lookAnswered, lookChoiceNext, guideGroups, guideItems, guideIds, guideVideos, quickPatch, pageImage, duelServer, replayUrl, cardUrl, cardPalette, dropAction, hostChoices, hasHook, markHook, neuron };
})(globalThis);
