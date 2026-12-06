/**
 * [114] A Vitest reporter that writes each unit test file's run time, in seconds, for
 * `node scripts/test-shards.mjs record unit <file>`: the whole time a worker spends on the file (prepare, import,
 * set-up, hooks and tests). Vitest's JSON report leaves out the import and the hooks, where each file migrates its
 * PGlite database.
 *
 *   npx vitest run --reporter=default --reporter=./scripts/unit-durations-reporter.mjs --outputFile=<file>
 */
import {writeFileSync} from 'node:fs';
import {relative} from 'node:path';

export default class UnitDurationsReporter {
  onInit(vitest) {
    this.root = vitest.config.root;
    this.outputFile = vitest.config.outputFile;
  }

  onTestRunEnd(testModules) {
    const seconds = testModules.map((module) => {
      const time = module.diagnostic();
      const total = time.prepareDuration + time.collectDuration + time.setupDuration + time.duration;
      return [relative(this.root, module.moduleId), total / 1000];
    });
    writeFileSync(this.outputFile, `${JSON.stringify(Object.fromEntries(seconds), null, 2)}\n`);
  }
}
