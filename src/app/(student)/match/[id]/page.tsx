import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import type { JobPosting } from '../../../../contracts';
import { findFixtureMatch } from '../match-lookup';
import { MatchReview } from '../MatchReview';
import { SuggestResume } from '../SuggestResume';
import { getAuthorizedJob } from '../../../../lib/data/jobs';
import { DataAccessError } from '../../../../lib/data/errors';
import '../../../../styles/tokens.css';
import '../../../../styles/components.css';
import '../match.css';

type MatchPageProps = {
  params: Promise<{ id: string }>;
};

function formatJobSource(job: NonNullable<ReturnType<typeof findFixtureMatch>>['job']) {
  if (job.sourceUrl && job.retrievedAt) {
    return (
      <>
        Source:{' '}
        <a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">
          {job.sourceUrl}
        </a>
        {' · '}Retrieved (unverified): {job.retrievedAt}
      </>
    );
  }
  if (job.sourceUrl) {
    return (
      <>
        Source:{' '}
        <a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">
          {job.sourceUrl}
        </a>
      </>
    );
  }
  return <>Source: pasted / unverified</>;
}

export const dynamic = 'force-dynamic';

export default async function MatchPage({ params }: MatchPageProps) {
  const { id } = await params;
  if (process.env.CAREERFORGE_E2E_JOBS_FIXTURE === '1') {
    return <FixtureMatch id={id} />;
  }
  return <LiveMatch id={id} />;
}

function FixtureMatch({ id }: { id: string }) {
  const bundle = findFixtureMatch(id);

  return (
    <div className="cf-match">
      <div className="cf-match-shell">
        <main id="main" tabIndex={-1}>
          <p style={{ margin: '0 0 1.5rem' }}>
            <a
              href={bundle ? `/jobs/${bundle.job.id}` : '/jobs'}
              className="cf-match-back"
              aria-label="Back to job detail"
            >
              ← Back to job detail
            </a>
          </p>
          {bundle ? <KnownMatch bundle={bundle} /> : <MissingMatch id={id} />}
        </main>
      </div>
    </div>
  );
}

async function LiveMatch({ id }: { id: string }) {
  let job: JobPosting | null = null;
  try {
    job = await getAuthorizedJob(id);
  } catch (error: unknown) {
    if (error instanceof DataAccessError && error.code === 'UNAUTHENTICATED') {
      redirect(`/sign-in?next=/match/${id}`);
    }
    return (
      <MatchShell backHref="/jobs">
        <p className="cf-match-eyebrow">RÉSUMÉ SUGGESTIONS</p>
        <h1>Suggestions unavailable</h1>
        <aside className="cf-match-notice" aria-label="Suggestion service">
          <strong>The job could not be loaded.</strong>
          <p>Sign in with a configured Career Forge database, then open a job you saved or a published listing.</p>
        </aside>
      </MatchShell>
    );
  }

  if (!job) {
    return (
      <MatchShell backHref="/jobs">
        <p className="cf-match-eyebrow">RÉSUMÉ SUGGESTIONS</p>
        <h1>Suggestions not available</h1>
        <aside className="cf-match-notice" aria-label="Missing job">
          <strong>No accessible job matches this id.</strong>
          <p>Paste and save a job, or open a published listing, then generate suggestions from your saved facts.</p>
        </aside>
        <a className="cf-button" href="/jobs">Back to paste a job</a>
      </MatchShell>
    );
  }

  return (
    <MatchShell backHref={`/jobs/${job.id}`}>
      <SuggestResume jobId={job.id} title={job.title} company={job.company} />
    </MatchShell>
  );
}

function MatchShell({ backHref, children }: { backHref: string; children: ReactNode }) {
  return (
    <div className="cf-match">
      <div className="cf-match-shell">
        <main id="main" tabIndex={-1}>
          <p style={{ margin: '0 0 1.5rem' }}>
            <a href={backHref} className="cf-match-back" aria-label="Back to job detail">
              ← Back to job detail
            </a>
          </p>
          {children}
        </main>
      </div>
    </div>
  );
}

function KnownMatch({ bundle }: { bundle: NonNullable<ReturnType<typeof findFixtureMatch>> }) {
  const { job, resume } = bundle;
  return (
    <>
      <p className="cf-match-eyebrow">RÉSUMÉ SUGGESTIONS</p>
      <h1>{job.title}</h1>
      <p className="cf-match-meta">{job.company}</p>

      <aside className="cf-match-notice" aria-label="Fixture and AI limitations">
        <strong>Fixture preview — not saved.</strong>
        <p>AI suggestions not connected yet. These bullets are fictional sample output for layout review only.</p>
      </aside>

      <p className="cf-match-source">{formatJobSource(job)}</p>

      <MatchReview resume={resume} />
    </>
  );
}

function MissingMatch({ id }: { id: string }) {
  return (
    <>
      <p className="cf-match-eyebrow">RÉSUMÉ SUGGESTIONS</p>
      <h1>Suggestions not available</h1>
      <aside className="cf-match-notice" aria-label="Missing match">
        <strong>No fixture suggestions for this job id.</strong>
        <p>Only the fictional example job has a sample match until suggest/read routes are connected.</p>
      </aside>
      <p className="cf-match-meta">Requested job id: {id}</p>
      <a className="cf-button" href="/jobs">Back to paste a job</a>
    </>
  );
}