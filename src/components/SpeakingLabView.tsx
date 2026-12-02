import { Mic } from 'lucide-react';

export function SpeakingLabView() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <section
        aria-label="English Speaking Lab coming soon"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white px-8 py-12 text-center shadow-xs"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
          <Mic className="h-5 w-5" aria-hidden="true" />
        </div>

        <span className="mt-4 inline-block rounded-md border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
          Coming Soon
        </span>

        <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900">
          English Speaking Lab
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Live English speaking practice and exam grading will be available here
          soon.
        </p>
      </section>
    </div>
  );
}
