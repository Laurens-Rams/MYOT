import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, join, resolve, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const errors = [];
const required = ['launcher.mjs', 'run.py', 'receiver.py', 'router_wifi.py', 'iphone_wifi.py', 'doctor.py', 'same_wifi_network.py', 'same_wifi_worker.py', 'app/airfield/same_wifi_network.py', 'app/airfield/same_wifi_packets.py',
  'platform_capture.py', 'guest_notice.py', 'guest_probe_mac.py',
  'cli/setup.mjs', 'preset.json', 'browser-preset.json', 'app/web/index.html',
  'app/web/app.js', 'app/web/edition.js', 'app/web/setup-guide.js', 'app/web/device-picker.js',
  'app/airfield/server.py', 'lab/wifi/mvp/stream.py', 'NOTICE.md'];
for (const file of required) {
  if (!existsSync(join(root, file))) errors.push(`Missing required file: ${file}`);
}
const files = [];
function walk(directory) {
  for (const item of readdirSync(directory, {withFileTypes: true})) {
    if (item.name.startsWith('.') || ['node_modules', '__pycache__', 'tests', 'audit'].includes(item.name)) continue;
    const path = join(directory, item.name);
    if (item.isSymbolicLink()) errors.push(`Unexpected symbolic link: ${relative(root, path)}`);
    else if (item.isDirectory()) walk(path);
    else files.push(path);
  }
}
walk(root);
for (const file of files) {
  if (file.endsWith('.json')) {
    try { JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) { errors.push(`${relative(root, file)}: ${error.message}`); }
  }
  if (!file.endsWith('.js') && !file.endsWith('.mjs')) continue;
  const source = readFileSync(file, 'utf8').split('\n').filter(line => !/^\s*(?:\*|\/\/)/.test(line)).join('\n');
  // Check literal relative module specifiers, including dynamic imports.
  const imports = /(?:^\s*(?:import|export)\s+(?:[^;\n]*?\sfrom\s*)?|\bimport\(\s*)["'](\.[^"']+)["']/gm;
  for (const [, specifier] of source.matchAll(imports)) {
    const target = resolve(dirname(file), specifier.split(/[?#]/)[0]);
    if (!target.startsWith(root + '/') || !existsSync(target)) {
      errors.push(`${relative(root, file)}: missing import ${specifier}`);
    }
  }
}
try {
  const marker = JSON.parse(readFileSync(join(root, 'release-marker.json'), 'utf8'));
  if (marker.edition !== 'shareable-browser') errors.push('Invalid sound distribution marker');
  const replacements = JSON.parse(readFileSync(join(root, 'asset-replacements.json'), 'utf8'));
  if (!Array.isArray(replacements) || !replacements.length) errors.push('Missing sound replacement manifest');
  for (const item of replacements) {
    if (!existsSync(join(root, 'app/web', item.file)) || item.replaced_recordings < 1) {
      errors.push(`Invalid sound replacement entry: ${item.file}`);
    }
  }
} catch (error) { errors.push(error.message); }
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  const bytes = files.reduce((total, file) => total + statSync(file).size, 0);
  console.log(`Package checked: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MiB.`);
}
