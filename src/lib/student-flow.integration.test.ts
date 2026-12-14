import { afterEach, describe, expect, it } from 'vitest';
import type { JobDraft, JobPosting, ResumeVersion, StudentFact } from '../contracts';
import { handleGetResume, handlePatchResume, handleSuggestResume } from './claude/resume-handlers';
import { resetResumeSuggestionLimitForTests, setResumeSuggestionLimitForTests } from './claude/resume-rate-limit';
import { verifyBulletGrounding } from './claude/resume-suggest';
import { handleImportJob } from './jobs/private-job-handlers';

const userId = '11111111-1111-4111-8111-111111111111';
const otherUserId = '99999999-9999-4999-8999-999999999999';
const factId = '33333333-3333-4333-8333-333333333333';
const metricFactId = '44444444-4444-4444-8444-444444444444';

const facts: StudentFact[] = [
  {
    id: factId,
    kind: 'project',
    text: 'Built a typed application tracker with React and TypeScript.',
    dates: '2024-05',
    org: 'Campus lab',
  },
  {
    id: metricFactId,
    kind: 'experience',
    text: 'Improved web page load time by 40% through accessible component refactoring.',
    dates: null,
    org: null,
  },
];

const draft: JobDraft = {
  title: 'Junior Web Developer',
  company: 'North Star Labs',
  description: 'Build accessible React interfaces. Docker experience is a plus.',
  location: 'Rexburg, ID',
  jobType: 'full_time',
  workMode: 'on_site',
  sourceUrl: 'https://example.com/jobs/001',
  deadline: '2026-12-01',
};

function groundedModelJson() {
  return JSON.stringify({
    matches: [{ requirement: 'React and TypeScript', factIds: [factId] }],
    gaps: [{ requirement: 'Docker', note: 'No saved fact mentions Docker.' }],
    suggestedBullets: [
      {
        text: 'Built a typed application tracker with React and TypeScript in 2024-05.',
        evidence: [factId],
        targetsRequirement: 'React and TypeScript',
      },
      {
        text: 'Improved web page load time by 40% through accessible component refactoring.',
        evidence: [metricFactId],
        targetsRequirement: 'Accessible interfaces',
      },
    ],
  });
}

describe('student flow with Claude mocked', () => {
  afterEach(() => {
    resetResumeSuggestionLimitForTests();
  });

  it('saves facts, imports a private job, grounds bullets, lists gaps, and keeps edits', async () => {
    setResumeSuggestionLimitForTests(2);
    const savedFacts = [...facts];
    const jobs = new Map<string, JobPosting>();
    const resumes = new Map<string, ResumeVersion>();
    let modelCalls = 0;

    const jobAdapter = {
      async createPrivateJobImport(input: JobDraft): Promise<JobPosting> {
        const posting: JobPosting = {
          ...input,
          id: crypto.randomUUID(),
          source: 'pasted',
          providerName: null,
          externalId: null,
          createdByUserId: userId,
          employerId: null,
          status: 'private',
          retrievedAt: null,
          deadlineVerified: false,
          createdAt: '2026-12-14T00:00:00.000Z',
          updatedAt: '2026-12-14T00:00:00.000Z',
        };
        jobs.set(posting.id, posting);
        return posting;
      },
      async getAuthorizedJob(id: string) {
        return jobs.get(id) ?? null;
      },
    };

    const resumeAdapter = {
      getAuthorizedJob: jobAdapter.getAuthorizedJob,
      async getStudentFacts(requestedUserId: string) {
        return requestedUserId === userId ? savedFacts : [];
      },
      async createResumeVersion(input: {
        jobId: string;
        generatedPayload: { generatedBullets: ResumeVersion['generatedBullets']; match: ResumeVersion['match'] };
        editedBullets: ResumeVersion['editedBullets'];
        factSnapshot: StudentFact[];
      }): Promise<ResumeVersion> {
        const now = '2026-12-14T00:01:00.000Z';
        const version: ResumeVersion = {
          id: crypto.randomUUID(),
          userId,
          jobId: input.jobId,
          generatedBullets: input.generatedPayload.generatedBullets,
          editedBullets: input.editedBullets,
          match: input.generatedPayload.match,
          factSnapshot: input.factSnapshot,
          createdAt: now,
          updatedAt: now,
        };
        resumes.set(version.id, version);
        return version;
      },
      async getOwnResumeVersion(id: string) {
        return resumes.get(id) ?? null;
      },
      async updateOwnResumeEditedBullets(id: string, editedBullets: ResumeVersion['editedBullets']) {
        const current = resumes.get(id);
        if (!current) return null;
        const next = { ...current, editedBullets, updatedAt: '2026-12-14T00:02:00.000Z' };
        resumes.set(id, next);
        return next;
      },
    };

    const imported = await handleImportJob(jsonRequest('/api/jobs/import', {
      ...draft,
      deadlineVerified: true,
      source: 'employer',
      status: 'published',
      createdByUserId: otherUserId,
    }), {
      getUser: async () => ({ id: userId }),
      adapter: jobAdapter,
    });
    expect(imported.status).toBe(200);
    const importedBody = await imported.json();
    const job = importedBody.data as JobPosting;
    expect(job.source).toBe('pasted');
    expect(job.status).toBe('private');
    expect(job.deadlineVerified).toBe(false);
    expect(job.createdByUserId).toBe(userId);
    expect(job.employerId).toBeNull();

    const suggested = await handleSuggestResume(jsonRequest('/api/resume/suggest', { jobId: job.id }), {
      getUser: async () => ({ id: userId }),
      apiKey: 'test-key',
      adapter: resumeAdapter,
      modelCaller: async prompt => {
        modelCalls += 1;
        expect(prompt.userMessage).toContain('Improved web page load time by 40%');
        expect(prompt.userMessage).toContain(factId);
        expect(prompt.userMessage).not.toContain(otherUserId);
        return { ok: true, content: groundedModelJson() };
      },
    });
    expect(suggested.status).toBe(200);
    const version = (await suggested.json()).data as ResumeVersion;
    expect(version.factSnapshot.map(fact => fact.id).sort()).toEqual([factId, metricFactId].sort());
    expect(version.match.gaps).toEqual([
      { requirement: 'Docker', note: 'No saved fact mentions Docker.' },
    ]);
    expect(version.generatedBullets.length).toBeGreaterThan(0);
    for (const bullet of version.generatedBullets) {
      expect(bullet.evidence.length).toBeGreaterThan(0);
      const cited = version.factSnapshot.filter(fact => bullet.evidence.includes(fact.id));
      expect(cited).toHaveLength(bullet.evidence.length);
      expect(verifyBulletGrounding(bullet.text, cited)).toEqual({ valid: true });
    }
    expect(resumes.size).toBe(1);

    const ungrounded = await handleSuggestResume(jsonRequest('/api/resume/suggest', { jobId: job.id }), {
      getUser: async () => ({ id: userId }),
      apiKey: 'test-key',
      adapter: resumeAdapter,
      modelCaller: async () => {
        modelCalls += 1;
        return {
          ok: true,
          content: JSON.stringify({
            matches: [],
            gaps: [],
            suggestedBullets: [{
              text: 'Supervised 12 classmates during the tracker project.',
              evidence: [factId],
              targetsRequirement: 'Leadership',
            }],
          }),
        };
      },
    });
    expect(ungrounded.status).toBe(502);
    const ungroundedBody = await ungrounded.json();
    expect(ungroundedBody.error.code).toBe('UNGROUNDED_EVIDENCE');
    expect(resumes.size).toBe(1);
    expect(modelCalls).toBe(2);

    const limited = await handleSuggestResume(jsonRequest('/api/resume/suggest', { jobId: job.id }), {
      getUser: async () => ({ id: userId }),
      apiKey: 'test-key',
      adapter: resumeAdapter,
      modelCaller: async () => {
        modelCalls += 1;
        return { ok: true, content: groundedModelJson() };
      },
    });
    expect(limited.status).toBe(429);
    expect(modelCalls).toBe(2);

    const editedText = 'Built a typed application tracker with React and TypeScript.';
    const patched = await handlePatchResume(
      version.id,
      jsonRequest(`/api/resume/${version.id}`, {
        editedBullets: version.generatedBullets.map((bullet, index) => ({
          id: bullet.id,
          text: index === 0 ? editedText : bullet.text,
        })),
      }, 'PATCH'),
      { getUser: async () => ({ id: userId }), adapter: resumeAdapter },
    );
    expect(patched.status).toBe(200);

    const reloaded = await handleGetResume(version.id, {
      getUser: async () => ({ id: userId }),
      adapter: resumeAdapter,
    });
    expect(reloaded.status).toBe(200);
    const reloadedVersion = (await reloaded.json()).data as ResumeVersion;
    expect(reloadedVersion.editedBullets[0]?.text).toBe(editedText);
    expect(reloadedVersion.generatedBullets[0]?.text).toBe(version.generatedBullets[0]?.text);
    expect(reloadedVersion.factSnapshot).toEqual(version.factSnapshot);
  });
});

function jsonRequest(path: string, body: unknown, method = 'POST'): Request {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
