'use client';

import { useState } from 'react';
import { ResumeVersionSchema, type ResumeVersion } from '../../../contracts';
import { Button } from '../../../components/ui/Button';
import { MatchReview } from './MatchReview';

type SuggestResumeProps = {
  jobId: string;
  title: string;
  company: string;
};

export function SuggestResume({ jobId, title, company }: SuggestResumeProps) {
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resume, setResume] = useState<ResumeVersion | null>(null);

  async function generate() {
    if (!consent || pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch('/api/resume/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body?.error?.message;
        setError(typeof message === 'string' ? message : 'Resume suggestions could not be generated.');
        return;
      }
      const parsed = ResumeVersionSchema.safeParse(body?.data);
      if (!parsed.success) {
        setError('The server returned suggestions that did not match the expected shape.');
        return;
      }
      setResume(parsed.data);
    } catch {
      setError('Unable to reach the suggestion service. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function saveEdits(editedBullets: ResumeVersion['editedBullets']) {
    if (!resume) throw new Error('missing resume');
    const response = await fetch(`/api/resume/${resume.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ editedBullets }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = body?.error?.message;
      throw new Error(typeof message === 'string' ? message : 'Unable to save edits');
    }
    const parsed = ResumeVersionSchema.safeParse(body?.data);
    if (!parsed.success) throw new Error('malformed');
    setResume(parsed.data);
  }

  return (
    <>
      <p className="cf-match-eyebrow">RÉSUMÉ SUGGESTIONS</p>
      <h1>{title}</h1>
      <p className="cf-match-meta">{company}</p>

      <aside className="cf-match-notice" aria-label="How suggestions are made">
        <strong>Suggestions are drafts grounded in your saved facts.</strong>
        <p>
          Each bullet must cite a fact you saved. Any number in a bullet has to appear verbatim in that fact.
          Requirements your facts cannot support are listed as gaps. Nothing here is submitted as an application.
        </p>
      </aside>

      {!resume && (
        <form
          onSubmit={event => {
            event.preventDefault();
            void generate();
          }}
        >
          <label className="cf-label" htmlFor="suggest-consent">
            <input
              id="suggest-consent"
              type="checkbox"
              checked={consent}
              onChange={event => setConsent(event.target.checked)}
            />{' '}
            Send this job description and my saved experience facts to Anthropic to draft suggestions. I will review them before using them.
          </label>
          <p>
            <Button type="submit" disabled={!consent} loading={pending}>
              {pending ? 'Generating…' : 'Generate resume suggestions'}
            </Button>
          </p>
        </form>
      )}

      {error && <p className="cf-error" role="alert">{error}</p>}
      {resume && <MatchReview resume={resume} onSaveEdits={saveEdits} />}
    </>
  );
}
