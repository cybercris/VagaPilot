import fs from 'node:fs';
import path from 'node:path';
import { buildChromeExtensionFiles } from '../src/core/urlUtils.ts';
import { createSampleSeniorFullStackResume } from '../src/core/sampleData.ts';

const targetOrigin = process.env.VAGAPILOT_ORIGIN || process.env.APP_URL || 'http://localhost:3000';
const outDir = path.resolve(process.cwd(), 'vagapilot-extension');

fs.mkdirSync(outDir, { recursive: true });

const sampleResume = createSampleSeniorFullStackResume();
const files = buildChromeExtensionFiles({
  appOrigin: targetOrigin,
  resumes: [sampleResume],
  activeResumeId: sampleResume.id,
});

for (const file of files) {
  fs.writeFileSync(path.join(outDir, file.filename), file.content, 'utf8');
}

console.log(`Exported ${files.length} Chrome Extension v2.1 files to ${outDir} (origin: ${targetOrigin})`);
