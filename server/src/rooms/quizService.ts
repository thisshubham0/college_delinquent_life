import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QuizSubmissionResult, QuestProgressRecord } from '@campus-life/shared';

interface QuizAnswerEntry {
  title: string;
  correctIndices: number[];
  passScore: number;
  rewardXp: number;
  rewardMoney: number;
  rewardAttendance: number;
}

interface MiniTaskAnswerEntry {
  title: string;
  correctIndex: number;
  rewardXp: number;
  rewardMoney: number;
}

interface AnswerBank {
  quizzes: Record<string, QuizAnswerEntry>;
  miniTasks: Record<string, MiniTaskAnswerEntry>;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
let cachedBank: AnswerBank | null = null;

function loadBank(): AnswerBank {
  if (cachedBank) return cachedBank;
  const candidates = [
    join(__dirname, '..', 'data', 'quizAnswers.json'),
    join(__dirname, '..', '..', 'src', 'data', 'quizAnswers.json'),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      cachedBank = JSON.parse(readFileSync(path, 'utf8')) as AnswerBank;
      return cachedBank;
    }
  }
  throw new Error('Could not locate server/src/data/quizAnswers.json');
}

export function gradeQuizSubmission(
  questId: string,
  answers: readonly number[],
  existingProgress: QuestProgressRecord | undefined
): QuizSubmissionResult | null {
  const entry = loadBank().quizzes[questId];
  if (!entry) return null;

  const total = entry.correctIndices.length;
  let correctCount = 0;
  for (let i = 0; i < total; i++) {
    if (answers[i] === entry.correctIndices[i]) correctCount++;
  }

  const score = Math.round((correctCount / Math.max(1, total)) * 100);
  const passed = score >= entry.passScore;
  const alreadyCompleted = existingProgress?.status === 'completed';

  const grantReward = passed && !alreadyCompleted;
  return {
    questId,
    title: entry.title,
    passed,
    alreadyCompleted,
    correctCount,
    totalQuestions: total,
    score,
    rewardXp: grantReward ? entry.rewardXp : 0,
    rewardMoney: grantReward ? entry.rewardMoney : 0,
    rewardAttendance: grantReward ? entry.rewardAttendance : 0,
    feedback: passed
      ? alreadyCompleted
        ? `Passed again (${correctCount}/${total}, ${score}%). Reward was already claimed.`
        : `Great work! ${correctCount}/${total} (${score}%) — earned +${entry.rewardXp} XP, +₹${entry.rewardMoney}, +${entry.rewardAttendance}% attendance!`
      : `Scored ${correctCount}/${total} (${score}%). You need ${entry.passScore}% to pass — revise and try again!`,
  };
}

export function gradeMiniTaskSubmission(
  questId: string,
  selectedIndex: number,
  existingProgress: QuestProgressRecord | undefined
): QuizSubmissionResult | null {
  const entry = loadBank().miniTasks[questId];
  if (!entry) return null;

  const passed = selectedIndex === entry.correctIndex;
  const alreadyCompleted = existingProgress?.status === 'completed';
  const grantReward = passed && !alreadyCompleted;

  return {
    questId,
    title: entry.title,
    passed,
    alreadyCompleted,
    correctCount: passed ? 1 : 0,
    totalQuestions: 1,
    score: passed ? 100 : 0,
    rewardXp: grantReward ? entry.rewardXp : 0,
    rewardMoney: grantReward ? entry.rewardMoney : 0,
    rewardAttendance: 0,
    feedback: passed
      ? alreadyCompleted
        ? `Correct again! Reward was already claimed.`
        : `Spot on! Earned +${entry.rewardXp} XP and +₹${entry.rewardMoney}!`
      : `Not quite right — give it another look and try again!`,
  };
}

export function getAnswerBankKeys(): { quizzes: string[]; miniTasks: string[] } {
  const bank = loadBank();
  return {
    quizzes: Object.keys(bank.quizzes),
    miniTasks: Object.keys(bank.miniTasks),
  };
}
