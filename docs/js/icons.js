// Holo icon set: one glyph per power-up, structure and dice modifier. The same badge is used in the
// command bar, tooltips, shop and during dice rolls, so a power looks identical everywhere.
const F = 'fill="#fff" stroke="none"';
export const GLYPHS = {
  commander: `<path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.2 6.1L12 16.5l-5.5 3 1.2-6.1L3.2 9.2l6.1-.8z"/>`,
  loaded_dice: `<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><circle cx="8.3" cy="8.3" r="1.5" ${F}/><circle cx="15.7" cy="8.3" r="1.5" ${F}/><circle cx="12" cy="12" r="1.5" ${F}/><circle cx="8.3" cy="15.7" r="1.5" ${F}/><circle cx="15.7" cy="15.7" r="1.5" ${F}/>`,
  mortar: `<path d="M3.5 20.5l6.5-6.5" stroke-width="3.4"/><path d="M2.5 16.5l5 5"/><path d="M11 12.5c1.5-5 6-8.5 10-8" stroke-dasharray="2 2.2"/><circle cx="20.5" cy="4.5" r="1.8" ${F}/>`,
  sandbags: `<rect x="2.5" y="14" width="9" height="5.5" rx="2.75"/><rect x="12.5" y="14" width="9" height="5.5" rx="2.75"/><rect x="7.5" y="8" width="9" height="5.5" rx="2.75"/><path d="M5 16.7h4M15 16.7h4M10 10.7h4" stroke-opacity=".5"/>`,
  paradrop: `<path d="M3 11a9 7.5 0 0 1 18 0"/><path d="M3 11q2.25-2 4.5 0t4.5 0 4.5 0 4.5 0"/><path d="M3 11l9 7.5L21 11M12 11v7.5"/><rect x="10.3" y="18" width="3.4" height="3.4" rx=".8" ${F}/>`,
  sabotage: `<circle cx="10" cy="14.5" r="6.2"/><path d="M14.4 10.1l2.8-2.8"/><path d="M17.2 7.3c.8-2 2.6-2.4 3.8-1.4"/><path d="M19.6 2.4l.3 1.6M22.6 4.7l-1.6.3M21.6 2.8l-1 1.1"/><path d="M7.3 12.2a3.5 3.5 0 0 1 2.4-1.6" stroke-opacity=".6"/>`,
  rally: `<path d="M3.5 9.5v5h3.2l8.3 4.5V5L6.7 9.5z"/><path d="M18 9a4.2 4.2 0 0 1 0 6M20.2 6.8a7.3 7.3 0 0 1 0 10.4"/><path d="M6.8 14.5l1.4 5h2.6l-1.2-4.3"/>`,
  defection: `<path d="M4 8.5h14l-3.5-3.5"/><path d="M20 15.5H6l3.5 3.5"/>`,
  airlift: `<path d="M2 4.5h20M12 4.5V8"/><path d="M4.5 12a6 4 0 0 1 6-4h3a4 4 0 0 1 0 8h-6a3 3 0 0 1-3-4z"/><path d="M17.5 11.5h4.5M22 9.5v4"/><path d="M6.5 19.5h10M9 16v3.5M14 16v3.5"/>`,
  wildcard: `<path d="M6 8.5h12l-1.6 12.5H7.6z"/><path d="M4.8 8.5h14.4"/><path d="M12.5 8.5l1.8-6 3.2.9"/><path d="M9 13.5h6" stroke-opacity=".6"/><path d="M12 15.5v3M10.5 17h3" stroke-opacity=".9"/>`,
  war_chest: `<rect x="3" y="9.5" width="18" height="10.5" rx="1.5"/><path d="M3 13.5h18"/><path d="M5 9.5a7 5.5 0 0 1 14 0"/><rect x="10.4" y="11.6" width="3.2" height="4.2" rx=".8" ${F}/>`,
  recruiter: `<path d="M4 16a8 8 0 0 1 16 0z"/><path d="M2.5 16h19"/><path d="M8 12.5a5 5 0 0 1 3-3.5" stroke-opacity=".6"/><path d="M12 2.5v4.5M9.75 4.75h4.5"/>`,
  deflector: `<path d="M12 2.8l8 3.1v6.2c0 5-3.5 8.1-8 9.1-4.5-1-8-4.1-8-9.1V5.9z"/><path d="M12 7v10M7.5 11.5h9"/>`,
  second_strike: `<path d="M5 4.5l6.5 7.5L5 19.5"/><path d="M12.5 4.5L19 12l-6.5 7.5"/>`,
  iron_curtain: `<path d="M2 20.5l6.8-11 4 6 3-4.2 6.2 9.2z"/><path d="M8.8 9.5V2.8l4.4 1.6-4.4 1.8"/>`,
  logistics: `<rect x="2" y="7" width="12" height="9.5" rx="1.2"/><path d="M14 10h4.2l3.3 3.4v3.1H14"/><circle cx="6.5" cy="18" r="2.1"/><circle cx="17.3" cy="18" r="2.1"/>`,
  artillery_expert: `<path d="M12 2c3.1 2.1 4.6 6.1 4.1 11.1L12 16.3l-4.1-3.2C7.4 8.1 8.9 4.1 12 2z"/><circle cx="12" cy="8.8" r="1.7"/><path d="M8 12.8l-3 4.4 4-1M16 12.8l3 4.4-4-1M10.4 18.4L12 22l1.6-3.6"/>`,
  bounty_hunter: `<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 1.8v4.4M12 17.8v4.4M1.8 12h4.4M17.8 12h4.4"/>`,
  bunker: `<path d="M3 18.5a9 8.5 0 0 1 18 0z"/><path d="M1.5 18.5h21"/><path d="M8 14.5h8" stroke-width="2.4"/>`,
  relay: `<path d="M12 9.5v11.5M8 21h8"/><path d="M8.6 5.6a4.8 4.8 0 0 0 0 7.8M15.4 5.6a4.8 4.8 0 0 1 0 7.8M5.9 3a8.6 8.6 0 0 0 0 13M18.1 3a8.6 8.6 0 0 1 0 13"/><circle cx="12" cy="9.5" r="1.7" ${F}/>`,
  silo: `<path d="M12 2c2.2 2 3.3 5 3.3 9v5.2H8.7V11c0-4 1.1-7 3.3-9z"/><path d="M4.5 21.5h15M7 21.5V18h10v3.5"/>`,
  townhall: `<path d="M2.5 9L12 3.8 21.5 9z"/><path d="M5 9v9.5M9.7 9v9.5M14.3 9v9.5M19 9v9.5"/><path d="M2.5 20.5h19"/>`,
  reinforce: `<path d="M4 16a8 8 0 0 1 16 0z"/><path d="M2.5 16h19"/><path d="M15.5 5.5h5M18 3v5"/>`,
  shield_block: `<path d="M12 2.8l8 3.1v6.2c0 5-3.5 8.1-8 9.1-4.5-1-8-4.1-8-9.1V5.9z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>`,
};
// dice modifiers reported by the engine → icon
export const MOD_ICON = { Commander: 'commander', 'Loaded Dice': 'loaded_dice', Fortress: 'iron_curtain', Bunker: 'bunker', 'Town Hall': 'townhall', 'Dug In': 'sandbags' };

let uid = 0;
export function badge(id, color = '#3fc4ff', size = 48, { passive = false, glyph } = {}) {
  const g = GLYPHS[glyph || id] || GLYPHS.commander; const n = ++uid;
  const frame = passive
    ? `<circle cx="24" cy="24" r="21" fill="url(#bg${n})" stroke="${color}" stroke-width="2"/><circle cx="24" cy="24" r="17.5" fill="none" stroke="${color}" stroke-opacity=".35"/>`
    : `<polygon points="24,2 43,13 43,35 24,46 5,35 5,13" fill="url(#bg${n})" stroke="${color}" stroke-width="2"/><polygon points="24,6.5 39,15.2 39,32.8 24,41.5 9,32.8 9,15.2" fill="none" stroke="${color}" stroke-opacity=".35"/>`;
  return `<svg class="ico" viewBox="0 0 48 48" width="${size}" height="${size}" style="--ic:${color}"><defs><radialGradient id="bg${n}" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="${color}" stop-opacity=".75"/><stop offset=".55" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="#020a14" stop-opacity=".95"/></radialGradient></defs>${frame}<g transform="translate(12 12)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="gly">${g}</g></svg>`;
}
