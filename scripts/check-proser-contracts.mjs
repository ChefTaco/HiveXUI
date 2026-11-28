// Verify the checksum-pinned Proser readiness contract without sibling source imports.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const contract = readFileSync(new URL('../contracts/proser-readiness.ts', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../contracts/proser-readiness.provenance.json', import.meta.url), 'utf8'));
if (manifest.schema !== 1 || manifest.product !== 'proser-readiness' || manifest.version !== 1 || manifest.repository !== 'https://github.com/HiveMagnus/proser' || !/^[a-f0-9]{40}$/u.test(manifest.revision) || manifest.source !== 'ProserFactory/src/api/readinessView.ts' || !/^[a-f0-9]{64}$/u.test(manifest.sourceSha256) || manifest.sha256 !== createHash('sha256').update(contract).digest('hex')) throw Error('Proser readiness contract drift');
if (/from\s+['"](?!zod['"])/u.test(contract.toString('utf8'))) throw Error('Proser contract imports a nonpublic implementation');
if (!/export const proserReadinessContractVersion = 1;/u.test(contract.toString('utf8'))) throw Error('Proser contract version drift');
console.log('Proser readiness contract verified.');
