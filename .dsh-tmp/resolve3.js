const fs = require('node:fs');
const path = require('node:path');
const out = [];
for (const name of ['@deepseek-ai/schemastery']) {
  try {
    const dir = path.dirname(require.resolve(name + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] }))
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    out.push(`${name}\t${dir}\t${pkg.version}`)
  } catch (e) {
    out.push(`${name}\t${e.message}`)
  }
}
fs.writeFileSync(path.join(__dirname, 'resolved3.txt'), out.join('\n'));
