// Builds a static copy of the game that runs without the Node server (for GitHub Pages or any web host).
//   node tools/build-static.mjs [outDir]        (default: ./_site)
// Local play, all maps, CPUs and saves (in the browser) work. Online battles and shared stats work when
// cloud.json points at the Cloudflare Worker (see Deploy Online.command). The Command Center needs the real server.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.resolve(process.argv[2] || path.join(root, '_site'));
const data = path.join(root, 'data');
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
fs.mkdirSync(path.join(out, 'data', 'maps'), { recursive: true });
for (const f of ['avatars.json', 'powerups.json', 'rules.json']) fs.copyFileSync(path.join(data, f), path.join(out, 'data', f));
if (fs.existsSync(path.join(data, 'uploads'))) fs.cpSync(path.join(data, 'uploads'), path.join(out, 'data', 'uploads'), { recursive: true });

// the same map list the server's /api/bootstrap gives (Charleston first)
const maps = [];
for (const f of fs.readdirSync(path.join(data, 'maps')).filter((x) => x.endsWith('.json'))) {
  const m = readJSON(path.join(data, 'maps', f));
  fs.copyFileSync(path.join(data, 'maps', f), path.join(out, 'data', 'maps', f));
  maps.push({ id: m.id, name: m.name, subtitle: m.subtitle || '', region: m.region || '', blurb: m.blurb || '', style: m.style || '', order: m.id === 'charleston' ? 0 : m.order ?? 99,
    districts: (m.districts || []).length, zones: (m.zones || []).length, bridges: (m.bridges || []).length });
}
maps.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
fs.writeFileSync(path.join(out, 'data', 'maps', 'index.json'), JSON.stringify(maps));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
// online battles + shared stats on Cloudflare, if Deploy Online.command has set them up
if (fs.existsSync(path.join(root, 'cloud.json'))) fs.copyFileSync(path.join(root, 'cloud.json'), path.join(out, 'data', 'cloud.json'));
console.log(`Static site: ${out} (${maps.length} maps${fs.existsSync(path.join(root, 'cloud.json')) ? ', online battles + shared stats via ' + JSON.parse(fs.readFileSync(path.join(root, 'cloud.json'))).api : ''})`);
