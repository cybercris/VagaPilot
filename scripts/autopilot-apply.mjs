/**
 * Personal CLI Autopilot Job Hunter & Dry-Run / Auto-Apply Runner.
 * Usage:
 *   npm run autopilot                  -> Harvests live Brazil + Intl dev jobs & runs dry-run fill on Top 3
 *   npm run autopilot -- --market=International --limit=5 --submit=false
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.VAGAPILOT_URL || 'http://127.0.0.1:3000';
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);

const query = args.query || 'Senior Full-Stack React TypeScript Node';
const market = args.market || 'Both';
const limit = Number(args.limit || 3);
const mode = args.submit === 'true' ? 'auto_submit' : 'dry_run';

const resumePath = path.resolve(process.cwd(), 'data', 'active-resume.json');
let resume;
if (fs.existsSync(resumePath)) {
  resume = JSON.parse(fs.readFileSync(resumePath, 'utf8'));
} else {
  resume = {
    id: 'cli-resume',
    label: 'Cristiano_Soares_ENG.pdf',
    sourcePdfName: 'Cristiano_Soares_ENG.pdf',
    language: 'en',
    template: 'technical',
    updatedAt: new Date().toISOString(),
    basics: {
      fullName: 'Cristiano Soares',
      headline: 'Senior Full-Stack Engineer (React, TypeScript, Node.js, AWS)',
      email: process.env.CANDIDATE_EMAIL || 'cristiano.soares.qa@example.com',
      phone: process.env.CANDIDATE_PHONE || '+55 81 99999-0000',
      location: 'Recife, PE, Brazil',
      linkedin: 'https://www.linkedin.com/in/cybercris/',
      github: 'https://github.com/cybercris',
      portfolio: 'https://github.com/cybercris',
    },
    summary: 'Senior Full-Stack Engineer with 5+ years in React, TypeScript, Next.js, Node.js, GraphQL, Micro-Frontends, and AWS.',
    skills: ['TypeScript', 'React', 'Next.js', 'Node.js', 'GraphQL', 'REST APIs', 'AWS', 'PostgreSQL', 'Docker', 'CI/CD', 'Jest'],
    experiences: [],
    education: [],
    languages: [{ id: 'l1', name: 'English', proficiency: 'Fluent / C1' }],
  };
}

async function main() {
  console.log(`\n[VagaPilot Autopilot] Buscando vagas reais (${market}) para "${query}"...`);
  const harvestRes = await fetch(`${BASE_URL}/api/jobs/harvest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      resume,
      query,
      market,
      workMode: 'Remote',
      onlyBrazilEligible: true,
      blockHighRiskScams: true,
      limit: 20,
    }),
  });
  if (!harvestRes.ok) {
    throw new Error(`Harvest failed (${harvestRes.status}): ${await harvestRes.text()}`);
  }
  const harvested = await harvestRes.json();
  console.log(`   -> ${harvested.searchNote}`);

  const directAtsJobs = (harvested.jobs || [])
    .filter((j) => ['Greenhouse', 'Ashby', 'Lever'].includes(j.atsType) || /workable\.com|breezy\.hr|recruitee\.com/i.test(j.url))
    .slice(0, limit);

  if (directAtsJobs.length === 0) {
    console.log('Nenhuma vaga direta ATS encontrada para esta consulta.');
    return;
  }

  console.log(`\n[VagaPilot Autopilot] Iniciando modo "${mode}" em ${directAtsJobs.length} vaga(s) verificada(s):`);
  for (const j of directAtsJobs) {
    console.log(`   - ${j.title} @ ${j.company} (${j.atsType} | Match ~${j.matchEstimate}% | Confiança ${j.trustScore}/100)`);
  }

  const startRes = await fetch(`${BASE_URL}/api/autopilot/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jobs: directAtsJobs,
      resume,
      settings: {
        contractType: 'Both',
        salaryBrlMonthly: '',
        salaryUsdYearly: '',
        noticePeriod: '2 weeks',
        workAuthorization: 'Remote contractor / Brazil',
        defaultLanguages: 'Portuguese (Native), English (Fluent)',
        lgpdAutoRedact: false,
      },
      mode,
      maxPerDay: 10,
    }),
  });
  if (!startRes.ok) {
    throw new Error(`Autopilot start failed: ${await startRes.text()}`);
  }

  // Poll until finished
  let status;
  do {
    await new Promise((r) => setTimeout(r, 2000));
    const stRes = await fetch(`${BASE_URL}/api/autopilot/status`);
    status = await stRes.json();
    console.log(`   Progresso: ${status.completed}/${status.total} ${status.currentJobLabel ? `(${status.currentJobLabel})` : ''}`);
  } while (status.running);

  console.log('\n[VagaPilot Autopilot] Resumo Final:');
  for (const r of status.results || []) {
    console.log(`   [${r.status.toUpperCase()}] ${r.title} @ ${r.company} -> ${r.fieldsFilled}/${r.fieldsDetected} campos | ${r.message}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
