/**
 * A jest environment whose clock is in Lagos (UTC+1, no summer time): `@jest-environment ./tests/lagosTime.js`.
 *
 * A spec cannot set its own time zone. `process.env` inside a spec is jest's copy, so `process.env.TZ = …` there changes
 * nothing. An environment runs outside the sandbox, where the setting is real; it is put back when the spec file ends.
 */
const { TestEnvironment } = require('jest-environment-node');

const before = process.env.TZ;

module.exports = class LagosTime extends TestEnvironment {
  constructor(config, context) {
    process.env.TZ = 'Africa/Lagos';
    super(config, context);
  }

  async teardown() {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
    await super.teardown();
  }
};
