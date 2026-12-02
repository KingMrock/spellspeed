# Spellspeed for DuelingBook — 0.9.5-beta

An unofficial, fan-made browser extension for [DuelingBook](https://www.duelingbook.com/) that makes it quicker and
easier on the eyes, without changing how the game works. Every action still goes through DuelingBook's own duel
commands; Spellspeed only makes them faster to reach. Every feature can be switched off on its own from the toolbar
button, which brings back DuelingBook's original behaviour.

Install: [Chrome Web Store](https://chromewebstore.google.com/detail/fcaoibhakcgpbjickjgpdpdpnfdikdnn) (Chrome, Edge,
Brave, Opera) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/spellspeed/). To load this folder instead: `chrome://extensions` → **Developer mode** → **Load unpacked** → this
folder, then reload DuelingBook.

## The duel view
- Two looks for duels, spectating and replays: **DuelingBook** (looks like DuelingBook, plays smoother) and
  **Spellspeed** (its own table). Open Customize in the side panel to choose a look. On the Spellspeed table, choose Flat or 3D at the top of Customize.
- Your hand as a fan, card lists that open at once, and plays that never wait on an animation.
- On the Spellspeed table, monsters rise from their cards (Calm, Vivid or Full show), with an optional 3D table.
- The Watcher follows chains, lingering effects and shown cards in Solo and duels. A link whose outcome cannot be seen in the log is marked uncertain. Optional advice,
  off by default: when to respond, reminders, and the battle forecast.
- In the full duel log, hover a card name to preview it or click to keep it open.

## Play faster
- Drag and drop cards to summon, set, attack, send to the GY, banish or return them to the Deck, even while animations
  play. A position wheel, or Direct mode with Shift / Ctrl / Alt for the position.
- Right-click any card for a clean action menu, or keep DuelingBook's hover menu.
- Shortcut keys you can remap, a quick chat bar, and mill or banish from the top of the Deck in one step.
- Right-click a phase to ask "end of phase?" or "can I go to …?" in the chat.

## See more at once
- Record public duel chat and named card moves in replay videos, including at 4×.
- Fan and Grid views for the Deck, Extra Deck, GY and banished cards, with search and sorting.
- Replays use your saved desktop look. Preview any point on the timeline, play at up to 8× or jump straight to the end.
- Action history for both players, and duel chat names in each player's colour.
- Find a card: look up any card by name or by words from its text, during a duel.

## Build decks better
- Switch page layouts under **Customize → General navigation** in the Deck Constructor. Your duel look is saved separately.
- In the Deck Constructor, tilt foil artwork with the pointer. Click highlighted artwork to make the subject rise. Scroll over the artwork or a deck card to read its effect text.
- The Guide (🧭): a checklist of the deck builder's tools, with Show me for each and a whole tour.
- Real-time search with more results at once, keyword search with ✱, several categories at once and exclusions,
  Genesis points, search history and undo.
- Card text links: click a description in a card's text to search exactly that; hover a named card to preview it.
- Access, Starters and Ideas (beta): which cards can reach a card, and which one- and two-card lines start it.
- Summon Lab (beta): pick monsters and see which Fusion, Synchro, Xyz and Link Monsters they can make.
- Describe (beta): search cards in plain words ("revive fire monster", "level 4 or lower tuner").
- Opening odds: how stable the deck is, going first and second. Mark each card's role (Starter, Non-engine, Brick,
  Normal Summon), two-card starters, your own conditions, and what one copy more or fewer changes.
- Siding patterns: for each matchup, the cards you side in and out; side in with one click and back to game 1, or
  play the plan from DuelingBook's siding screen between games.
- Deck history (🕘): every saved version of a deck, what changed, and its Rated record.
- Solo practice with a chosen opening hand, and combo lines: go back to any step, play the line again, save it and
  share it as a code.

## Make it yours
- Themes (Night, Abyss, Ember…) or DuelingBook's own Classic look; animations and sounds with their own volume.

## Privacy
Spellspeed stores settings locally and collects no analytics. It runs on DuelingBook. If you choose Export Deck → Neuron and grant access, it also opens Konami’s Card Database and fills in the deck for you to review.
See `privacy.html`.

## New in 0.9.5-beta
- The new duel view, in two looks (see *The duel view* above), the Watcher and its optional advice.
- Export a deck to Konami's Neuron Card Database (Export Deck → Neuron (Konami)), opt-in, after a warning about
  Konami's terms; it asks for access to www.db.yugioh-card.com only when you use it.
- Smoother on slower computers: less background work, and lighter effects picked automatically when the PC struggles.
- Fixes: Solo's random starting hand no longer stops after one or two cards; Spellspeed keeps working when
  DuelingBook makes some of its functions read-only.

## New in 0.9.4.3-beta
- Card lists: an Actions menu at the top holds DuelingBook's own Deck and Extra Deck actions, such as showing your
  Extra Deck to your opponent; one button now switches between Fan, Grid and Classic.
- The ＋ and Draw buttons beside your Deck no longer disappear during a duel; under an open card list, press Space to
  reach them.
- Opening odds: Suggest picks better roles, counts your saved combo lines as proof of Starters, and says why under
  each card.

## New in 0.9.4.2-beta
- Two decks with the same name: Rename this copy gives the deck you have open its own name in one click.
- Classic look: the Line view of combo lines in Solo (LINE beside Watchers, under the card text).
- A Field Spell in your GY or banished can go straight to your Field Zone: activate or Set it by drag, right-click
  or DuelingBook's menu.
- Rated duels: ratings show on the avatars without hovering, and the Elo badge that got in the way of Chat and
  Profile is gone.

## New in 0.9.4.1-beta
- Access, Starters and Ideas: middle-click (the mouse wheel) a card to take it out of the list; ↺ brings them back.
- A warning when two of your decks share a name, since DuelingBook can mix them up; Solo opens the deck you are editing.
- Deck builder fixes: filter menus open right under their button, a right-click between two cards moves the nearest
  one, Undo waits while a deck saves, and a renamed deck keeps its quick chat, odds and siding patterns.

## New in 0.9.4-beta
- Deck builder Guide (🧭 above Solo): every deck-builder tool in one checklist that ticks itself as you use it,
  with Show me for each tool and a whole tour; hide the button from the toolbar menu.
- Side plans between games: play a saved siding pattern from DuelingBook's siding screen in one click.
- Combo lines in Solo: go back to any step, play the line again, save it per deck and share it as a code.
- Deck history (🕘): every version of a deck with what changed, and its Rated record.
- Duels: Elo shown in Rated duels; Attach or Overlay when you drop a card on a monster; a ? key sheet; optional
  Mellow sound effects.
- Deck builder: Summon Lab from your Main Deck; Ideas list Extra Deck monsters and plans first; sharper hand traps;
  one row per card in results.
- Works better with DBuddy (replays, sound packs, pile wheel, deck dock); cards with DuelingBook scripts no longer
  freeze the duel; long card names stay readable.

## New in 0.9.3-beta
- A welcome page on install: pick the features you want and whether card actions use right-click or DuelingBook's hover menu.
- Works alongside DBuddy: with both installed, Spellspeed follows DBuddy's theme and keeps its foils.
- Describe understands more: whose card, targeting, Tributes and costs.
- Deck builder: right-click in the card search always moves the card; closing Access, Starters or Ideas brings back
  your search; the Summon Lab has a Back to search button and closes with Esc.
- Duels: the "is typing" line no longer covers the chat, and pile counts stay off your hand.

## New in 0.9.2-beta
- Opening odds becomes a deck stability menu (above), and Siding patterns is new, with a PDF of your plans.
- The replay timeline loads the whole replay in the background, so jumping to any play is quick.
- Replays at 1920×1080: no doubled Action panels after going back; Find a card and Record video stay clear of the
  replay options. Record video has a quality choice.

## New in 0.9.1-beta
- Classic look: the hover menu in DuelingBook's card viewers stays open reliably; a long menu keeps its full size;
  right-click outside the cards closes a viewer; text boxes and phase buttons look like DuelingBook's.
- Starters and Ideas: a card that can add or Special Summon counts for both; a card sent to the GY counts only when it
  does something there.

Report bugs and ideas on [Discord](https://discord.gg/m5qKsv8ZST) or at contact@spellspeed.com.

Licence: GPL-3.0-only (`LICENSE`, credits in `NOTICE.txt`). Not affiliated with or endorsed by DuelingBook or Konami.
