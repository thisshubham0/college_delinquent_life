import type {
  MiniTaskDefPublic,
  NpcDef,
  QuestProgressRecord,
  QuizDefPublic,
  QuizSubmissionResult,
  ShopDef,
} from '@campus-life/shared';

export interface NpcModalCallbacks {
  onOpenShop: (shopId: ShopDef['id']) => void;
  onSubmitQuiz: (questId: string, answers: number[]) => void;
  onSubmitTask: (questId: string, selectedIndex: number) => void;
  onDialogueStep: (npcId: string, nodeId: string) => void;
  isConnected: () => boolean;
  onWarnOffline: (msg: string) => void;
  renderIntoModal: (title: string, body: string, contentEl: HTMLElement) => void;
  closeModal: () => void;
}

export function renderNpcDialogue(
  npc: NpcDef,
  nodeId: string,
  quests: Record<string, QuestProgressRecord>,
  cb: NpcModalCallbacks
): void {
  const node = npc.dialogue[nodeId] ?? npc.dialogue[npc.dialogueStartId];
  if (!node) return;
  if (cb.isConnected()) {
    cb.onDialogueStep(npc.id, node.id);
  }

  const wrap = document.createElement('div');
  wrap.className = 'npc-modal-body';

  const meta = document.createElement('div');
  meta.className = 'npc-meta-row';
  const quizDone = npc.quiz && quests[npc.quiz.id]?.status === 'completed';
  const taskDone = npc.miniTask && quests[npc.miniTask.id]?.status === 'completed';
  const badges: string[] = [`${npc.role} · ${npc.schedule.label}`];
  if (quizDone) badges.push(`Quiz Passed (${quests[npc.quiz!.id].score}%)`);
  if (taskDone) badges.push('Task Done');
  meta.textContent = badges.join(' • ');
  wrap.appendChild(meta);

  const choicesBox = document.createElement('div');
  choicesBox.className = 'npc-choices';
  for (const ch of node.choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'npc-choice-btn';
    btn.textContent = ch.label;
    btn.addEventListener('click', () => {
      if (ch.action === 'close') {
        cb.closeModal();
      } else if (ch.action === 'open_shop' && (ch.refId || npc.shopId)) {
        cb.onOpenShop((ch.refId ?? npc.shopId) as ShopDef['id']);
      } else if (ch.action === 'start_quiz' && npc.quiz) {
        renderQuizModal(npc, npc.quiz, quests, cb);
      } else if (ch.action === 'start_task' && npc.miniTask) {
        renderMiniTaskModal(npc, npc.miniTask, quests, cb);
      } else if (ch.nextNodeId) {
        renderNpcDialogue(npc, ch.nextNodeId, quests, cb);
      } else {
        cb.closeModal();
      }
    });
    choicesBox.appendChild(btn);
  }
  wrap.appendChild(choicesBox);

  cb.renderIntoModal(npc.name, node.text, wrap);
}

export function renderQuizModal(
  npc: NpcDef,
  quiz: QuizDefPublic,
  quests: Record<string, QuestProgressRecord>,
  cb: NpcModalCallbacks
): void {
  const wrap = document.createElement('div');
  wrap.className = 'quiz-wrap';

  const prior = quests[quiz.id];
  const info = document.createElement('div');
  info.className = 'npc-meta-row';
  info.textContent =
    prior?.status === 'completed'
      ? `Already passed (best: ${prior.score}%) · Practice mode`
      : `Pass ≥ ${quiz.passScore}% to earn +${quiz.rewardXp} XP, +₹${quiz.rewardMoney}, +${quiz.rewardAttendance}% Att.`;
  wrap.appendChild(info);

  const selected = new Array<number>(quiz.questions.length).fill(-1);

  quiz.questions.forEach((q, qi) => {
    const qBox = document.createElement('div');
    qBox.className = 'quiz-question';

    const prompt = document.createElement('div');
    prompt.className = 'quiz-q-title';
    prompt.textContent = `${qi + 1}. ${q.prompt}`;
    qBox.appendChild(prompt);

    const opts = document.createElement('div');
    opts.className = 'quiz-options';
    q.options.forEach((optText, oi) => {
      const label = document.createElement('label');
      label.className = 'quiz-option';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = `quiz_${qi}`;
      radio.value = String(oi);
      radio.addEventListener('change', () => {
        selected[qi] = oi;
      });
      const span = document.createElement('span');
      span.textContent = optText;
      label.append(radio, span);
      opts.appendChild(label);
    });
    qBox.appendChild(opts);
    wrap.appendChild(qBox);
  });

  const submitRow = document.createElement('div');
  submitRow.className = 'quiz-submit-row';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'mini-btn';
  backBtn.textContent = 'Back';
  backBtn.addEventListener('click', () => renderNpcDialogue(npc, npc.dialogueStartId, quests, cb));

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'primary-btn';
  submitBtn.textContent = 'Submit to Server';
  submitBtn.addEventListener('click', () => {
    if (selected.some((v) => v < 0)) {
      cb.onWarnOffline('Please answer all questions before submitting.');
      return;
    }
    if (!cb.isConnected()) {
      cb.onWarnOffline('Join or create a room so the server can grade your quiz and save XP/₹ rewards.');
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Grading…';
    cb.onSubmitQuiz(quiz.id, selected);
  });

  submitRow.append(backBtn, submitBtn);
  wrap.appendChild(submitRow);

  cb.renderIntoModal(`${quiz.title} — ${npc.name}`, quiz.subject, wrap);
}

export function renderMiniTaskModal(
  npc: NpcDef,
  task: MiniTaskDefPublic,
  quests: Record<string, QuestProgressRecord>,
  cb: NpcModalCallbacks
): void {
  const wrap = document.createElement('div');
  wrap.className = 'quiz-wrap';

  const prior = quests[task.id];
  const info = document.createElement('div');
  info.className = 'npc-meta-row';
  info.textContent =
    prior?.status === 'completed'
      ? 'Completed · Practice mode'
      : `Reward: +${task.rewardXp} XP, +₹${task.rewardMoney}`;
  wrap.appendChild(info);

  if (task.codeSnippet) {
    const pre = document.createElement('pre');
    pre.className = 'task-code mono';
    pre.textContent = task.codeSnippet;
    wrap.appendChild(pre);
  }

  let picked = -1;
  const opts = document.createElement('div');
  opts.className = 'quiz-options';
  task.options.forEach((optText, oi) => {
    const label = document.createElement('label');
    label.className = 'quiz-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `task_${task.id}`;
    radio.value = String(oi);
    radio.addEventListener('change', () => {
      picked = oi;
    });
    const span = document.createElement('span');
    span.textContent = optText;
    label.append(radio, span);
    opts.appendChild(label);
  });
  wrap.appendChild(opts);

  const submitRow = document.createElement('div');
  submitRow.className = 'quiz-submit-row';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'mini-btn';
  backBtn.textContent = 'Back';
  backBtn.addEventListener('click', () => renderNpcDialogue(npc, npc.dialogueStartId, quests, cb));

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'primary-btn';
  submitBtn.textContent = 'Submit Answer';
  submitBtn.addEventListener('click', () => {
    if (picked < 0) {
      cb.onWarnOffline('Pick an answer first.');
      return;
    }
    if (!cb.isConnected()) {
      cb.onWarnOffline('Join or create a room so the server can grade your task and save XP/₹ rewards.');
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking…';
    cb.onSubmitTask(task.id, picked);
  });

  submitRow.append(backBtn, submitBtn);
  wrap.appendChild(submitRow);

  cb.renderIntoModal(`${task.title} — ${npc.name}`, task.prompt, wrap);
}

export function renderQuizResultModal(
  result: QuizSubmissionResult,
  renderIntoModal: (title: string, body: string, contentEl: HTMLElement) => void
): void {
  const box = document.createElement('div');
  box.className = `result-banner ${result.passed ? 'pass' : 'fail'}`;
  box.innerHTML =
    `<strong>Score: ${result.correctCount}/${result.totalQuestions} (${result.score}%)</strong>` +
    (result.rewardXp > 0 || result.rewardMoney > 0 || result.rewardAttendance > 0
      ? `<div>Rewards granted: +${result.rewardXp} XP · +₹${result.rewardMoney}` +
        (result.rewardAttendance > 0 ? ` · +${result.rewardAttendance}% Att.` : '') +
        `</div>`
      : '');
  renderIntoModal(result.passed ? `Passed: ${result.title}` : `Try Again: ${result.title}`, result.feedback, box);
}
