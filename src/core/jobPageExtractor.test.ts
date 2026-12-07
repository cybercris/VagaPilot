import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJobPostingFromHtml, htmlToVerbatimJobText } from './jobPageExtractor';

test('htmlToVerbatimJobText preserves every bullet and strips scripts/nav cleanly', () => {
  const html = `
    <nav>Skip Navigation</nav>
    <script>console.log('ignored')</script>
    <h2>Requirements</h2>
    <ul>
      <li>Practical experience with C# and ASP.NET Core</li>
      <li>Experience with Azure Blob Storage &amp; Key Vault</li>
    </ul>
    <h2>Responsibilities</h2>
    <ul>
      <li>Build REST APIs and background jobs</li>
    </ul>
  `;
  const text = htmlToVerbatimJobText(html);
  assert.ok(!text.includes('Skip Navigation'));
  assert.ok(!text.includes('ignored'));
  assert.ok(text.includes('- Practical experience with C# and ASP.NET Core'));
  assert.ok(text.includes('- Experience with Azure Blob Storage & Key Vault'));
  assert.ok(text.includes('- Build REST APIs and background jobs'));
});

test('extractJobPostingFromHtml prefers full verbatim .markdown over truncated RemoteOK JSON-LD', () => {
  const fullBullets = Array.from({ length: 18 }, (_, i) => `* Requirement bullet number ${i + 1} with C#, ASP.NET Core, SQL Server, Azure, and Entity Framework Core`).join('\n\n');
  const html = `
    <html>
      <head>
        <title>Software Engineer at BHG Financial</title>
        <script type="application/ld+json">
          {
            "@context": "http://schema.org",
            "@type": "JobPosting",
            "title": "Software Engineer",
            "hiringOrganization": { "name": "BHG Financial" },
            "jobLocationType": "TELECOMMUTE",
            "jobLocation": { "address": { "addressRegion": "Florida", "addressCountry": "US" } },
            "description": "Short truncated intro only."
          }
        </script>
      </head>
      <body>
        <div class="markdown">
          <p>BHG Financial is seeking a Full-Stack Software Engineer.</p>
          <p>Requirements:</p>
          <p>${fullBullets}</p>
        </div>
      </body>
    </html>
  `;

  const extracted = extractJobPostingFromHtml(
    html,
    'https://remoteok.com/remote-jobs/remote-software-engineer-bhg-financial-1138680'
  );
  assert.ok(extracted);
  assert.equal(extracted.title, 'Software Engineer');
  assert.equal(extracted.company, 'BHG Financial');
  assert.equal(extracted.sourceMethod, 'html_verbatim');
  assert.ok(extracted.location.includes('Remote'));
  assert.ok(extracted.location.includes('Florida'));
  assert.ok(extracted.description.includes('Requirement bullet number 18'));
  assert.ok(extracted.description.includes('Entity Framework Core'));
});
