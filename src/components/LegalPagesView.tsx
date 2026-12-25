import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  Mail,
  Scale,
  Send,
  Shield,
} from './HandIcons';
import { useState, type FormEvent } from 'react';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  buildDmcaMailtoHref,
  COPYRIGHT_EMAIL_PLACEHOLDER,
  COUNTRY_PLACEHOLDER,
  NON_AFFILIATION_DISCLAIMER,
  SUPPORT_EMAIL_PLACEHOLDER,
} from '../utils/compliance';
import type { LegalPageId } from '../utils/routing';
import type { ThemeMode } from '../utils/theme';
import { InkHighlight, InkUnderline, MessyNote } from './HandMarks';
import { MarkMateLogo } from './MarkMateLogo';
import { ThemeToggle } from './ThemeToggle';

interface LegalPagesViewProps {
  activePage: LegalPageId;
  onSelectPage: (page: LegalPageId) => void;
  onBack: () => void;
  backLabel?: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const LEGAL_TABS: ReadonlyArray<{
  id: LegalPageId;
  label: string;
  shortLabel: string;
  icon: typeof Scale;
}> = [
  { id: 'terms', label: 'Terms of Service', shortLabel: 'Terms', icon: FileText },
  { id: 'privacy', label: 'Privacy Policy', shortLabel: 'Privacy', icon: Shield },
  { id: 'dmca', label: 'Copyright & DMCA', shortLabel: 'Copyright / DMCA', icon: Scale },
  { id: 'refunds', label: 'Refunds & Cancellation', shortLabel: 'Refunds', icon: CreditCard },
];

export function LegalPagesView({
  activePage,
  onSelectPage,
  onBack,
  backLabel = 'Back to MarkMate',
  theme,
  onToggleTheme,
}: LegalPagesViewProps) {
  const [claimantName, setClaimantName] = useState('');
  const [organization, setOrganization] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [paperUrl, setPaperUrl] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [goodFaithConfirmed, setGoodFaithConfirmed] = useState(false);

  const [submittingDmca, setSubmittingDmca] = useState(false);
  const [dmcaError, setDmcaError] = useState<string | null>(null);
  const [dmcaSuccessRef, setDmcaSuccessRef] = useState<string | null>(null);

  async function handleDmcaSubmit(e: FormEvent) {
    e.preventDefault();
    setDmcaError(null);
    setDmcaSuccessRef(null);
    setSubmittingDmca(true);

    try {
      const res = await fetch('/api/compliance/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'dmca_takedown',
          paperUrl,
          paperTitle: workDescription.slice(0, 100),
          claimantName,
          organization,
          reporterEmail,
          workDescription,
          goodFaithConfirmed,
        }),
      });
      const payload = await parseApiJsonResponse<{
        ok?: boolean;
        referenceId?: string;
        error?: string;
      }>(res, 'Could not log DMCA takedown notice');

      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'Could not submit takedown request.');
      }

      setDmcaSuccessRef(payload.referenceId || 'DMCA-LOGGED');
    } catch (err) {
      setDmcaError(
        err instanceof Error ? err.message : 'Unable to submit takedown request.'
      );
    } finally {
      setSubmittingDmca(false);
    }
  }

  const mailtoHref = buildDmcaMailtoHref({
    paperUrl,
    claimantName,
    organization,
    reporterEmail,
    description: workDescription,
  });

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1040px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-slate-900/80 bg-[#fffdf8] px-3 py-1.5 font-hand text-[1.02rem] font-bold leading-none text-slate-900 shadow-[2px_2px_0_rgba(15,23,42,0.14)] transition-all hover:-rotate-1 hover:border-[#dc2626] hover:text-[#dc2626] dark:border-white/25 dark:bg-[#111111] dark:text-slate-100 dark:shadow-[2px_2px_0_rgba(255,255,255,0.08)] dark:hover:border-[#ff5a5f] dark:hover:text-[#ff5a5f] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
            <div className="hidden sm:block">
              <MarkMateLogo size={24} wordmarkClassName="text-base" />
            </div>
          </div>

          <ThemeToggle theme={theme} onToggle={onToggleTheme} variant="icon" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1040px] flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8 space-y-6">
        {/* Top Legal Tabs */}
        <nav
          aria-label="Legal and compliance pages"
          className="studio-toolbar-track flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
        >
          {LEGAL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activePage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectPage(tab.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <article className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-10 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-7">
          {activePage === 'terms' && (
            <>
              <header className="border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Terms of <InkUnderline tone="red">Service</InkUnderline>
                  </h1>
                  <MessyNote tone="ink" rotate={-2} className="text-2xl">
                    software tools only
                  </MessyNote>
                </div>
                <p className="mt-2 text-xs font-mono text-slate-500">
                  Effective Date: 2026 · Contact: {SUPPORT_EMAIL_PLACEHOLDER} · Jurisdiction: {COUNTRY_PLACEHOLDER}
                </p>
              </header>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  1. Scope of Paid Software Tools (Not Paper Sales)
                </h2>
                <p>
                  <InkHighlight tone="amber" className="text-slate-900 font-medium">
                    MarkMate Pro charges strictly for software tools
                  </InkHighlight>{' '}
                  — including AI examiner feedback, OCR coordinate grounding, canvas annotation &amp; handwriting tools, PDF export formatting, and accuracy analytics. Paid plans do <strong>not</strong> sell, license, or charge for access to or downloading of third-party examination papers or official mark schemes. The Free Tier includes 150 monthly credits (1 credit = 1 page).
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  2. User-Generated Content &amp; Upload Rights
                </h2>
                <p>
                  New paper uploads (both PDF documents and photographed handwritten sheets) default to <strong>Private</strong> visibility. You may only upload, store, or opt in to share files in the public Shared Library if you own the rights to the material or have lawful authorization (such as your own worked answers, personal practice sheets, or permitted educational use). MarkMate acts as a passive intermediary and user-upload workspace.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  3. Repeat-Infringer Policy
                </h2>
                <p>
                  Respect for intellectual property is mandatory. Upon receiving a valid takedown notice via our{' '}
                  <button
                    type="button"
                    onClick={() => onSelectPage('dmca')}
                    className="font-semibold text-blue-800 hover:underline"
                  >
                    Copyright &amp; DMCA Policy
                  </button>
                  , MarkMate promptly removes or restricts access to reported content. Accounts associated with repeated valid copyright infringement notices will be suspended or permanently terminated.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  4. AI Marking Accuracy Disclaimer
                </h2>
                <p>
                  All AI-generated marks, ticks, crosses, margin notes, score totals, grade bands, and revision recommendations are automated <strong>study and practice estimates only</strong>. They do not represent official examination grading, and exam board examiners may award different marks. Always verify your work against official syllabus documents.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  5. Exam Board Non-Affiliation Disclaimer
                </h2>
                <p>
                  {NON_AFFILIATION_DISCLAIMER} All exam board names, syllabus titles, and paper codes mentioned by users are used strictly to help students organize their study notes.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  6. Eligibility, Credits &amp; Liability
                </h2>
                <p>
                  <strong>Minimum Age:</strong> You must meet the minimum digital consent age in your jurisdiction (at least 13 years old, or older where required by local law) or have verifiable parent/guardian consent to create an account.
                </p>
                <p>
                  <strong>As-Is Service &amp; Monthly Credits:</strong> MarkMate provides Free Tier accounts (150 credits/month) and MarkMate Pro ($20/month for 1,000 credits, where 1 credit = 1 checked page) on an &ldquo;as-is&rdquo; and &ldquo;as-available&rdquo; basis. Monthly credits expire exactly 1 month from your subscription or cycle start date and do not roll over. To the maximum extent permitted by applicable law in {COUNTRY_PLACEHOLDER}, MarkMate&apos;s aggregate liability is limited to amounts paid by you in the preceding 3 months.
                </p>
              </section>
            </>
          )}

          {activePage === 'privacy' && (
            <>
              <header className="border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Privacy <InkUnderline tone="green">Policy</InkUnderline>
                  </h1>
                  <MessyNote tone="green" rotate={-2} className="text-2xl">
                    clear &amp; minimal
                  </MessyNote>
                </div>
                <p className="mt-2 text-xs font-mono text-slate-500">
                  Effective Date: 2026 · Privacy Contact: {SUPPORT_EMAIL_PLACEHOLDER}
                </p>
              </header>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  1. Information We Collect
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Account Information:</strong> Email address, display name, creator channel handle, and authentication tokens managed via Firebase Authentication.
                  </li>
                  <li>
                    <strong>Study Uploads &amp; Canvas Work:</strong> Uploaded PDF pages, photographed handwritten papers, drawings, text notes, and AI examiner check annotations/feedback.
                  </li>
                  <li>
                    <strong>Usage &amp; Billing State:</strong> Monthly page credit usage (1 credit = 1 page), check history ledger, cycle expiration dates, and Dodo Payments checkout/subscription reference IDs (MarkMate does not store raw payment card numbers).
                  </li>
                </ul>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  2. Third-Party Infrastructure &amp; Subprocessors
                </h2>
                <p>
                  To operate MarkMate reliably, data is processed selectively by the following providers:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li><strong>Firebase (Google):</strong> Authentication and Firestore user/paper persistence.</li>
                  <li><strong>Cloudflare:</strong> Edge hosting, Workers API routing, D1/R2 storage (where configured), and security filtering.</li>
                  <li><strong>OpenRouter:</strong> Vision &amp; reasoning model API processing uploaded script pages during AI Check requests.</li>
                  <li><strong>DeepSeek Web Search:</strong> Optional web search grounding to locate public syllabus and marking scheme context during AI checks.</li>
                  <li><strong>Dodo Payments:</strong> Subscription billing, invoices, taxes, and customer portal management.</li>
                </ul>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  3. Retention, Deletion Rights &amp; Local Storage
                </h2>
                <p>
                  We retain account and saved paper data until you delete individual papers or request complete account deletion by contacting{' '}
                  <span className="font-mono text-slate-900">{SUPPORT_EMAIL_PLACEHOLDER}</span>. Essential browser storage (<code className="font-mono text-xs">localStorage</code>) is used strictly for theme preference, active checkout confirmation state, and lightweight caching — never third-party ad tracking.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  4. Student &amp; Minor Privacy
                </h2>
                <p>
                  Student accounts should not upload sensitive personal documents (IDs, transcripts, or phone numbers). Public creator channels expose only non-PII display names, handles, bios, and intentionally shared scripts. Parents or guardians may contact{' '}
                  <span className="font-mono text-slate-900">{SUPPORT_EMAIL_PLACEHOLDER}</span> to request review or deletion of a minor&apos;s data.
                </p>
              </section>
            </>
          )}

          {activePage === 'dmca' && (
            <>
              <header className="border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Copyright &amp; <InkUnderline tone="red">DMCA Takedown</InkUnderline> Policy
                  </h1>
                  <MessyNote tone="red" rotate={-2} className="text-2xl">
                    rapid removal
                  </MessyNote>
                </div>
                <p className="mt-2 text-xs font-mono text-slate-500">
                  Designated Agent Email: {COPYRIGHT_EMAIL_PLACEHOLDER} · Safe-Harbor Intermediary Notice
                </p>
              </header>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  1. Intermediary &amp; User-Upload Safe-Harbor Notice
                </h2>
                <p>
                  MarkMate is an interactive study software platform where users upload their own files and handwritten solutions. New uploads default to <strong>Private</strong> visibility, and users must affirmatively attest ownership or lawful right before uploading or sharing any file. MarkMate does not claim ownership over user uploads and expeditiously removes allegedly infringing material upon proper notice.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  2. Required Elements of a Takedown Notice
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Physical or electronic signature of the copyright owner or authorized representative.</li>
                  <li>Identification of the copyrighted work claimed to have been infringed.</li>
                  <li>Specific URL or Paper ID on MarkMate locating the material requested for removal.</li>
                  <li>Claimant contact details (name, organization, valid email address).</li>
                  <li>Good-faith belief statement and accuracy statement under penalty of perjury.</li>
                </ul>
                <p className="text-xs text-slate-500 pt-1">
                  <strong>Counter-Notice &amp; Repeat Infringers:</strong> Uploaders who believe material was removed by mistake may send a signed counter-notice to{' '}
                  <span className="font-mono">{COPYRIGHT_EMAIL_PLACEHOLDER}</span>. Accounts with repeated valid takedown notices are permanently terminated.
                </p>
              </section>

              {/* Interactive DMCA Takedown Request Form */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/80 p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Submit a Copyright Takedown Request
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Log a takedown notice directly or generate a prefilled email to{' '}
                    <span className="font-mono text-slate-800">{COPYRIGHT_EMAIL_PLACEHOLDER}</span>.
                  </p>
                </div>

                {dmcaError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                  >
                    {dmcaError}
                  </div>
                )}

                {dmcaSuccessRef && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900"
                  >
                    <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">
                        Takedown notice logged (Reference: <span className="font-mono">{dmcaSuccessRef}</span>).
                      </p>
                      <p className="mt-0.5">
                        You can also send a signed email copy using the mail button below if immediate executive escalation is needed.
                      </p>
                    </div>
                  </div>
                )}

                <form onSubmit={handleDmcaSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="dmca-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Claimant or Agent Full Name *
                      </label>
                      <input
                        id="dmca-name"
                        type="text"
                        required
                        value={claimantName}
                        onChange={(e) => setClaimantName(e.target.value)}
                        placeholder="Full legal name"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="dmca-org" className="block text-xs font-medium text-slate-700 mb-1">
                        Rights Holder / Organization
                      </label>
                      <input
                        id="dmca-org"
                        type="text"
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        placeholder="Publisher, board, or school"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="dmca-email" className="block text-xs font-medium text-slate-700 mb-1">
                        Contact Email *
                      </label>
                      <input
                        id="dmca-email"
                        type="email"
                        required
                        value={reporterEmail}
                        onChange={(e) => setReporterEmail(e.target.value)}
                        placeholder="legal@organization.org"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="dmca-url" className="block text-xs font-medium text-slate-700 mb-1">
                        MarkMate Paper URL or Paper ID *
                      </label>
                      <input
                        id="dmca-url"
                        type="text"
                        required
                        value={paperUrl}
                        onChange={(e) => setPaperUrl(e.target.value)}
                        placeholder="https://.../studio/paper-id"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="dmca-desc" className="block text-xs font-medium text-slate-700 mb-1">
                      Identification of Copyrighted Work *
                    </label>
                    <textarea
                      id="dmca-desc"
                      rows={3}
                      required
                      value={workDescription}
                      onChange={(e) => setWorkDescription(e.target.value)}
                      placeholder="Describe the copyrighted work, title, series/year, or syllabus reference."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={goodFaithConfirmed}
                      onChange={(e) => setGoodFaithConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800 shrink-0"
                    />
                    <span>
                      I state under penalty of perjury that I am the copyright owner or authorized to act on the owner&apos;s behalf, and I have a good-faith belief the disputed use is unauthorized.
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={submittingDmca}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{submittingDmca ? 'Submitting...' : 'Submit Takedown Request'}</span>
                    </button>

                    <a
                      href={mailtoHref}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Email {COPYRIGHT_EMAIL_PLACEHOLDER}</span>
                    </a>
                  </div>
                </form>
              </section>
            </>
          )}

          {activePage === 'refunds' && (
            <>
              <header className="border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Cancellation &amp; <InkUnderline tone="green">Refund</InkUnderline> Policy
                  </h1>
                  <MessyNote tone="green" rotate={-2} className="text-2xl">
                    cancel anytime
                  </MessyNote>
                </div>
                <p className="mt-2 text-xs font-mono text-slate-500">
                  Billing Processor: Dodo Payments · Support: {SUPPORT_EMAIL_PLACEHOLDER}
                </p>
              </header>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  1. MarkMate Pro Subscription &amp; Monthly Credit Resets
                </h2>
                <p>
                  <strong>MarkMate Pro</strong> ($20/month) provides 1,000 monthly credits (1 credit = 1 checked page, $0.02 per credit). Credits expire exactly 1 month after your subscription start date and do not roll over. Free Tier accounts receive 150 credits per month (1 credit = 1 page), which also expire after 1 month.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  2. How to Cancel Anytime
                </h2>
                <p>
                  You can cancel renewal at any time with zero cancellation fees. Open <strong>Plan &amp; Usage</strong> in MarkMate and click <strong>Manage Billing &amp; Invoices</strong> to launch the Dodo Payments Customer Portal, where you can view invoices, update payment cards, or cancel your upcoming cycle. You keep remaining Pro credits until your 1-month billing period expires.
                </p>
              </section>

              <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
                <h2 className="font-display text-base font-bold text-slate-900">
                  3. Refund Eligibility via Dodo Payments
                </h2>
                <p>
                  If you were billed by mistake, experienced a duplicate charge, or encountered a technical outage that prevented you from using your monthly credits within 7 days of renewal (with minimal or zero credits used), contact{' '}
                  <span className="font-mono text-slate-900">{SUPPORT_EMAIL_PLACEHOLDER}</span> with your account email and Dodo session/payment ID. Approved refunds are processed back to your original payment method via Dodo Payments.
                </p>
              </section>
            </>
          )}
        </article>

        <footer className="border-t border-slate-200 pt-5 text-xs text-slate-500 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button type="button" onClick={() => onSelectPage('terms')} className="hover:text-slate-900 hover:underline">
                Terms
              </button>
              <button type="button" onClick={() => onSelectPage('privacy')} className="hover:text-slate-900 hover:underline">
                Privacy
              </button>
              <button type="button" onClick={() => onSelectPage('dmca')} className="hover:text-slate-900 hover:underline">
                Copyright / DMCA
              </button>
              <button type="button" onClick={() => onSelectPage('refunds')} className="hover:text-slate-900 hover:underline">
                Refunds
              </button>
            </div>
            <span>Support: {SUPPORT_EMAIL_PLACEHOLDER}</span>
          </div>
          <p className="text-[11px] text-slate-400">{NON_AFFILIATION_DISCLAIMER}</p>
        </footer>
      </main>
    </div>
  );
}
