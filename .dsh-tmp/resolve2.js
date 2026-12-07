const fs = require('node:fs');
const path = require('node:path');
const out = [];
for (const name of ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-store']) {
  try {
    out.push(name + '\t' + path.dirname(require.resolve(name + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] })));
  } catch (e) {
    out.push(name + '\t' + e.message);
  }
}
fs.writeFileSync(path.join(__dirname, 'resolved2.txt'), out.join('\n'));
