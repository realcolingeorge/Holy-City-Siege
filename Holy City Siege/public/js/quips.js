// Narrator commentary, spoken in the same radio voice as the announcements.
// Turn-start lines depend on how the human commander is doing: cocky when ahead, neutral early,
// and increasingly savage in later rounds when they're losing.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

const L = {
  early: [
    '{name}, you have the command. Try not to lose it immediately.',
    'Round {round}. {name}, the map is yours to ruin.',
    '{name}, command is yours. Headquarters reminds you: the dice are not your friends.',
    'Good morning, {name}. Today we conquer {map}. Or at least part of it.',
    '{name}, you have the command. Somewhere, a general is already nervous.',
  ],
  ahead: [
    '{name}, you are winning. Act surprised.',
    'Command is yours, {name}. The enemy is drafting surrender letters.',
    '{name}, at this rate {map} will be renamed after you.',
    'Round {round}. {name} owns half the map and none of the humility.',
    '{name}, you have the command. Please stop smiling, it is unsettling the troops.',
    'Intelligence reports the enemy is crying. {name}, carry on.',
  ],
  even: [
    '{name}, you have the command. It is anybody\'s war.',
    'Round {round}. {name}, the front is holding. Barely.',
    '{name}, command is yours. {leader} is looking at you like lunch.',
    'Dead even, {name}. Do something heroic, or at least something.',
  ],
  behind: [
    '{name}, you have the command. Of what is left.',
    'Round {round}. {name}, headquarters would like to know what the plan is. Any plan.',
    '{name}, {leader} sends their regards. And their tanks.',
    'Command is yours, {name}. The troops have started a group chat about you.',
    '{name}, morale is low. The troops are asking if that is your final strategy.',
    'Round {round}, and {name} is fighting a bold, innovative campaign of losing.',
    '{name}, you are not losing. You are strategically retreating. In every direction.',
  ],
  doomed: [
    '{name}, you have the command. All {count} districts of it.',
    'Round {round}. {name}, your empire now fits in a group photo.',
    '{name}, the enemy has stopped attacking you out of pity.',
    'Headquarters has been notified, {name}. They laughed. Then they got sad.',
    '{name}, this is not a last stand. A last stand would require standing.',
    '{name}, your commander has updated their resume.',
    'Round {round}. Scholars will study {name}\'s campaign. As a warning.',
    '{name}, you have the command. Your troops have the right to remain silent.',
  ],
  battleLost: [
    'Well. That happened.',
    'Bold move. Wrong, but bold.',
    'The dice would like to apologize. They will not.',
    'Headquarters is reviewing that attack. Mostly with their hands over their eyes.',
    'Tactical masterpiece. For the other side.',
    'Those troops had families. Well, they had group chats.',
  ],
  captured: ['District secured.', 'Another one. Keep going.', 'They will not be getting that back.', 'Clean work, commander.', 'Flag planted.'],
  lostDistrict: ['{district} has fallen. Nobody liked it anyway.', 'We lost {district}. Let us call it a strategic donation.', '{district} is gone. Headquarters is pretending not to notice.', 'The enemy has taken {district}. Rude.'],
  siloBoom: ['The missile exploded in the silo. Engineering has some questions.', 'Our own silo blew up. The enemy sends their thanks.', 'Launch failed. Spectacularly.'],
  cmdDown: ['Your commander has been captured. Somebody tell their mother.', 'Commander down. The troops are, frankly, relieved.', 'We lost the commander. Acting commander is a very confused private.'],
  comeback: ['Wait. Are we winning now?', 'The comeback is real. Somebody write this down.', 'Never count out {name}.'],
  event: ['Attention all units: {event}.', 'Breaking news from {map}: {event}.', 'Command alert: {event}. Act accordingly.'],
  win: ['Victory. {name} controls {map}. Somebody get them a parade.', 'It is over. {name} takes {map}. History will be insufferable about it.'],
  lose: ['{name} has been defeated. Headquarters will be in touch. About the bill.', 'And that is the end of {name}. A moment of silence. Okay, moment over.'],
};

// how a player is doing relative to an even split of the map
export function standing(g, pid) {
  const st = g.s; const alive = g.alivePlayers(); const fair = Object.keys(st.d).length / Math.max(1, alive.length);
  const mine = g.owned(pid).length; const share = mine / Math.max(1, fair);
  const lead = alive.filter((p) => p.id !== pid).sort((a, b) => g.owned(b.id).length - g.owned(a.id).length)[0];
  return { share, count: mine, leader: lead?.callsign || 'the enemy' };
}

export function quip(kind, vars) { const pool = L[kind]; return pool ? fill(pick(pool), vars) : ''; }

export function turnQuip(g, p, mapName) {
  const s = standing(g, p.id); const r = g.s.round;
  const kind = r <= 2 ? 'early' : s.count <= 3 || (r >= 6 && s.share < 0.4) ? 'doomed' : s.share < 0.7 && r >= 4 ? 'behind' : s.share > 1.35 ? 'ahead' : 'even';
  return { kind, text: quip(kind, { name: p.callsign, round: r, map: mapName, leader: s.leader, count: s.count }) };
}
