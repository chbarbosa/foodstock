const backendConfig = require('../../jest.config.cjs');

module.exports = {
  ...backendConfig,
  rootDir: '../..',
  testMatch: ['<rootDir>/test/restaurant/restaurant.postgres.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
