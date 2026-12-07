const fs = require('node:fs');
const path = require('node:path');
const out = [];
for (const name of ['@deepseek-ai/dsh-workspace', '@deepseek-ai/dsh-util-workspace-path', '@deepseek-ai/dsh-storage-domain']) {
  try {
    out.push(name + '\t' + path.dirname(require.resolve(name + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] })));
  } catch (e) {
    out.push(name + '\t' + e.message);
  }
}
fs.writeFileSync(path.join(__dirname, 'resolved.txt'), out.join('\n'));
