import { afterEach, describe, expect, it } from 'vitest';
import {
  RESUME_SUGGESTIONS_PER_HOUR,
  consumeResumeSuggestion,
  resetResumeSuggestionLimitForTests,
  setResumeSuggestionLimitForTests,
} from './resume-rate-limit';

describe('resume suggestion rate limit', () => {
  afterEach(() => {
    resetResumeSuggestionLimitForTests();
  });

  it('allows the configured number of calls per user and blocks the next one', () => {
    setResumeSuggestionLimitForTests(2);
    expect(consumeResumeSuggestion('student-a').ok).toBe(true);
    expect(consumeResumeSuggestion('student-a').ok).toBe(true);
    expect(consumeResumeSuggestion('student-a').ok).toBe(false);
    expect(consumeResumeSuggestion('student-b').ok).toBe(true);
  });

  it('starts at 10 suggestions per hour', () => {
    expect(RESUME_SUGGESTIONS_PER_HOUR).toBe(10);
  });
});
