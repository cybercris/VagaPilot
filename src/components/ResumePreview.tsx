import React from 'react';
import type { ResumeProfile, ResumeTemplate } from '../core/types';

interface ResumePreviewProps {
  resume: ResumeProfile;
  template?: ResumeTemplate;
  forPrint?: boolean;
}

export function ResumePreview({ resume, template, forPrint = false }: ResumePreviewProps) {
  const activeTemplate = template ?? resume.template;
  const contactItems = [
    resume.basics.location,
    resume.basics.email,
    resume.basics.phone,
    resume.basics.linkedin,
    resume.basics.github,
    resume.basics.portfolio,
  ].filter(Boolean);

  if (activeTemplate === 'simple') {
    return (
      <article
        className={`bg-white text-zinc-900 ${
          forPrint ? 'p-0' : 'p-8 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs'
        } font-sans text-[12.5px] leading-relaxed space-y-4`}
      >
        <header className="text-center border-b border-zinc-300 pb-3">
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">
            {resume.basics.fullName || 'Candidate Name'}
          </h1>
          {resume.basics.headline && (
            <p className="text-xs text-zinc-700 mt-0.5">{resume.basics.headline}</p>
          )}
          <p className="text-[11px] text-zinc-600 mt-1.5 flex flex-wrap justify-center gap-x-2 gap-y-0.5">
            {contactItems.map((c, idx) => (
              <React.Fragment key={`${c}-${idx}`}>
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{c}</span>
              </React.Fragment>
            ))}
          </p>
        </header>

        {resume.summary && (
          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-0.5 mb-1.5">
              Summary
            </h2>
            <p className="text-zinc-800">{resume.summary}</p>
          </section>
        )}

        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-0.5 mb-2">
            Experience
          </h2>
          <div className="space-y-3">
            {resume.experiences.map((exp) => (
              <div key={exp.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-bold text-zinc-950">
                    {exp.role} — <span className="font-semibold text-zinc-700">{exp.company}</span>
                  </h3>
                  <span className="text-[11px] text-zinc-600 whitespace-nowrap font-mono tabular-nums">
                    {exp.startDate} – {exp.current ? 'Present' : exp.endDate}
                  </span>
                </div>
                {exp.location && <p className="text-[11px] text-zinc-500">{exp.location}</p>}
                <ul className="list-disc pl-4 mt-1 space-y-0.5 text-zinc-800">
                  {exp.bullets.filter(Boolean).map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {resume.skills.length > 0 && (
          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-0.5 mb-1.5">
              Skills
            </h2>
            <p className="text-zinc-800">{resume.skills.join(', ')}</p>
          </section>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {resume.education.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-0.5 mb-1.5">
                Education
              </h2>
              <div className="space-y-1.5">
                {resume.education.map((edu) => (
                  <div key={edu.id}>
                    <p className="font-semibold text-zinc-950">{edu.institution}</p>
                    <p className="text-[11px] text-zinc-700">
                      {edu.degree} in {edu.field} ({edu.startDate} – {edu.endDate})
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
          {resume.languages.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-0.5 mb-1.5">
                Languages
              </h2>
              <ul className="space-y-0.5 text-zinc-800">
                {resume.languages.map((lang) => (
                  <li key={lang.id}>
                    <span className="font-semibold">{lang.name}:</span> {lang.proficiency}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </article>
    );
  }

  if (activeTemplate === 'technical') {
    return (
      <article
        className={`bg-white text-zinc-900 ${
          forPrint ? 'p-0' : 'p-8 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs'
        } font-sans text-[12px] leading-relaxed space-y-4`}
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-zinc-900 pb-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-zinc-950">
              {resume.basics.fullName || 'Candidate Name'}
            </h1>
            <p className="font-mono text-[11px] text-emerald-700 font-medium mt-0.5">
              {resume.basics.headline}
            </p>
          </div>
          <div className="text-right font-mono text-[10.5px] text-zinc-600 space-y-0.5">
            {resume.basics.email && <p>{resume.basics.email}</p>}
            {resume.basics.phone && <p>{resume.basics.phone}</p>}
            {resume.basics.location && <p>{resume.basics.location}</p>}
            {resume.basics.github && <p>{resume.basics.github}</p>}
            {resume.basics.linkedin && <p>{resume.basics.linkedin}</p>}
          </div>
        </header>

        {resume.skills.length > 0 && (
          <section className="bg-zinc-50 border border-zinc-200 rounded p-3">
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-900 mb-1">
              Technical Stack
            </h2>
            <p className="font-mono text-[11px] text-zinc-800 leading-relaxed">
              {resume.skills.join(' · ')}
            </p>
          </section>
        )}

        {resume.summary && (
          <section>
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-900 mb-1">
              Engineering Profile
            </h2>
            <p className="text-zinc-800">{resume.summary}</p>
          </section>
        )}

        <section>
          <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-900 mb-2">
            Work Experience
          </h2>
          <div className="space-y-3.5">
            {resume.experiences.map((exp) => (
              <div key={exp.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-bold text-zinc-950 text-[13px]">
                    {exp.role} <span className="text-emerald-700">@ {exp.company}</span>
                  </h3>
                  <span className="font-mono text-[10.5px] text-zinc-600 tabular-nums whitespace-nowrap">
                    {exp.startDate} – {exp.current ? 'Present' : exp.endDate}
                  </span>
                </div>
                <p className="font-mono text-[10.5px] text-zinc-500">{exp.location}</p>
                <ul className="list-disc pl-4 mt-1.5 space-y-1 text-zinc-800">
                  {exp.bullets.filter(Boolean).map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-200">
          {resume.education.length > 0 && (
            <section>
              <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-900 mb-1">
                Education
              </h2>
              {resume.education.map((edu) => (
                <div key={edu.id} className="mb-1">
                  <p className="font-semibold text-zinc-950">{edu.institution}</p>
                  <p className="text-[11px] text-zinc-600">
                    {edu.degree} {edu.field} · {edu.startDate}–{edu.endDate}
                  </p>
                </div>
              ))}
            </section>
          )}
          {resume.languages.length > 0 && (
            <section>
              <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-900 mb-1">
                Languages
              </h2>
              <div className="space-y-0.5 text-zinc-700">
                {resume.languages.map((l) => (
                  <p key={l.id}>
                    <span className="font-semibold text-zinc-900">{l.name}</span> — {l.proficiency}
                  </p>
                ))}
              </div>
            </section>
          )}
        </div>
      </article>
    );
  }

  // Modern ATS-friendly template (default)
  return (
    <article
      className={`bg-white text-zinc-900 ${
        forPrint ? 'p-0' : 'p-8 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs'
      } font-sans text-[12.5px] leading-relaxed space-y-5`}
    >
      <header className="pb-4 border-b border-zinc-200">
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950">
          {resume.basics.fullName || 'Candidate Name'}
        </h1>
        {resume.basics.headline && (
          <p className="text-sm font-medium text-emerald-700 mt-0.5">{resume.basics.headline}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-zinc-600">
          {contactItems.map((c, idx) => (
            <React.Fragment key={`${c}-${idx}`}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <span>{c}</span>
            </React.Fragment>
          ))}
        </div>
      </header>

      {resume.summary && (
        <section>
          <h2 className="font-display text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1.5">
            Professional Summary
          </h2>
          <p className="text-zinc-800">{resume.summary}</p>
        </section>
      )}

      <section>
        <h2 className="font-display text-xs font-bold uppercase tracking-wider text-emerald-800 mb-2.5">
          Experience
        </h2>
        <div className="space-y-4">
          {resume.experiences.map((exp) => (
            <div key={exp.id}>
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h3 className="font-bold text-zinc-950 text-[13.5px]">{exp.role}</h3>
                  <p className="text-xs font-medium text-zinc-600">
                    {exp.company} {exp.location ? `· ${exp.location}` : ''}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums whitespace-nowrap">
                  {exp.startDate} – {exp.current ? 'Present' : exp.endDate}
                </span>
              </div>
              <ul className="list-disc pl-4 mt-1.5 space-y-1 text-zinc-800">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {resume.skills.length > 0 && (
        <section>
          <h2 className="font-display text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1.5">
            Core Skills
          </h2>
          <p className="text-zinc-800">{resume.skills.join(' · ')}</p>
        </section>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-zinc-200">
        {resume.education.length > 0 && (
          <section>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1.5">
              Education
            </h2>
            {resume.education.map((edu) => (
              <div key={edu.id} className="mb-1.5">
                <p className="font-semibold text-zinc-950">{edu.institution}</p>
                <p className="text-xs text-zinc-600">
                  {edu.degree} in {edu.field} · {edu.startDate} – {edu.endDate}
                </p>
              </div>
            ))}
          </section>
        )}
        {resume.languages.length > 0 && (
          <section>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1.5">
              Languages
            </h2>
            <ul className="space-y-0.5 text-zinc-800">
              {resume.languages.map((lang) => (
                <li key={lang.id}>
                  <span className="font-semibold">{lang.name}</span> — {lang.proficiency}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}
