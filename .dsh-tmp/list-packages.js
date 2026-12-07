const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DSH_INSTALL_DIR;
const dir = path.join(root, '..', '..', '@deepseek-ai');
const out = [];
for (const name of fs.readdirSync(dir).slice(0, 300)) {
  const p = path.join(dir, name, 'package.json');
  try {
    const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
    out.push({ name, version: pkg.version || '', description: pkg.description || '' });
  } catch {
    out.push({ name, version: '?' });
  }
}
fs.writeFileSync(path.join(__dirname, 'packages.json'), JSON.stringify(out, null, 2));
