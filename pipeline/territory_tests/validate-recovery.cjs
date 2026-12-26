const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const validator = require('gltf-validator');

async function check(folder) {
  for (const name of fs.readdirSync(folder, { recursive: true }).filter((file) => file.endsWith('.glb'))) {
    const { issues } = await validator.validateBytes(fs.readFileSync(path.join(folder, name)));
    console.log(name, issues.numErrors, 'errors', issues.numWarnings, 'warnings');
    assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages.slice(0, 5)));
  }
}

check(process.argv[2]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
