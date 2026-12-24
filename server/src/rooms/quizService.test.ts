import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NpcDef } from '@campus-life/shared';
import { getAnswerBankKeys, gradeMiniTaskSubmission, gradeQuizSubmission } from './quizService.js';

describe('quizService & NPC data integrity', () => {
  it('has matching answer keys for every quiz and mini-task in npcs.json and valid dialogue links', () => {
    const npcs = JSON.parse(readFileSync(join(process.cwd(), 'shared/data/npcs.json'), 'utf8')) as NpcDef[];
    const keys = getAnswerBankKeys();
    expect(npcs.length).toBe(7);

    const deepak = npcs.find((n) => n.name === 'Deepak Gowda Sir');
    const ankur = npcs.find((n) => n.name === 'Ankur Raj Sir');
    expect(deepak?.quiz?.id).toBe('web_dev_quiz');
    expect(ankur?.quiz?.id).toBe('java_oop_quiz');

    for (const npc of npcs) {
      expect(npc.dialogue[npc.dialogueStartId]).toBeDefined();
      for (const node of Object.values(npc.dialogue)) {
        for (const ch of node.choices) {
          if (ch.nextNodeId) expect(npc.dialogue[ch.nextNodeId]).toBeDefined();
        }
      }
      if (npc.quiz) expect(keys.quizzes).toContain(npc.quiz.id);
      if (npc.miniTask) expect(keys.miniTasks).toContain(npc.miniTask.id);
    }
  });

  it('grades quizzes authoritatively and prevents double-farming rewards', () => {
    const failRes = gradeQuizSubmission('web_dev_quiz', [0, 0, 0, 0], undefined);
    expect(failRes?.passed).toBe(false);
    expect(failRes?.rewardXp).toBe(0);

    const passRes = gradeQuizSubmission('web_dev_quiz', [1, 1, 2, 1], undefined);
    expect(passRes?.passed).toBe(true);
    expect(passRes?.score).toBe(100);
    expect(passRes?.rewardXp).toBe(80);
    expect(passRes?.rewardMoney).toBe(120);

    const repeatRes = gradeQuizSubmission('web_dev_quiz', [1, 1, 2, 1], { status: 'completed', score: 100 });
    expect(repeatRes?.passed).toBe(true);
    expect(repeatRes?.alreadyCompleted).toBe(true);
    expect(repeatRes?.rewardXp).toBe(0);
    expect(repeatRes?.rewardMoney).toBe(0);
  });

  it('grades mini-tasks authoritatively', () => {
    const wrong = gradeMiniTaskSubmission('java_oop_task', 2, undefined);
    expect(wrong?.passed).toBe(false);
    expect(wrong?.rewardMoney).toBe(0);

    const ok = gradeMiniTaskSubmission('java_oop_task', 0, undefined);
    expect(ok?.passed).toBe(true);
    expect(ok?.rewardXp).toBe(40);
    expect(ok?.rewardMoney).toBe(60);
  });
});
