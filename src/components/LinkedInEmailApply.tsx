import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Layers,
  Link2,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  HonestTailoredResumeResult,
  JobLanguage,
  JobPosting,
  LinkedInEmailApplicationDraft,
  ResumeProfile,
  UserSettings,
} from '../core/types';
import {
  analyzeLinkedInPostForEmail,
  generateHonestTailoredResume,
  type GeminiClientOptions,
} from '../core/geminiService';
import {
  isValidEmailAddress,
  sendGmailMessage,
} from '../core/gmailService';
import {
  buildAttachmentFromResume,
  generateResumePdf,
} from '../core/resumePdfGenerator';
import { evaluateJobTrust } from '../core/scamDetector';

const SAMPLE_LINKEDIN_POST_PT = `🚀 Estamos contratando: Desenvolvedor Front-End Sênior (100% Remoto | CLT ou PJ) na Getronics!

Procuramos alguém com sólida experiência em React, TypeScript, Next.js, arquitetura de micro-frontends, testes automatizados e integração com APIs REST/GraphQL. Conhecimento em acessibilidade, performance web e trabalho próximo a times de produto e backend será um diferencial.

Interessados, enviar currículo atualizado com pretensão salarial para:
📧 denise.martins@getronics.com
Assunto: Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto

Atenciosamente,
Denise Martins — Tech Recruiter @ Getronics`;

import { getUiCopy, type AppLocale } from '../core/i18n';
import { analyzePostSignals } from '../core/postSignals';
import { PostSignalsNote } from './PostSignalsNote';

interface LinkedInEmailApplyProps {
  resumes?: ResumeProfile[];
  activeResume: ResumeProfile;
  settings: UserSettings;
  locale?: AppLocale;
  geminiOptions: GeminiClientOptions;
  user: User | null;
  gmailAccessToken: string | null;
  gmailConnecting: boolean;
  initialPostUrl?: string;
  initialPostText?: string;
  onConnectGmail: () => Promise<string | null>;
  onClearGmailToken: () => void;
  onSaveTailoredResume: (resume: ResumeProfile) => void;
  onOpenFormInCopilot: (job: JobPosting) => void;
  onRecordSentApplication: (params: {
    jobTitle: string;
    company: string;
    location: string;
    salary: string;
    language: JobLanguage;
    postUrl?: string;
    description: string;
    recruiterEmail: string;
    emailSubject: string;
    usedTailoredCv: boolean;
    gmailMessageId: string;
  }) => void;
}

type InputMode = 'url' | 'text';
type AttachmentMode = 'active' | 'tailored' | 'custom';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function isResumePt(r: ResumeProfile): boolean {
  const lang = String(r.language || '').toLowerCase();
  const name = `${r.sourcePdfName || ''} ${r.label || ''}`.toLowerCase();
  if (lang.startsWith('pt')) return true;
  if (lang.startsWith('en')) return false;
  return /\b(pt|ptbr|pt-br|portugu[eê]s)\b/i.test(name);
}

function pickBestResumeForLanguage(
  resumes: ResumeProfile[],
  fallback: ResumeProfile,
  targetLang: JobLanguage
): ResumeProfile {
  const wantPt = targetLang === 'pt-BR';
  const pool = resumes.length > 0 ? resumes : [fallback];
  const exactWithOriginal = pool.find((r) => isResumePt(r) === wantPt && Boolean(r.rawPdfBase64));
  if (exactWithOriginal) return exactWithOriginal;
  const exactAny = pool.find((r) => isResumePt(r) === wantPt);
  if (exactAny) return exactAny;
  return fallback;
}

export function LinkedInEmailApply({
  resumes = [],
  activeResume,
  settings,
  locale = 'pt-BR',
  geminiOptions,
  user,
  gmailAccessToken,
  gmailConnecting,
  initialPostUrl,
  initialPostText,
  onConnectGmail,
  onClearGmailToken,
  onSaveTailoredResume,
  onOpenFormInCopilot,
  onRecordSentApplication,
}: LinkedInEmailApplyProps) {
  const copy = getUiCopy(locale);
  const isPt = locale === 'pt-BR';
  // Default to "Paste Post Text" since LinkedIn usually requires sign-in for URL scraping
  const [inputMode, setInputMode] = useState<InputMode>(
    initialPostUrl && !initialPostText ? 'url' : 'text'
  );
  const [postUrl, setPostUrl] = useState<string>(initialPostUrl || '');
  const [postText, setPostText] = useState<string>(initialPostText || '');
  const postSignals = useMemo(() => (postText.trim().length >= 30 ? analyzePostSignals(postText) : null), [postText]);

  React.useEffect(() => {
    if (initialPostUrl) setPostUrl(initialPostUrl);
    if (initialPostText) {
      setPostText(initialPostText);
      setInputMode('text');
    }
  }, [initialPostUrl, initialPostText]);
  const [languageOverride, setLanguageOverride] = useState<'auto' | 'pt-BR' | 'en'>('auto');
  const [includeSalary, setIncludeSalary] = useState<boolean>(true);

  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [draft, setDraft] = useState<LinkedInEmailApplicationDraft | null>(null);

  // Editable email fields
  const [toEmail, setToEmail] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [body, setBody] = useState<string>('');

  // Honest CV tailoring state
  const [tailoring, setTailoring] = useState<boolean>(false);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [tailoredResult, setTailoredResult] = useState<HonestTailoredResumeResult | null>(null);
  const [attachmentMode, setAttachmentMode] = useState<AttachmentMode>('active');
  const [selectedResumeId, setSelectedResumeId] = useState<string>(activeResume.id);
  const [preferOriginalPdf, setPreferOriginalPdf] = useState<boolean>(true);
  const [attachDualLanguages, setAttachDualLanguages] = useState<boolean>(false);
  const [showInlinePdfPreview, setShowInlinePdfPreview] = useState<boolean>(false);
  const [customPdf, setCustomPdf] = useState<{
    filename: string;
    base64: string;
    byteLength: number;
    blob: Blob;
    isOriginalUploadedPdf?: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const availableResumes = useMemo(
    () => (resumes.length > 0 ? resumes : [activeResume]),
    [resumes, activeResume]
  );

  // Auto-align selected CV language whenever a new LinkedIn post draft is analyzed (PT-BR -> PT-BR CV, EN -> EN CV)
  const detectedPostLanguage: JobLanguage = useMemo(() => {
    if (draft?.language) return draft.language;
    if (languageOverride !== 'auto') return languageOverride;
    const ptHits = (postText.match(/\b(vaga|curr[íi]culo|experi[êe]ncia|remoto|enviar|pretens[ãa]o|s[êe]nior|desenvolvedor)\b/gi) || []).length;
    return ptHits >= 2 ? 'pt-BR' : 'en';
  }, [draft?.language, languageOverride, postText]);

  React.useEffect(() => {
    const best = pickBestResumeForLanguage(availableResumes, activeResume, detectedPostLanguage);
    setSelectedResumeId(best.id);
  }, [availableResumes, activeResume, detectedPostLanguage]);

  const selectedResume = useMemo(
    () => availableResumes.find((r) => r.id === selectedResumeId) || activeResume,
    [availableResumes, selectedResumeId, activeResume]
  );

  const secondaryLanguageResume = useMemo(() => {
    const primaryIsPt = isResumePt(selectedResume);
    return availableResumes.find((r) => r.id !== selectedResume.id && isResumePt(r) !== primaryIsPt) || null;
  }, [availableResumes, selectedResume]);

  const languageMismatchResume = useMemo(() => {
    const wantPt = detectedPostLanguage === 'pt-BR';
    if (isResumePt(selectedResume) === wantPt) return null;
    return availableResumes.find((r) => isResumePt(r) === wantPt) || null;
  }, [availableResumes, detectedPostLanguage, selectedResume]);

  const hasLanguageMismatch = useMemo(() => {
    if (attachmentMode === 'custom') return false;
    const wantPt = detectedPostLanguage === 'pt-BR';
    return isResumePt(selectedResume) !== wantPt;
  }, [attachmentMode, detectedPostLanguage, selectedResume]);

  // Gmail send & mandatory confirmation modal state
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copiedBundle, setCopiedBundle] = useState<boolean>(false);
  const [sentInfo, setSentInfo] = useState<{
    messageId: string;
    to: string;
    subject: string;
    attachmentName: string;
    sentAt: string;
  } | null>(null);

  // Batch Email Queue state (paste multiple recruiter posts separated by --- or enqueue drafts)
  interface QueuedEmailItem {
    id: string;
    jobTitle: string;
    company: string;
    to: string;
    subject: string;
    body: string;
    language: JobLanguage;
    trustScore: number;
    trustVerdict: 'verified' | 'caution' | 'high_risk';
    redFlags: string[];
    status: 'ready' | 'sending' | 'sent' | 'blocked_scam' | 'error';
    statusMsg?: string;
  }
  const [emailQueue, setEmailQueue] = useState<QueuedEmailItem[]>([]);
  const [batchRawInput, setBatchRawInput] = useState<string>('');
  const [batchParsing, setBatchParsing] = useState<boolean>(false);
  const [batchSending, setBatchSending] = useState<boolean>(false);

  const emailTrust = useMemo(() => {
    if (!toEmail.trim() && !postText.trim()) return null;
    return evaluateJobTrust({
      title: draft?.jobTitle,
      company: draft?.company,
      recruiterEmail: toEmail.trim(),
      description: postText || draft?.extractedJobDescription || '',
    });
  }, [toEmail, postText, draft]);

  // Generate/resolve primary PDF bytes (preferring original uploaded PDF layout + clean filename!)
  const activePdfAttachment = useMemo(() => {
    if (attachmentMode === 'custom' && customPdf) {
      return customPdf;
    }
    if (attachmentMode === 'tailored' && tailoredResult) {
      return generateResumePdf(tailoredResult.tailoredResume, undefined, { tailored: true });
    }
    return buildAttachmentFromResume(selectedResume, { preferOriginalPdf });
  }, [attachmentMode, customPdf, tailoredResult, selectedResume, preferOriginalPdf]);

  const secondaryPdfAttachment = useMemo(() => {
    if (!attachDualLanguages || !secondaryLanguageResume || attachmentMode === 'custom') return null;
    return buildAttachmentFromResume(secondaryLanguageResume, { preferOriginalPdf });
  }, [attachDualLanguages, secondaryLanguageResume, attachmentMode, preferOriginalPdf]);

  const allAttachmentsToSend = useMemo(
    () =>
      secondaryPdfAttachment
        ? [activePdfAttachment, secondaryPdfAttachment]
        : [activePdfAttachment],
    [activePdfAttachment, secondaryPdfAttachment]
  );

  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  React.useEffect(() => {
    const url = URL.createObjectURL(activePdfAttachment.blob);
    setPdfPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [activePdfAttachment]);

  const handleCopyEmailAndDownloadPdf = async () => {
    const clip = `Para: ${toEmail}\nAssunto: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(clip);
    } catch {
      // Clipboard optional
    }
    const url = URL.createObjectURL(activePdfAttachment.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activePdfAttachment.filename;
    a.click();
    URL.revokeObjectURL(url);
    setCopiedBundle(true);
    window.setTimeout(() => setCopiedBundle(false), 2600);
  };

  const handleAddCurrentToBatchQueue = () => {
    if (!recipientValid || !subject.trim() || !body.trim()) return;
    const trust = evaluateJobTrust({
      title: draft?.jobTitle,
      company: draft?.company,
      recruiterEmail: toEmail.trim(),
      description: postText || draft?.extractedJobDescription || '',
    });
    const item: QueuedEmailItem = {
      id: `eq-${Date.now()}`,
      jobTitle: draft?.jobTitle || subject.trim().slice(0, 60),
      company: draft?.company || toEmail.split('@')[1] || 'Empresa',
      to: toEmail.trim(),
      subject: subject.trim(),
      body: body.trim(),
      language: draft?.language || (isPt ? 'pt-BR' : 'en'),
      trustScore: trust.trustScore,
      trustVerdict: trust.verdict,
      redFlags: trust.redFlags,
      status: trust.verdict === 'high_risk' ? 'blocked_scam' : 'ready',
      statusMsg: trust.verdict === 'high_risk' ? trust.redFlags[0] : undefined,
    };
    setEmailQueue((prev) => {
      if (prev.some((q) => q.to.toLowerCase() === item.to.toLowerCase() && q.subject === item.subject)) {
        return prev;
      }
      return [...prev, item];
    });
  };

  const handleParseBatchPosts = async () => {
    const chunks = batchRawInput
      .split(/\n\s*---+\s*\n/)
      .map((c) => c.trim())
      .filter((c) => c.length >= 25)
      .slice(0, 10);
    if (chunks.length === 0) return;
    setBatchParsing(true);
    try {
      for (const chunk of chunks) {
        // 0ms Offline Anti-Scam Shield BEFORE calling Gemini (protects user instantaneously even during 503!)
        const rawEmailHit = chunk.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] || '';
        const preTrust = evaluateJobTrust({
          recruiterEmail: rawEmailHit || undefined,
          description: chunk,
        });
        if (preTrust.verdict === 'high_risk') {
          setEmailQueue((prev) => [
            ...prev,
            {
              id: `eq-scam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              jobTitle: chunk.split('\n')[0]?.slice(0, 60) || 'Vaga Suspeita',
              company: rawEmailHit ? rawEmailHit.split('@')[1] || 'Suspeito' : 'Suspeito',
              to: rawEmailHit || 'scam-blocked@invalid',
              subject: '[BLOQUEADO PELO ESCUDO ANTI-SCAM]',
              body: '',
              language: isPt ? 'pt-BR' : 'en',
              trustScore: preTrust.trustScore,
              trustVerdict: 'high_risk',
              redFlags: preTrust.redFlags,
              status: 'blocked_scam',
              statusMsg: preTrust.redFlags[0] || 'Alto risco de golpe detectado offline (0ms).',
            },
          ]);
          continue;
        }
        try {
          const parsed = await analyzeLinkedInPostForEmail(
            {
              postText: chunk,
              resume: activeResume,
              settings,
              languageOverride: 'auto',
              includeSalary: true,
            },
            geminiOptions
          );
          if (!parsed.recruiterEmail || !isValidEmailAddress(parsed.recruiterEmail)) continue;
          const trust = evaluateJobTrust({
            title: parsed.jobTitle,
            company: parsed.company,
            recruiterEmail: parsed.recruiterEmail,
            description: chunk,
          });
          setEmailQueue((prev) => {
            if (prev.some((q) => q.to.toLowerCase() === parsed.recruiterEmail.toLowerCase() && q.subject === parsed.emailSubject)) {
              return prev;
            }
            return [
              ...prev,
              {
                id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                jobTitle: parsed.jobTitle || 'Vaga',
                company: parsed.company || 'Empresa',
                to: parsed.recruiterEmail,
                subject: parsed.emailSubject || `Candidatura — ${parsed.jobTitle}`,
                body: parsed.emailBody || '',
                language: parsed.language || 'pt-BR',
                trustScore: trust.trustScore,
                trustVerdict: trust.verdict,
                redFlags: trust.redFlags,
                status: trust.verdict === 'high_risk' ? 'blocked_scam' : 'ready',
                statusMsg: trust.verdict === 'high_risk' ? trust.redFlags[0] : undefined,
              },
            ];
          });
        } catch {
          // Skip unparseable chunk
        }
      }
      setBatchRawInput('');
    } finally {
      setBatchParsing(false);
    }
  };

  const handleSendBatchQueueViaGmail = async () => {
    let token = gmailAccessToken;
    if (!token) {
      token = await onConnectGmail();
    }
    if (!token) return;
    setBatchSending(true);
    try {
      const readyItems = emailQueue.filter((q) => q.status === 'ready');
      for (let idx = 0; idx < readyItems.length; idx += 1) {
        const item = readyItems[idx];
        setEmailQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'sending', statusMsg: 'Enviando...' } : q))
        );
        try {
          const bestCv = pickBestResumeForLanguage(availableResumes, activeResume, item.language);
          const pdf = buildAttachmentFromResume(bestCv, { preferOriginalPdf });
          const sent = await sendGmailMessage(token, {
            to: item.to,
            subject: item.subject,
            body: item.body,
            pdfFilename: pdf.filename,
            pdfBase64: pdf.base64,
          });
          setEmailQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: 'sent', statusMsg: `Enviado (${new Date().toLocaleTimeString()})` }
                : q
            )
          );
          onRecordSentApplication({
            jobTitle: item.jobTitle,
            company: item.company,
            location: 'Remote / E-mail em lote',
            salary: 'Not specified',
            language: item.language,
            description: item.body,
            recruiterEmail: item.to,
            emailSubject: item.subject,
            usedTailoredCv: false,
            gmailMessageId: sent.id,
          });
          // Anti-spam 3.5s spacing between automated recruiter emails
          if (idx < readyItems.length - 1) {
            await new Promise((r) => setTimeout(r, 3500));
          }
        } catch (err) {
          setEmailQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: 'error', statusMsg: err instanceof Error ? err.message : 'Falha no envio' }
                : q
            )
          );
        }
      }
    } finally {
      setBatchSending(false);
    }
  };

  const handleLoadSample = () => {
    setInputMode('text');
    setPostUrl('https://www.linkedin.com/feed/update/urn:li:activity:7533192233488076800/');
    setPostText(SAMPLE_LINKEDIN_POST_PT);
    setAnalyzeError(null);
  };

  const handleAnalyzePost = async () => {
    setAnalyzing(true);
    setAnalyzeError(null);
    setSendError(null);
    setSentInfo(null);
    setTailorError(null);

    // 0ms Offline Anti-Scam Shield BEFORE calling Gemini (flags Telegram/upfront-fee/scam posts instantly!)
    if (postText.trim().length >= 15) {
      const rawEmailHit = postText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] || '';
      const preTrust = evaluateJobTrust({
        recruiterEmail: rawEmailHit || undefined,
        description: postText,
      });
      if (preTrust.verdict === 'high_risk') {
        setToEmail(rawEmailHit);
        setAnalyzeError(
          `🚨 Escudo Anti-Scam (0ms · Risco ${preTrust.trustScore}/100): envio bloqueado antes de chamar a IA. Sinais detectados: ${preTrust.redFlags.join(' • ')}`
        );
        setAnalyzing(false);
        return;
      }
    }

    try {
      const result = await analyzeLinkedInPostForEmail(
        {
          postUrl: postUrl.trim() || undefined,
          postText: inputMode === 'text' ? postText.trim() : postText.trim() || undefined,
          resume: activeResume,
          settings,
          languageOverride,
          includeSalary,
        },
        geminiOptions
      );

      setDraft(result);
      setToEmail(result.recruiterEmail || '');
      setSubject(result.emailSubject || '');
      setBody(result.emailBody || '');
      setTailoredResult(null);
      setAttachmentMode('active');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to analyze LinkedIn post.';
      setAnalyzeError(msg);
      if (msg.toLowerCase().includes('paste')) {
        setInputMode('text');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleTailorHonestly = async () => {
    const desc = draft?.extractedJobDescription || postText.trim();
    if (!desc || desc.length < 20) {
      setTailorError('Analyze a LinkedIn post first so we know which role to tailor for.');
      return;
    }
    setTailoring(true);
    setTailorError(null);
    try {
      const res = await generateHonestTailoredResume(
        {
          resume: activeResume,
          jobTitle: draft?.jobTitle || 'Target Role',
          company: draft?.company || 'Company',
          jobDescription: desc,
          language: draft?.language || (languageOverride === 'en' ? 'en' : 'pt-BR'),
        },
        geminiOptions
      );
      setTailoredResult(res);
      setAttachmentMode('tailored');
    } catch (err) {
      setTailorError(
        err instanceof Error ? err.message : 'Failed to generate honestly tailored CV.'
      );
    } finally {
      setTailoring(false);
    }
  };

  const handleDownloadPreviewPdf = () => {
    const url = URL.createObjectURL(activePdfAttachment.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activePdfAttachment.filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleCustomPdfUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setTailorError('Please select a PDF file (.pdf).');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setTailorError('PDF attachment must be under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.replace(/^data:application\/pdf;base64,/i, '');
      setCustomPdf({
        filename: file.name,
        base64,
        byteLength: file.size,
        blob: file,
      });
      setAttachmentMode('custom');
      setTailorError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleOpenConfirmModal = () => {
    setSendError(null);
    if (!isValidEmailAddress(toEmail)) {
      setSendError('Please enter a valid recruiter email address in the "To" field.');
      return;
    }
    if (!subject.trim()) {
      setSendError('Please enter an email subject line.');
      return;
    }
    if (!body.trim()) {
      setSendError('Please write or generate an email body.');
      return;
    }
    if (!gmailAccessToken) {
      setSendError('Connect your Gmail account first before sending.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSendViaGmail = async () => {
    if (!gmailAccessToken) {
      setConfirmOpen(false);
      setSendError('Gmail session expired. Please click "Sign in with Google" to reconnect Gmail.');
      return;
    }
    setSending(true);
    setSendError(null);

    try {
      const fromHeader = user?.email
        ? user.displayName
          ? `${user.displayName} <${user.email}>`
          : user.email
        : undefined;

      const res = await sendGmailMessage(gmailAccessToken, {
        to: toEmail.trim(),
        from: fromHeader,
        subject: subject.trim(),
        body: body.trim(),
        attachments: allAttachmentsToSend.map((att) => ({
          filename: att.filename,
          base64: att.base64,
        })),
      });

      setConfirmOpen(false);
      setSentInfo({
        messageId: res.id,
        to: toEmail.trim(),
        subject: subject.trim(),
        attachmentName: allAttachmentsToSend.map((a) => a.filename).join(' + '),
        sentAt: new Date().toLocaleTimeString(),
      });

      onRecordSentApplication({
        jobTitle: draft?.jobTitle || subject.split('|')[0]?.trim() || 'LinkedIn Role',
        company: draft?.company || subject.split('|')[1]?.trim() || 'LinkedIn Recruiter',
        location: draft?.location || 'Remote',
        salary: draft?.salaryMentioned || 'Not specified',
        language: draft?.language || 'pt-BR',
        postUrl: draft?.sourceUrl || postUrl.trim() || undefined,
        description: draft?.extractedJobDescription || postText.trim() || body.trim(),
        recruiterEmail: toEmail.trim(),
        emailSubject: subject.trim(),
        usedTailoredCv: attachmentMode === 'tailored' && Boolean(tailoredResult),
        gmailMessageId: res.id,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send email via Gmail.';
      setSendError(msg);
      setConfirmOpen(false);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('expired')) {
        onClearGmailToken();
      }
    } finally {
      setSending(false);
    }
  };

  const handleOpenDetectedForm = () => {
    if (!draft) return;
    onOpenFormInCopilot({
      id: `linkedin-post-${Date.now()}`,
      title: draft.jobTitle || 'LinkedIn Job Post',
      company: draft.company || 'Company',
      location: draft.location || 'Remote',
      salary: draft.salaryMentioned || 'Not specified',
      atsType: 'LinkedIn',
      language: draft.language || 'pt-BR',
      url: draft.applicationUrl || draft.sourceUrl || undefined,
      description: draft.extractedJobDescription || draft.rawPostText,
      customQuestions: [],
      isSimulator: false,
    });
  };

  const recipientValid = isValidEmailAddress(toEmail);

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-emerald-500" />
              <h1 className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-50">
                {copy.emailApply.title}
              </h1>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl">
              {copy.emailApply.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLoadSample}
            className="h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            <span>{copy.emailApply.loadSampleLink}</span>
          </button>
        </div>

        {/* Two-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN (6 cols): LinkedIn Post Input + Honest CV Tailoring */}
          <div className="lg:col-span-6 space-y-5">
            {/* Step 1: LinkedIn Post Input */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {isPt ? '1. Post da vaga no LinkedIn' : '1. LinkedIn Job Post Source'}
                </h2>
                <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setInputMode('text')}
                    className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      inputMode === 'text'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-emerald-400 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{copy.emailApply.modeText}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('url')}
                    className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      inputMode === 'url'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-emerald-400 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{copy.emailApply.modeUrl}</span>
                  </button>
                </div>
              </div>

              {inputMode === 'url' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                  {copy.emailApply.linkedinFallbackTip}
                </p>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="linkedin-post-url"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    LinkedIn Post URL {inputMode === 'text' && <span className="text-zinc-400 font-normal">(optional reference for Job Tracker)</span>}
                  </label>
                  <input
                    id="linkedin-post-url"
                    type="url"
                    value={postUrl}
                    onChange={(e) => setPostUrl(e.target.value)}
                    placeholder="https://www.linkedin.com/feed/update/urn:li:activity:7533192233488076800/"
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {inputMode === 'text' && (
                  <div>
                    <label
                      htmlFor="linkedin-post-text"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      LinkedIn Job Post Text
                    </label>
                    <textarea
                      id="linkedin-post-text"
                      rows={7}
                      value={postText}
                      onChange={(e) => setPostText(e.target.value)}
                      placeholder="Paste the full LinkedIn recruiter post here (including recruiter email or application link)..."
                      className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y leading-relaxed"
                    />
                    {postSignals && (postSignals.salary || postSignals.community) && (
                      <div className="mt-2">
                        <PostSignalsNote signals={postSignals} isPt={isPt} />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      <span>Language:</span>
                      <select
                        value={languageOverride}
                        onChange={(e) =>
                          setLanguageOverride(e.target.value as 'auto' | 'pt-BR' | 'en')
                        }
                        className="h-7 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2 text-xs text-zinc-800 dark:text-zinc-200"
                      >
                        <option value="auto">Auto-detect</option>
                        <option value="pt-BR">PT-BR</option>
                        <option value="en">English</option>
                      </select>
                    </label>

                    <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeSalary}
                        onChange={(e) => setIncludeSalary(e.target.checked)}
                        className="rounded border-zinc-300 dark:border-zinc-700 accent-emerald-500"
                      />
                      <span>Include salary expectation</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleAnalyzePost}
                    disabled={analyzing || (!postUrl.trim() && !postText.trim())}
                    className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Analyzing Post...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Analyze Post &amp; Draft Email</span>
                      </>
                    )}
                  </button>
                </div>

                {analyzeError && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{analyzeError}</span>
                  </div>
                )}
              </div>

              {/* Extracted Post Metadata Summary */}
              {draft && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {draft.jobTitle} {draft.company ? `· ${draft.company}` : ''}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {draft.location || 'Remote'} · Experience cited: {draft.yearsOfExperienceUsed || 'From active CV'} · Language: {draft.language}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                        draft.applicationChannel === 'email' || draft.applicationChannel === 'both'
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {draft.applicationChannel === 'email'
                        ? 'Recruiter Email Detected'
                        : draft.applicationChannel === 'both'
                        ? 'Email + Form Link Detected'
                        : draft.applicationChannel === 'form_link'
                        ? 'Form Link Only'
                        : 'No Email Found in Post'}
                    </span>
                  </div>

                  {/* If LinkedIn post contains an application form link */}
                  {draft.applicationUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                          Application Form Link Found
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">{draft.applicationUrl}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleOpenDetectedForm}
                          className="h-7 px-2.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium"
                        >
                          Open in Copilot
                        </button>
                        {/^https?:\/\//i.test(draft.applicationUrl) && (
                          <a
                            href={draft.applicationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-7 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Step 2: Honest CV Tailoring (Truth-Locked) */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      2. CV PDF Attachment &amp; Honest Tailoring
                    </h2>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Truth-locked mode highlights your real matching experience and reorders genuine skills — never fabricating companies, dates, or tools you haven&apos;t used.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleTailorHonestly}
                  disabled={tailoring || (!draft && postText.trim().length < 20)}
                  className="h-8 px-3 rounded-lg border border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  {tailoring ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Tailoring...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Tailor CV Honestly</span>
                    </>
                  )}
                </button>
              </div>

              {/* Attachment Source Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setAttachmentMode('active')}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    attachmentMode === 'active'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Active CV (PDF)
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate mt-0.5">{activeResume.label}</p>
                </button>

                <button
                  type="button"
                  disabled={!tailoredResult}
                  onClick={() => tailoredResult && setAttachmentMode('tailored')}
                  className={`p-2.5 rounded-lg border text-left transition-colors disabled:opacity-50 ${
                    attachmentMode === 'tailored'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Honestly Tailored
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                    {tailoredResult ? `${tailoredResult.changesLog.length} factual edits` : 'Click Tailor above'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    attachmentMode === 'custom'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1">
                    <Upload className="w-3 h-3" />
                    <span>Custom PDF</span>
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                    {customPdf ? customPdf.filename : 'Upload own .pdf'}
                  </p>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleCustomPdfUpload}
                  className="hidden"
                />
              </div>

              {tailorError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{tailorError}</span>
                </div>
              )}

              {/* Honest Tailoring Diff & Truthfulness Audit */}
              {tailoredResult && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <FileCheck2 className="w-4 h-4" />
                      <span>Truth-Locked Tailoring Complete</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSaveTailoredResume(tailoredResult.tailoredResume)}
                      className="h-7 px-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium"
                    >
                      Save Copy to Resume Studio
                    </button>
                  </div>

                  {tailoredResult.matchSummary && (
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      {tailoredResult.matchSummary}
                    </p>
                  )}

                  {tailoredResult.changesLog.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                        Verified Factual Adjustments ({tailoredResult.changesLog.length})
                      </p>
                      <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {tailoredResult.changesLog.map((item, idx) => (
                          <li
                            key={`${item.section}-${idx}`}
                            className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 text-[11px]"
                          >
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {item.section}:
                            </span>{' '}
                            <span className="text-zinc-700 dark:text-zinc-300">
                              {item.whatChanged}
                            </span>
                            <p className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                              Basis in your CV: {item.truthfulnessBasis}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {tailoredResult.untouchedGaps.length > 0 && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-1">
                      <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        Honest Gaps Kept Untouched (Not Fabricated):
                      </p>
                      <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                        {tailoredResult.untouchedGaps.join(' · ')}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN (6 cols): Gmail Auth Banner + Email Composer + Send CTA */}
          <div className="lg:col-span-6 space-y-5">
            {/* Gmail Connection Status Card */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      gmailAccessToken
                        ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 border border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <Mail className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {gmailAccessToken ? 'Gmail Connected & Ready to Send' : 'Connect Gmail to Send Applications'}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {gmailAccessToken
                        ? `Sending as ${user?.email || 'your Google account'} (send-only permission, held in memory)`
                        : 'Sign in with Google to authorize sending emails directly from your Gmail account.'}
                    </p>
                  </div>
                </div>

                {gmailAccessToken ? (
                  <button
                    type="button"
                    onClick={() => void onConnectGmail()}
                    disabled={gmailConnecting}
                    className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${gmailConnecting ? 'animate-spin' : ''}`} />
                    <span>Switch Account</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onConnectGmail()}
                    disabled={gmailConnecting}
                    className="h-9 px-3.5 rounded-md border border-zinc-300 dark:border-zinc-600 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-medium shadow-xs flex items-center gap-2.5 transition-colors disabled:opacity-60"
                  >
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-4 h-4 shrink-0"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                    <span>{gmailConnecting ? 'Connecting...' : 'Sign in with Google'}</span>
                  </button>
                )}
              </div>
            </section>

            {/* Step 3: Email Composer */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  3. Application Email Draft
                </h2>
                {draft?.requestedSubjectFormat && (
                  <span
                    className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate max-w-[260px]"
                    title={`Post requested subject: ${draft.requestedSubjectFormat}`}
                  >
                    Post requested subject applied
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="recruiter-email-to"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    To (Recruiter Email)
                  </label>
                  <input
                    id="recruiter-email-to"
                    type="email"
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="denise.martins@company.com"
                    className={`w-full h-9 px-3 rounded-lg border bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      toEmail && !recipientValid
                        ? 'border-rose-500'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  />
                  {emailTrust && toEmail.trim() && (
                    <div
                      className={`mt-1.5 rounded-md border px-2.5 py-1.5 text-[11px] flex items-start gap-1.5 ${
                        emailTrust.verdict === 'verified'
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : emailTrust.verdict === 'caution'
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {emailTrust.verdict === 'high_risk' ? (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>
                        <strong>Anti-Scam ({emailTrust.trustScore}/100):</strong>{' '}
                        {emailTrust.redFlags.length > 0
                          ? emailTrust.redFlags.join(' · ')
                          : emailTrust.positiveSignals[0] || 'Domínio corporativo verificado.'}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="recruiter-email-subject"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Subject
                  </label>
                  <input
                    id="recruiter-email-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Desenvolvedor Front-End Sênior | Getronics | Vaga em aberto"
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="recruiter-email-body"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Message Body
                  </label>
                  <textarea
                    id="recruiter-email-body"
                    rows={8}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Olá, Denise&#10;&#10;Tenho 7 anos de experiência no mercado DEV e me identifiquei bastante com os requisitos técnicos da posição. Segue meu currículo em anexo para avaliação.&#10;&#10;Atenciosamente, ..."
                    className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y leading-relaxed"
                  />
                </div>

                {/* Attached PDF Selector, Language Coherency & Inline Preview Bar */}
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
                        <Paperclip className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {allAttachmentsToSend.map((a) => a.filename).join(' + ')}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {formatBytes(
                            allAttachmentsToSend.reduce((acc, a) => acc + a.byteLength, 0)
                          )}{' '}
                          ·{' '}
                          {attachmentMode === 'tailored'
                            ? isPt
                              ? 'PDF Adaptado Honesto (Modern)'
                              : 'Honestly Tailored PDF'
                            : attachmentMode === 'custom'
                              ? isPt
                                ? 'PDF Personalizado'
                                : 'Custom Uploaded PDF'
                              : activePdfAttachment.isOriginalUploadedPdf
                                ? isPt
                                  ? 'PDF Original enviado (layout 100% preservado)'
                                  : 'Original Uploaded PDF (exact typography)'
                                : isPt
                                  ? 'PDF Moderno (VagaPilot)'
                                  : 'Modern VagaPilot PDF'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="toggle-inline-pdf-preview-btn"
                        onClick={() => setShowInlinePdfPreview((v) => !v)}
                        className="h-8 px-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 shrink-0"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>
                          {showInlinePdfPreview
                            ? isPt
                              ? 'Ocultar Prévia'
                              : 'Hide Preview'
                            : isPt
                              ? 'Ver Prévia PDF'
                              : 'Preview PDF'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPreviewPdf}
                        className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isPt ? 'Baixar' : 'Download'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Resume selector + Original PDF toggle + Dual PT/EN option */}
                  {attachmentMode !== 'custom' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800/80">
                      <div className="space-y-1">
                        <label
                          htmlFor="email-cv-select"
                          className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500"
                        >
                          {isPt ? 'Currículo anexado (auto-idioma)' : 'Attached resume (auto-language)'}
                        </label>
                        <select
                          id="email-cv-select"
                          value={selectedResume.id}
                          onChange={(e) => {
                            setSelectedResumeId(e.target.value);
                            setAttachmentMode('active');
                          }}
                          className="w-full h-8 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-xs text-zinc-900 dark:text-zinc-100"
                        >
                          {availableResumes.map((cv) => (
                            <option key={cv.id} value={cv.id}>
                              [{isResumePt(cv) ? 'PT-BR' : 'EN'}] {cv.sourcePdfName || cv.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col justify-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                        {selectedResume.rawPdfBase64 && attachmentMode === 'active' && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={preferOriginalPdf}
                              onChange={(e) => setPreferOriginalPdf(e.target.checked)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            <span>
                              {isPt
                                ? 'Usar PDF original (layout/fontes originais)'
                                : 'Attach original uploaded PDF (exact layout)'}
                            </span>
                          </label>
                        )}
                        {secondaryLanguageResume && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={attachDualLanguages}
                              onChange={(e) => setAttachDualLanguages(e.target.checked)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            <span>
                              {isPt
                                ? `Anexar também ${isResumePt(secondaryLanguageResume) ? 'PT-BR' : 'EN'} (enviar os 2 juntos)`
                                : `Also attach ${isResumePt(secondaryLanguageResume) ? 'PT-BR' : 'EN'} CV`}
                            </span>
                          </label>
                        )}
                      </div>
                    </div>
                  )}

                  {hasLanguageMismatch && (
                    <div
                      role="alert"
                      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300"
                    >
                      <span>
                        {isPt
                          ? `Atenção: a vaga está em ${detectedPostLanguage === 'pt-BR' ? 'Português (PT-BR)' : 'Inglês (EN)'}, mas o CV selecionado está em ${isResumePt(selectedResume) ? 'PT-BR' : 'EN'}.`
                          : `Heads up: post is in ${detectedPostLanguage}, while selected CV is in ${isResumePt(selectedResume) ? 'PT-BR' : 'EN'}.`}
                      </span>
                      {languageMismatchResume ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedResumeId(languageMismatchResume.id);
                            setAttachmentMode('active');
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400"
                        >
                          {isPt
                            ? `Trocar p/ ${detectedPostLanguage === 'pt-BR' ? 'CV PT-BR' : 'CV EN'}`
                            : `Switch to ${detectedPostLanguage} CV`}
                        </button>
                      ) : (
                        <span className="font-medium">
                          {isPt ? 'Suba ou traduza um CV neste idioma em Meus Currículos.' : 'Upload/translate a matching CV in My Resumes.'}
                        </span>
                      )}
                    </div>
                  )}

                  {showInlinePdfPreview && pdfPreviewUrl && (
                    <div className="pt-2 space-y-1.5">
                      <iframe
                        src={pdfPreviewUrl}
                        title="Prévia do PDF do currículo anexado"
                        className="w-full h-80 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white"
                      />
                    </div>
                  )}
                </div>

                {sendError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{sendError}</span>
                  </div>
                )}

                {sentInfo && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      <span>Email Sent via Gmail &amp; Logged as Applied!</span>
                    </div>
                    <p className="text-[11px] opacity-90">
                      Sent to <span className="font-mono">{sentInfo.to}</span> at {sentInfo.sentAt} with{' '}
                      <span className="font-mono">{sentInfo.attachmentName}</span> attached.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyEmailAndDownloadPdf}
                    disabled={!subject.trim() && !body.trim()}
                    className="h-10 px-3.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 text-zinc-800 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5 text-emerald-500" />
                    <span>
                      {copiedBundle
                        ? isPt
                          ? 'Copiado + PDF baixado!'
                          : 'Copied + PDF Downloaded!'
                        : isPt
                          ? 'Copiar E-mail + Baixar PDF'
                          : 'Copy Email + Download PDF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleAddCurrentToBatchQueue}
                    disabled={!recipientValid || !subject.trim() || !body.trim()}
                    className="h-10 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isPt ? 'Enfileirar' : 'Queue'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenConfirmModal}
                    disabled={sending || !recipientValid || !subject.trim() || !body.trim() || !gmailAccessToken}
                    className="h-10 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-bold flex items-center gap-2 transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    <span>{isPt ? 'Revisar e Enviar via Gmail' : 'Review & Send via Gmail'}</span>
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Batch Email Autopilot Queue */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-500" />
                <span>
                  {isPt
                    ? `Piloto Automático de E-mails em Lote (${emailQueue.length} na fila)`
                    : `Batch Recruiter Email Queue (${emailQueue.length})`}
                </span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {isPt
                  ? 'Cole vários posts/vagas com e-mail de recrutador separados por "---" em uma linha. O VagaPilot extrai os e-mails, bloqueia golpes (Anti-Scam) e envia tudo em sequência via Gmail com intervalo seguro e CV em PDF anexado.'
                  : 'Paste multiple recruiter posts separated by "---" on its own line. VagaPilot extracts emails, blocks scams, and sends sequentially via Gmail with PDF CV attached.'}
              </p>
            </div>
            {emailQueue.some((q) => q.status === 'ready') && (
              <button
                type="button"
                onClick={handleSendBatchQueueViaGmail}
                disabled={batchSending}
                className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
              >
                {batchSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>
                  {batchSending
                    ? isPt
                      ? 'Enviando fila...'
                      : 'Sending queue...'
                    : isPt
                      ? `Enviar ${emailQueue.filter((q) => q.status === 'ready').length} E-mail(s) via Gmail`
                      : `Send ${emailQueue.filter((q) => q.status === 'ready').length} Queued via Gmail`}
                </span>
              </button>
            )}
          </div>

          <div className="space-y-2">
            <textarea
              rows={3}
              value={batchRawInput}
              onChange={(e) => setBatchRawInput(e.target.value)}
              placeholder={
                isPt
                  ? 'Cole 2 a 10 posts de vagas com e-mail separados por uma linha com ---\n\nPost 1 com email@empresa1.com...\n---\nPost 2 com talentos@empresa2.com...'
                  : 'Paste 2–10 recruiter posts separated by --- on a line...'
              }
              className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleParseBatchPosts}
                disabled={batchParsing || batchRawInput.trim().length < 25}
                className="h-8 px-3.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
              >
                {batchParsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{batchParsing ? 'Extraindo lote...' : 'Extrair e Validar Lote (Anti-Scam)'}</span>
              </button>
            </div>
          </div>

          {emailQueue.length > 0 && (
            <div className="space-y-2">
              {emailQueue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {item.jobTitle} <span className="font-normal text-zinc-500">@ {item.company}</span>
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 truncate">
                      Para: {item.to} · Assunto: {item.subject}
                    </div>
                    {item.statusMsg && (
                      <div className="text-[11px] text-zinc-500 mt-0.5">{item.statusMsg}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        item.status === 'sent'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : item.status === 'blocked_scam' || item.status === 'error'
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'border-teal-500/40 bg-teal-500/10 text-teal-600 dark:text-teal-300'
                      }`}
                    >
                      {item.status === 'sent'
                        ? 'ENVIADO'
                        : item.status === 'blocked_scam'
                          ? `SCAM (${item.trustScore})`
                          : item.status === 'sending'
                            ? 'ENVIANDO...'
                            : `PRONTO (${item.trustScore}/100)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEmailQueue((prev) => prev.filter((q) => q.id !== item.id))}
                      className="p-1 text-zinc-400 hover:text-rose-500"
                      title="Remover da fila"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* MANDATORY Explicit Confirmation Modal before sending email via Gmail */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl max-h-[90vh] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-500" />
                <h3
                  id="gmail-confirm-title"
                  className="text-sm font-bold text-zinc-900 dark:text-zinc-50"
                >
                  {isPt
                    ? 'Revisar Prévia do PDF e Confirmar Envio via Gmail'
                    : 'Preview Attached PDF & Confirm Sending via Gmail'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !sending && setConfirmOpen(false)}
                aria-label="Close confirmation dialog"
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs overflow-y-auto flex-1">
              <p className="text-zinc-600 dark:text-zinc-400">
                {isPt
                  ? 'Confira o destinatário, o texto do e-mail e a prévia exata do PDF que será anexado antes de enviar pelo seu Gmail:'
                  : 'Review recipient, email body, and the exact PDF preview attached before sending from your Gmail account:'}
              </p>

              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 space-y-1.5">
                {user?.email && (
                  <p>
                    <span className="text-zinc-500">{isPt ? 'De:' : 'From:'}</span>{' '}
                    <span className="font-mono text-zinc-900 dark:text-zinc-100">{user.email}</span>
                  </p>
                )}
                <p>
                  <span className="text-zinc-500">{isPt ? 'Para:' : 'To:'}</span>{' '}
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {toEmail.trim()}
                  </span>
                </p>
                <p>
                  <span className="text-zinc-500">{isPt ? 'Assunto:' : 'Subject:'}</span>{' '}
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {subject.trim()}
                  </span>
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p>
                    <span className="text-zinc-500">{isPt ? 'Anexo(s):' : 'Attachment(s):'}</span>{' '}
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {allAttachmentsToSend.map((a) => a.filename).join(' + ')}
                    </span>{' '}
                    <span className="text-zinc-500">
                      ({formatBytes(allAttachmentsToSend.reduce((acc, a) => acc + a.byteLength, 0))})
                    </span>
                  </p>
                  {pdfPreviewUrl && (
                    <a
                      href={pdfPreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{isPt ? 'Abrir PDF em nova aba' : 'Open PDF in new tab'}</span>
                    </a>
                  )}
                </div>
              </div>

              {hasLanguageMismatch && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
                  <span>
                    {isPt
                      ? `Aviso de idioma: a vaga está em ${detectedPostLanguage}, mas o anexo principal está em ${isResumePt(selectedResume) ? 'PT-BR' : 'EN'}.`
                      : `Language mismatch: posting is ${detectedPostLanguage}, primary attachment is ${isResumePt(selectedResume) ? 'PT-BR' : 'EN'}.`}
                  </span>
                  {languageMismatchResume && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedResumeId(languageMismatchResume.id);
                        setAttachmentMode('active');
                      }}
                      className="px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-semibold"
                    >
                      {isPt ? 'Corrigir para idioma da vaga' : 'Switch to matching CV'}
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                    {isPt ? 'Corpo do E-mail' : 'Email Body'}
                  </p>
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 h-72 overflow-y-auto whitespace-pre-wrap text-zinc-800 dark:text-zinc-200 leading-relaxed">
                    {body.trim()}
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                    {isPt ? `Prévia do PDF (${activePdfAttachment.filename})` : `PDF Preview (${activePdfAttachment.filename})`}
                  </p>
                  {pdfPreviewUrl ? (
                    <iframe
                      data-testid="gmail-modal-pdf-preview"
                      src={pdfPreviewUrl}
                      title={activePdfAttachment.filename}
                      className="w-full h-72 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white"
                    />
                  ) : (
                    <div className="h-72 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-400">
                      PDF preview unavailable
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2 bg-zinc-50 dark:bg-zinc-950/50 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={sending}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                {isPt ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmSendViaGmail}
                disabled={sending}
                className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
              >
                {sending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isPt ? 'Enviando via Gmail...' : 'Sending via Gmail...'}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>{isPt ? 'Confirmar e Enviar pelo Gmail' : 'Confirm & Send Email'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
