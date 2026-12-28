'use strict';

const fs = require('node:fs');
const path = require('node:path');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const storePath = path.join(dataDir, 'store.json');

if (fs.existsSync(storePath)) {
  fs.unlinkSync(storePath);
  console.log(`Deleted ${storePath}. Restart the server to recreate initial data.`);
} else {
  console.log(`No store found at ${storePath}.`);
}
