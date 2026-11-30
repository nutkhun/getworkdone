// Replace live content with data/seed.json (the previous version is kept in History).
const store = require('../lib/store');
store.resetToSeed('cli');
console.log('Content reset to data/seed.json');
