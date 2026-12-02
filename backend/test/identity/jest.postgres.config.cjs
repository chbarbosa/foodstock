const backend = require('../../jest.config.cjs');

module.exports = {
  ...backend,
  rootDir: '../..',
  testMatch: ['<rootDir>/test/identity/identity.postgres.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
