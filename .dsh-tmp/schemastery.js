const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
try {
  const mod = req('@deepseek-ai/schemastery');
  fs.writeFileSync(path.join(__dirname, 'schemastery.txt'), JSON.stringify({
    keys: Object.keys(mod).slice(0, 20),
    hasDefault: typeof mod.default,
    defaultKeys: mod.default ? Object.keys(mod.default).slice(0, 20) : null,
    type: typeof mod,
  }, null, 2));
} catch (e) {
  fs.writeFileSync(path.join(__dirname, 'schemastery.txt'), String(e));
}
