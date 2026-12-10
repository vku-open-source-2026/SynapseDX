// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [command, ...options] = process.argv.slice(2);
if (!['validate', 'plan', 'apply'].includes(command)) {
  console.error('Usage: node scripts/platform-as-code.mjs validate|plan|apply');
  process.exit(2);
}

const manifest = fileURLToPath(new URL('../infra/platform/synapsedx.json', import.meta.url));
const cli = process.env.SYNAPSEONE_CLI || 'synapseone';
const result = spawnSync(cli, ['pac', command, ...options, '--file', manifest], { stdio: 'inherit' });
if (result.error) {
  console.error(`Could not start ${cli}: ${result.error.message}. Set SYNAPSEONE_CLI to a SynapseOne CLI with pac support.`);
}
process.exitCode = result.status ?? 1;
