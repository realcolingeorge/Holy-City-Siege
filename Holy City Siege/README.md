# HOLY CITY SIEGE — Charleston Theater

A Risk: Urban Assault–style war game set in Charleston, SC and the tri-county area, with your friends as the commanders.

## Start it (nothing to install)
- **Start Game.command**: double-click to play on this computer (hot-seat, pass the controller), or online with anyone on the same Wi-Fi.
- **Host Online Game.command**: double-click to host a game that friends in *other houses* can join. The window prints an internet invite link; the in-game lobby shows it too, with a Copy button.

The first time, macOS may say the file is from an unidentified developer: right-click it → **Open** → **Open**.

The very first launch downloads **Node.js** (~45 MB) from nodejs.org into a `runtime` folder here. Node.js is a free program that runs the game's server, the part that saves your maps and commanders and runs online games. Nothing gets installed system-wide; delete the `runtime` folder to remove it. Hosting online also downloads Cloudflare's free tunnel tool (~20 MB) the first time. Keep the Terminal window open while you play.

## Playing online
1. The host double-clicks **Host Online Game.command** (or Start Game for same-Wi-Fi only) and picks **Online Battle → Host a War Room**.
2. Friends open the invite link in any browser, or go to the host's address and type the 4-letter code. They don't need to install anything.
3. Each player picks their commander and color. The host adds CPU commanders, sets the rules and presses **Deploy**.
- The host's computer runs the real game, so everyone sees the same dice. If someone drops out, an autopilot plays their turns until they reconnect (just reopen the link).
- Only the host computer can edit maps and commanders; guests can only play.
- The internet link changes each time you launch, so send a fresh one each game night.

## The website version (GitHub Pages + Cloudflare)
The game also runs as a website: **https://realcolingeorge.github.io/Holy-City-Siege/**
- The site is the `docs` folder in the repo (built by `tools/build-static.mjs`). GitHub Pages serves it: repo Settings → Pages → branch `main`, folder `/docs`.
- **Online battles and shared all-time stats** on the website run on Cloudflare's free plan (a Worker with Durable Objects, in `cloudflare/`). Double-click **Deploy Online.command** to set it up: it signs you in to Cloudflare the first time, deploys the online server, saves its address in `cloud.json`, and rebuilds `docs`. Then commit and push in GitHub Desktop.
- On the website, **Online Battle → Host** gives you an invite link like `…/Holy-City-Siege/?room=ABCD`. Anyone with the link joins from any browser; nobody's computer has to stay on. If someone drops out, autopilot plays their turns after 20 seconds, and they can rejoin from the same browser.
- Every game finished on the website (local or online) goes into one shared All-Time Stats record that everyone sees. The website can't reset it.
- After you change the game (maps, commanders, rules, code), run **Deploy Online.command** again and push. The online server reads maps, commanders and rules straight from the website, so changing only data needs just the rebuild and push.
- The Command Center only works on the computer version (Start Game.command).

## CPU difficulty
Easy · Normal · Hard · **Extreme ☠**. Extreme calculates exact dice odds, concentrates its forces, races to stop anyone about to win on Town Halls, and **all Extreme CPUs team up against the human players**.

## Setting up a game
- **Districts: Auto-deal or Draft** (on the setup screen and in the online lobby). Auto-deal shuffles every district out to the commanders one by one on the map, then stacks troops on the borders. Draft lets everyone take turns claiming grey districts; your first pick becomes your HQ, where your commander starts.

## Maps
Pick a theater on the setup screen (or in the online lobby) with **Change theater**: 19 maps, Charleston first as the flagship.
Yale University (New Haven) · Clemson University · Notre Dame (South Bend) · San Francisco Bay (with Stanford) · Boston · Dublin · Rome · Barcelona · Stalingrad 1942 · Sydney · Santiago · Rio de Janeiro · Cape Town · Hong Kong · Ho Chi Minh City · Singapore · Istanbul · The Shattered Plains.

- Districts follow real geography: census tracts for the Bay Area and Boston, and organic neighbourhood shapes elsewhere, all clipped to the real coastline, with real rivers and lakes.
- Water is crossed only where the real bridges, tunnels and ferries are (Golden Gate, Bay Bridge, the Liffey and Tiber bridges, the Bosphorus bridges, the Star Ferry…). On the Shattered Plains every plateau is split by chasms, so every move between plateaus is a bridge run.
- Roads are continuous: real highways (Natural Earth), an arterial through every border, and street grids that line up across neighbouring districts.
- Each city has its own architecture on the map and in the hologram view (Gothic colleges, Victorians, terraces, terracotta and domes, Eixample blocks, ruins and factories, favelas, Cape Dutch gables, super-tall towers, tube houses, HDB slabs, domes and minarets, stone and gemhearts), and every landmark gets a hologram model.
- You can still edit any map in the Command Center; the maps live in `data/maps/`.

## All-time stats
**All-Time Stats** on the title screen (and on the victory screen) keeps a service record of every finished game on this computer, local and online: wins, win %, battles, districts taken, troops destroyed and lost, K/D, commanders downed, missiles, Town Halls, powers used, stars earned and biggest army for each commander, plus a hall of fame and the most recent wars. Switch between human-played seats and all seats. The record lives in `data/stats.json` (Reset clears it). Games you finished before this existed are counted from their saves.

## How it plays
Each turn: **Deploy** troops (and spend ★ stars in the Command Shop) → **Attack** neighboring districts → **Fortify** with one troop move (and move your commander).
- **Phase controls:** the tracker at the top and a faint tint over the whole screen show the phase (blue = deploy, red = attack, green = fortify). The coloured **Next: ATTACK ▸ / Next: FORTIFY ▸** button (Enter, controller Menu) moves to the next phase. The dark **⏹ END TURN** button (T, or Y → End turn now on the controller) finishes your whole turn at once; it asks first if you haven't attacked yet.
- **Move your commander** in the fortify phase with the gold **⭐ Move Commander** button (C, or Y on the controller), once per turn, through a connected chain of your districts. It doesn't use up your troop move.
- **Commander powers recharge every turn** (set "Turns before a commander power recharges" in Rules to slow them down again).
- Dice: the attacker rolls up to 3 dice and the defender up to 2, thrown as real cubes across the whole screen. Highest pairs are compared, and ties go to the defender. No die can go above 6, so 6 + 1 is still 6 (shown as "6 MAX"). Your commander gives +1 to your best die where it stands. Every bonus (commander, powers, bunkers, Town Halls) flies onto the dice during the roll, with the same icon as its button.
- The battlefield: every battle opens a hologram field with both armies facing off (their buildings and commanders behind them). Each lost troop blows up a unit and the counters drop. Every power has its own animation there (shields, mortar shells, paratroopers, and so on).
- **Roll mode** (the red control in the command bar during attacks, **R** on the keyboard, **X** on the controller): *Once* rolls one round per click; *Auto* keeps rolling until the district falls or you're down to 1 troop; *Keep 3* stops early to leave a garrison. Auto rounds skip the dice throw and just show the troops dying. A STOP button (or B / Esc) halts an auto attack at any time.
- Commanders stand on the map as holograms (the ★ on a troop chip marks them too; click a portrait in the roster to find one). If a commander's district falls, it retreats to an adjacent district its owner still holds; if none touches it, it's cut off and captured. In the fortify phase a commander can only move through a connected chain of its owner's districts.
- **Reinforcements:** 1 troop for every 3 districts you hold (minimum 3), plus a zone's bonus troops **only if you hold every district in that zone**, plus 2 per Town Hall and any power bonuses. A district's ★ number on the map is just the stars it pays when you capture it.
- Map labels: each district shows its troop count, name and ★ worth. Zoom out to see each zone's "+N troops" bonus for holding all of it.
- Click any district to see it in the hologram projector (its buildings, structure, army and commander).
- Stars come from captured districts, up to 2★ a turn. Whenever one of your districts falls you lose 1★.
- **Cash in stars** in the Command Shop for troops on a sliding scale: 1★ = 1, 2★ = 2, 3★ = 4, 4★ = 7, 5★ = 10. **One cash-in gives at most 10 troops**, so 5★ is the sweet spot (change "Most troops from one star cash-in" in Rules).
- Stars also buy Bunkers (+1 defense), Comms Relays (+1★/turn) and Rocket Silos.
- **Missiles:** build a Rocket Silo, then in your ATTACK phase press **🚀 Launch Missile** (M, or Y → Launch missile on the controller) and click an orange enemy district up to 2 hops away. Roll 1 = the silo blows up, 2-3 = 1 kill, 4-5 = 2, 6 = 3. Each silo fires once per turn.
- **Town Halls are free and can't be bought:** hold every territory of a district (a coloured zone such as East Cooper) and you earn one Town Hall there. Press **H** or the 🏛️ button. One per district. Whoever holds the most is **Mayor** and may tax a rival or put a **bounty** on one (Outlaw).
- Win by holding the chosen number of Town Halls for a full round, or by taking the whole map.
- **Turn order is evened out:** whoever moves first gets a few extra starting troops (4 players: +9, +6, +3, +0), because in playtests moving first was a clear disadvantage.

## Random events
From round 2, there's a 35% chance each round starts with a local event (turn it off on the setup screen or in the online lobby; tune the chance in Rules). Every city has its own deck, for example:
- **Charleston:** Hurricane Season, King Tide (the waterfront floods and bridges close), Spoleto Festival, Pollen Season, Harbor Fog, Lowcountry Boil
- **San Francisco:** The Big One (an earthquake that also wrecks buildings), Karl the Fog, Atmospheric River, Tech IPO, Rolling Blackout
- **Dublin:** Atlantic Storm, St. Patrick's Day, The Liffey Rises, Sea Fog, a Round of Pints for the underdog
- **Stalingrad:** General Winter, Artillery Barrage, Volga Ice Floes, Stuka Raid, Not One Step Back
- **The Shattered Plains:** Highstorm from the east, The Weeping, Gemheart Harvest, Stormlight Runs Dry, Bridge Four

What they do: storms hit a whole zone, floods and fog close every bridge for the round, quakes kill troops and wreck structures (never Town Halls), cold snaps cut everyone's reinforcements, blackouts shut off powers and missiles, festivals drop free troops somewhere, and underdog events give the commander with the fewest districts troops and stars. Losses never take a district below 1 troop. Active effects show under the top bar ("This round"), and closed bridges turn red and broken on the map.

## Controls
**Xbox controller:** left stick aims · **A** select / attack / +1 troop · **X** +5 troops (deploy) / switch roll mode (attack) · **B** cancel · **Y** command menu (shop, powers, missiles, Town Halls, move commander, end turn) · **LB/RB** cycle targets · **D-pad** hop between districts · **LT/RT** zoom · right stick pans · click left stick = overview · **Menu** ends the phase · **View** pauses.

**Mouse/keyboard:** click to select/act · Shift-click = auto-attack / +5 · R = roll mode · M = launch missile · H = place Town Hall · C = move commander (fortify) · drag or WASD = pan · right-drag or Q/E = rotate · wheel = zoom · Enter = next phase · T = end turn · Esc = cancel/menu · 1–3 = powers.

## Command Center (http://localhost:4280/admin, host computer only)
- **Maps & Districts**: upload a map image, draw districts over it, set zones and bonuses, each district's ★ worth, city density, landmark and starting structure, link districts (links across water become glowing bridges), and add water labels.
- **Commanders**: photos, callsigns, quotes, colors, and which power-ups each friend gets.
- **Power-ups**: rename and retune every power.
- **Rules**: the star cash-in table, stars per turn, stars lost per district, the dice cap, star prices, starting troops, Town Hall rules, dice bonuses.

Everything is saved as plain files in `data/`. Saved campaigns (including online ones) are in `data/saves/`.

## Files
- `server/server.js`, `server/online.js`: the backend and online rooms (no extra installs)
- `public/`: the game (`index.html`) and the editor (`admin.html`)
- `data/`: maps, commanders, power-ups, rules, uploads, saves
- `tools/sim.mjs`: AI balance tester, e.g. `runtime/node/bin/node tools/sim.mjs 20 h:hard,extreme,extreme,extreme`
- `tools/build-static.mjs`: builds the website version into a folder (`docs`)
- `cloudflare/`: the online server for the website (Cloudflare Worker); deploy with `Deploy Online.command`
- `tools/playtest.mjs`: plays every map many times and reports game length, comebacks, each commander's win rate and turn-order fairness, e.g. `runtime/node/bin/node tools/playtest.mjs 20` (add rule overrides as JSON: `tools/playtest.mjs 20 '{"eventChance":0.5}'`)
