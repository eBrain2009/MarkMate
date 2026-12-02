import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
} from './audioPcm';
import {
  buildEnglishExaminerSystemInstruction,
  formatExamClock,
  getSpeakingPreset,
  mergeTranscriptTurn,
  sanitizeSpeakingEvaluation,
} from './speaking';

test('buildEnglishExaminerSystemInstruction enforces strict English-only oral exam prompt', () => {
  const preset = getSpeakingPreset('cambridge_0510');
  const instruction = buildEnglishExaminerSystemInstruction({
    id: 'script-1',
    examBoardId: preset.id,
    examBoardLabel: preset.label,
    examCode: preset.examCode,
    topicTitle: 'Environmental Responsibility',
    part1Warmup: ['Tell me about your hometown.'],
    part2CueCard: 'Describe a local environmental project.',
    part2Bullets: ['What the project did', 'Why it mattered'],
    part3Discussion: ['Should schools require volunteering?'],
    rubricCriteria: preset.rubricCriteria,
    totalMarks: preset.totalMarks,
    sources: [],
  });

  assert.match(instruction, /STRICTLY IN ENGLISH ONLY/);
  assert.match(instruction, /Environmental Responsibility/);
  assert.match(instruction, /Part 1/);
  assert.match(instruction, /Part 2/);
  assert.match(instruction, /Part 3/);
});

test('mergeTranscriptTurn joins consecutive chunks from same speaker and splits speaker switches', () => {
  let turns = mergeTranscriptTurn([], 'examiner', 'Good morning.', 1);
  turns = mergeTranscriptTurn(turns, 'examiner', 'How are you today?', 2);
  turns = mergeTranscriptTurn(turns, 'candidate', 'I am doing well, thank you.', 5);

  assert.equal(turns.length, 2);
  assert.equal(turns[0].text, 'Good morning. How are you today?');
  assert.equal(turns[1].speaker, 'candidate');
  assert.equal(turns[1].timestampSec, 5);
});

test('sanitizeSpeakingEvaluation clamps marks to rubric limits and totals overall marks', () => {
  const preset = getSpeakingPreset('cambridge_0510');
  const result = sanitizeSpeakingEvaluation(
    {
      cefrBand: 'B2+',
      overallVerdict: 'Clear fluency and strong vocabulary.',
      criteria: [
        {
          criterion: 'Structure',
          awarded: 99,
          max: 10,
          evidenceQuote: 'Used conditionals naturally.',
          examinerFeedback: 'Solid tense consistency.',
        },
        {
          criterion: 'Vocabulary',
          awarded: -4,
          max: 10,
          evidenceQuote: 'Limited idioms.',
          examinerFeedback: 'Use more precise collocations.',
        },
        {
          criterion: 'Development & Fluency',
          awarded: 8,
          max: 10,
          evidenceQuote: 'Well-developed answers.',
          examinerFeedback: 'Good pacing.',
        },
      ],
      strengths: ['Confident pace'],
      improvements: ['Expand Part 3 examples'],
    },
    preset.rubricCriteria
  );

  assert.equal(result.criteria[0].awarded, 10);
  assert.equal(result.criteria[1].awarded, 0);
  assert.equal(result.criteria[2].awarded, 8);
  assert.equal(result.overallAwarded, 18);
  assert.equal(result.overallMax, 30);
});

test('formatExamClock formats elapsed seconds as MM:SS', () => {
  assert.equal(formatExamClock(0), '00:00');
  assert.equal(formatExamClock(75), '01:15');
});

test('float32ToPcm16Base64 and pcm16Base64ToFloat32 preserve PCM samples accurately', () => {
  const input = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const b64 = float32ToPcm16Base64(input);
  const output = pcm16Base64ToFloat32(b64);

  assert.equal(output.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(output[i] - input[i]) < 0.001);
  }
});

test('computeRmsLevel returns bounded 0..100 integer audio meter value', () => {
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0])), 0);
  assert.equal(computeRmsLevel(new Float32Array([1, -1, 1, -1])), 100);
});
