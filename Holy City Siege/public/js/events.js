// Random events ("acts of God"), themed per map. At the start of a round there's a chance one fires.
// Every event uses one of a few effect types the engine knows:
//   storm    — a random zone takes losses (a share of each district's troops, never below 1)
//   flood    — waterfront districts (bridge ends) take losses and every bridge closes for the round
//   fog      — every bridge/ferry closes for the round, no losses
//   quake    — a few random districts take losses and their structures (not Town Halls) collapse
//   frost    — everyone gets fewer reinforcements this round
//   blackout — no commander abilities or silo launches this round
//   festival — a random district gets free troops for its owner
//   windfall — the player holding the fewest districts gets troops and stars (keeps games close)
//   highstorm— sweeps the eastern half of the map: losses there, bridges close
// `p` holds the strength: share lost, troops gained, stars, income cut.
const E = (type, name, text, p = {}) => ({ type, name, text, ...p });

const COMMON = [
  E('festival', 'Supply Drop', 'A crate of volunteers lands behind the lines.', { troops: 4 }),
  E('windfall', 'Underdog Rally', 'The city backs the side that is losing.', { troops: 5, stars: 2 }),
];

export const EVENT_DECKS = {
  charleston: [
    E('storm', 'Hurricane Season', 'A Category 3 makes landfall. Everyone takes cover.', { share: 0.3 }),
    E('flood', 'King Tide', 'The Battery floods. Bridges close until the water drops.', { share: 0.2 }),
    E('festival', 'Spoleto Festival', 'Crowds pour in, and some of them enlist.', { troops: 5 }),
    E('frost', 'Pollen Season', 'Half the army is sneezing. Fewer recruits this round.', { cut: 2 }),
    E('fog', 'Harbor Fog', 'You can\'t see the Ravenel. Every crossing is shut.'),
    E('windfall', 'Lowcountry Boil', 'Free shrimp boil for the side that needs it most.', { troops: 5, stars: 2 }),
  ],
  yale: [
    E('frost', "Nor'easter", 'Snow buries the Elm City. Recruiting stalls.', { cut: 3 }),
    E('festival', 'The Game', 'Harvard–Yale weekend: the Bowl fills with recruits.', { troops: 5 }),
    E('blackout', 'Finals Week', 'Every commander is cramming. No abilities, no launches.'),
    E('storm', 'Ice Storm', 'Branches down across a whole zone.', { share: 0.25 }),
    E('windfall', "Pepe's Run", 'Free pizza for the underdog.', { troops: 5, stars: 2 }),
  ],
  clemson: [
    E('festival', 'Game Day in Death Valley', '80,000 fans, and a few of them enlist.', { troops: 6 }),
    E('storm', 'Upstate Twister', 'A tornado tears through one zone.', { share: 0.3 }),
    E('flood', 'Hartwell Rising', 'The lake spills over and the causeways close.', { share: 0.2 }),
    E('frost', 'Ice on the Blue Ridge', 'Roads freeze. Fewer recruits.', { cut: 2 }),
    E('windfall', 'Tiger Paw Comeback', 'The crowd adopts the underdog.', { troops: 5, stars: 2 }),
  ],
  notredame: [
    E('frost', 'Lake-Effect Snow', 'Michiana disappears under snow.', { cut: 3 }),
    E('festival', 'Play Like a Champion', 'The tunnel slap fires everyone up.', { troops: 5 }),
    E('flood', 'St. Joseph Overflows', 'The river jumps its banks and the bridges close.', { share: 0.2 }),
    E('blackout', 'Power Outage', 'The Golden Dome goes dark. No abilities, no launches.'),
    E('windfall', 'Hail Mary', 'Somebody out there is praying for the underdog.', { troops: 5, stars: 2 }),
  ],
  sf: [
    E('quake', 'The Big One', 'The ground shakes and buildings come down.', { share: 0.35, count: 6 }),
    E('fog', 'Karl the Fog', 'Fog swallows the Bay. Every bridge and ferry is closed.'),
    E('storm', 'Atmospheric River', 'A whole zone gets soaked.', { share: 0.2 }),
    E('festival', 'Tech IPO', 'Instant millionaires hire private armies.', { troops: 6 }),
    E('blackout', 'Rolling Blackout', 'PG&E cuts the power. No abilities, no launches.'),
    E('windfall', 'Startup Pivot', 'The underdog raises a seed round.', { troops: 5, stars: 3 }),
  ],
  boston: [
    E('frost', 'Blizzard', 'Two feet of snow. Recruiting stops.', { cut: 4 }),
    E('festival', 'Marathon Monday', 'The whole city turns out, and some sign up.', { troops: 5 }),
    E('flood', 'Molasses Flood', 'A wave of molasses rolls down the waterfront. Bridges close.', { share: 0.2 }),
    E('fog', 'Harbor Fog', 'The tunnels and bridges shut down.'),
    E('windfall', 'Wicked Comeback', 'The underdog gets a Dunks-fueled second wind.', { troops: 5, stars: 2 }),
  ],
  dublin: [
    E('storm', 'Atlantic Storm', 'Gales lash a whole zone.', { share: 0.25 }),
    E('festival', "St. Patrick's Day", 'Half the city joins the parade, and the army.', { troops: 6 }),
    E('flood', 'The Liffey Rises', 'The quays flood and the bridges close.', { share: 0.2 }),
    E('fog', 'Sea Fog', 'Nobody can see across the Liffey.'),
    E('windfall', 'Round of Pints', 'The pub buys the underdog a round.', { troops: 5, stars: 2 }),
  ],
  rome: [
    E('flood', 'Tiber Flood', 'The river climbs the embankments. Bridges close.', { share: 0.25 }),
    E('frost', 'Sciopero', 'General strike. Nobody reports for duty.', { cut: 3 }),
    E('quake', 'Apennine Tremor', 'Old stones shake loose.', { share: 0.25, count: 4 }),
    E('festival', 'Papal Blessing', 'A blessing from the balcony inspires recruits.', { troops: 5 }),
    E('windfall', 'Fortuna', 'The goddess smiles on the underdog.', { troops: 5, stars: 2 }),
  ],
  barcelona: [
    E('festival', 'La Mercè', 'Human towers and fireworks: recruits everywhere.', { troops: 5 }),
    E('storm', 'Mediterranean Storm', 'A gota fría hammers one zone.', { share: 0.25 }),
    E('blackout', 'Siesta', 'Every commander is asleep. No abilities, no launches.'),
    E('frost', 'Tourist Season', 'The streets are jammed. Fewer recruits.', { cut: 2 }),
    E('windfall', 'El Clásico Upset', 'The underdog wins one for the city.', { troops: 5, stars: 2 }),
  ],
  stalingrad: [
    E('frost', 'General Winter', 'Minus thirty. Supply lines freeze solid.', { cut: 4 }),
    E('storm', 'Artillery Barrage', 'Guns across the river level a whole zone.', { share: 0.35 }),
    E('fog', 'Volga Ice Floes', 'Ice chokes the river. Every crossing is closed.'),
    E('quake', 'Stuka Raid', 'Dive bombers hit the factories.', { share: 0.3, count: 5 }),
    E('windfall', 'Not One Step Back', 'Fresh reserves arrive for the side that is losing.', { troops: 6, stars: 2 }),
  ],
  sydney: [
    E('storm', 'Southerly Buster', 'A wall of wind slams one zone.', { share: 0.25 }),
    E('frost', 'Bushfire Smoke', 'Smoke chokes the city. Fewer recruits.', { cut: 2 }),
    E('festival', 'New Year Fireworks', 'A million people on the harbour, and some enlist.', { troops: 6 }),
    E('flood', 'East Coast Low', 'The harbour surges. Bridges and ferries close.', { share: 0.2 }),
    E('windfall', 'Fair Go', 'Mates look after the underdog.', { troops: 5, stars: 2 }),
  ],
  santiago: [
    E('quake', 'Terremoto', 'The Andes shrug. Buildings fall.', { share: 0.35, count: 6 }),
    E('frost', 'Smog Alert', 'Restrictions everywhere. Fewer recruits.', { cut: 2 }),
    E('flood', 'Mapocho Overflow', 'Winter rain swells the river. Bridges close.', { share: 0.2 }),
    E('festival', 'Fiestas Patrias', 'Empanadas, cueca and fresh volunteers.', { troops: 5 }),
    E('windfall', 'Once de Oro', 'Football magic for the underdog.', { troops: 5, stars: 2 }),
  ],
  rio: [
    E('festival', 'Carnaval', 'The samba schools march, and so do recruits.', { troops: 6 }),
    E('storm', 'Tropical Downpour', 'Landslides hit one zone.', { share: 0.3 }),
    E('frost', 'Beach Day', 'Everyone went to Ipanema. Fewer recruits.', { cut: 3 }),
    E('flood', 'Guanabara Surge', 'The bay floods the waterfront. Crossings close.', { share: 0.2 }),
    E('windfall', 'Jogo Bonito', 'The underdog finds its rhythm.', { troops: 5, stars: 2 }),
  ],
  capetown: [
    E('storm', 'Cape Doctor', 'The south-easter howls across one zone.', { share: 0.25 }),
    E('blackout', 'Load Shedding', 'Stage 6. No abilities, no launches.'),
    E('fog', 'Table Cloth', 'Cloud pours off the mountain. Ferries stop.'),
    E('festival', 'Minstrel Carnival', 'Tweede Nuwe Jaar brings the crowds.', { troops: 5 }),
    E('windfall', 'Ubuntu', 'The city stands with the underdog.', { troops: 5, stars: 2 }),
  ],
  hongkong: [
    E('storm', 'Typhoon Signal 8', 'The city shuts down as a typhoon hits one zone.', { share: 0.3 }),
    E('fog', 'Black Rainstorm', 'Harbour crossings and ferries are suspended.'),
    E('flood', 'Storm Surge', 'Seawater floods the harbourfront. Crossings close.', { share: 0.2 }),
    E('festival', 'Dragon Boat Festival', 'Crews race, then sign up.', { troops: 5 }),
    E('windfall', 'Lucky Number 8', 'Fortune favours the underdog.', { troops: 5, stars: 3 }),
  ],
  saigon: [
    E('flood', 'Monsoon Flood', 'The streets turn to rivers. Bridges close.', { share: 0.25 }),
    E('frost', 'Rush Hour', 'Ten million motorbikes. Nobody gets anywhere.', { cut: 3 }),
    E('festival', 'Tết', 'Lunar New Year: lucky money and new recruits.', { troops: 6 }),
    E('storm', 'Typhoon', 'A storm rakes one zone.', { share: 0.25 }),
    E('windfall', 'Cà Phê Sữa Đá', 'Iced coffee revives the underdog.', { troops: 5, stars: 2 }),
  ],
  singapore: [
    E('storm', 'Sumatra Squall', 'Lightning and wind across one zone.', { share: 0.2 }),
    E('frost', 'The Haze', 'Smoke from the fires. Fewer recruits.', { cut: 2 }),
    E('festival', 'National Day', 'Fly-past and fireworks: fresh recruits.', { troops: 5 }),
    E('blackout', 'Fine City', 'A new rule bans everything fun. No abilities, no launches.'),
    E('windfall', 'Hawker Feast', 'Chicken rice for the underdog.', { troops: 5, stars: 2 }),
  ],
  istanbul: [
    E('quake', 'Marmara Quake', 'The fault line slips.', { share: 0.35, count: 6 }),
    E('fog', 'Bosphorus Fog', 'Shipping stops. Every bridge and ferry is closed.'),
    E('frost', 'Snow on the Seven Hills', 'Istanbul grinds to a halt.', { cut: 3 }),
    E('festival', 'Bayram', 'Families gather, and some of them enlist.', { troops: 5 }),
    E('windfall', 'Lokum for the Losers', 'The bazaar sends sweets to the underdog.', { troops: 5, stars: 2 }),
  ],
  shattered: [
    E('highstorm', 'Highstorm', 'The stormwall sweeps in from the east. Bridges close.', { share: 0.3 }),
    E('festival', 'Gemheart Harvest', 'A chasmfiend pupates. Its gemheart buys an army.', { troops: 6 }),
    E('frost', 'The Weeping', 'Endless rain. Bridge crews stay home.', { cut: 3 }),
    E('blackout', 'Stormlight Runs Dry', 'Spheres go dun. No abilities, no launches.'),
    E('fog', 'Chasmfiend Sighting', 'Nobody dares cross a bridge this round.'),
    E('windfall', 'Bridge Four', 'An underdog crew refuses to die.', { troops: 6, stars: 2 }),
  ],
};
export const deckFor = (map) => {
  const own = EVENT_DECKS[map?.id] || [E('storm', 'Thunderstorm', 'A storm hits one zone.', { share: 0.25 }), E('fog', 'Fog', 'Every crossing closes.'), E('frost', 'Cold Snap', 'Fewer recruits.', { cut: 2 })];
  const has = new Set(own.map((x) => x.type)); // generic cards only fill in kinds this city doesn't already have
  return [...own, ...COMMON.filter((x) => !has.has(x.type) || x.type === 'festival')];
};
