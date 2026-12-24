export type NpcType = 'stall_owner' | 'showroom_staff' | 'student' | 'warden' | 'faculty';

export interface NpcSchedule {
  startHour: number;
  endHour: number;
  label: string;
}

export interface DialogueChoice {
  label: string;
  nextNodeId?: string;
  action?: 'open_shop' | 'start_quiz' | 'start_task' | 'claim_tip' | 'close';
  refId?: string;
}

export interface DialogueNode {
  id: string;
  text: string;
  choices: DialogueChoice[];
}

export interface QuizQuestionPublic {
  id: string;
  prompt: string;
  options: string[];
}

export interface QuizDefPublic {
  id: string;
  title: string;
  subject: string;
  passScore: number;
  rewardXp: number;
  rewardMoney: number;
  rewardAttendance: number;
  questions: QuizQuestionPublic[];
}

export interface MiniTaskDefPublic {
  id: string;
  title: string;
  prompt: string;
  codeSnippet?: string;
  options: string[];
  rewardXp: number;
  rewardMoney: number;
}

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  type: NpcType;
  locationId: 'hostel' | 'college' | 'food-street' | 'showroom-hub';
  offsetX: number;
  offsetZ: number;
  yaw: number;
  appearance: {
    shirtColor: number;
    pantsColor?: number;
    skinColor?: number;
    hairColor?: number;
    backpackColor?: number;
  };
  schedule: NpcSchedule;
  dialogueStartId: string;
  dialogue: Record<string, DialogueNode>;
  shopId?: 'canteen' | 'food-street' | 'campus-store';
  quiz?: QuizDefPublic;
  miniTask?: MiniTaskDefPublic;
}

export interface QuestProgressRecord {
  status: 'not_started' | 'in_progress' | 'completed';
  score: number;
}

export interface QuizSubmissionResult {
  questId: string;
  title: string;
  passed: boolean;
  alreadyCompleted: boolean;
  correctCount: number;
  totalQuestions: number;
  score: number;
  rewardXp: number;
  rewardMoney: number;
  rewardAttendance: number;
  feedback: string;
}
