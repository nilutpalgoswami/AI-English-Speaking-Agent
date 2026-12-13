import React, { useMemo, useState } from 'react';
import { ArrowRight, BriefcaseBusiness, Coffee, Compass, GraduationCap, MessageCircle, Mic, Sparkles, Target } from 'lucide-react';
import { LearningLevel } from '../types';

export interface RoleplayMission {
  id: string;
  title: string;
  category: string;
  level: LearningLevel;
  scenario: string;
  role: string;
  goals: string[];
  starterPhrases: string[];
  prompt: string;
  estimatedMinutes: number;
}

const MISSIONS: RoleplayMission[] = [
  {
    id: 'a1-cafe',
    title: 'Order at a café',
    category: 'Everyday English',
    level: 'level0',
    scenario: 'You are visiting a café and want to order a drink and a snack politely.',
    role: 'Friendly café assistant',
    goals: ['Greet the assistant', 'Order one drink and one snack', 'Say thank you'],
    starterPhrases: ['Hello, can I have…?', 'I would like…', 'How much is it?'],
    prompt: 'Roleplay a simple café visit with the learner. You are the friendly café assistant. Ask one short question at a time. Help the learner order one drink and one snack, ask the price, and finish politely. Keep the language at A1 and allow brief Assamese help only if they get stuck. Do not give the full answer before they try.',
    estimatedMinutes: 4,
  },
  {
    id: 'a1-friend',
    title: 'Meet a new friend',
    category: 'Everyday English',
    level: 'level0',
    scenario: 'Start a friendly conversation with someone new at a school or community event.',
    role: 'A new friendly acquaintance',
    goals: ['Introduce yourself', 'Ask two simple questions', 'Share one interest'],
    starterPhrases: ['My name is…', 'Where are you from?', 'I enjoy…'],
    prompt: 'Roleplay meeting a new friend in a safe school or community setting. You are friendly and curious. Ask one simple question at a time and help the learner introduce themselves, ask two questions, and share an interest. Use A1 English and concise prompts.',
    estimatedMinutes: 4,
  },
  {
    id: 'a2-directions',
    title: 'Ask for directions',
    category: 'Travel & community',
    level: 'level1',
    scenario: 'You are in an unfamiliar town and need to find the public library.',
    role: 'Helpful local resident',
    goals: ['Explain where you want to go', 'Ask two follow-up questions', 'Confirm the route'],
    starterPhrases: ['Excuse me, how can I get to…?', 'Is it far from here?', 'Should I turn left or right?'],
    prompt: 'Roleplay a polite directions conversation. You are a helpful local resident. Give information one step at a time. The learner must ask for the library, ask follow-up questions, and repeat the route in their own words. Use A2 English.',
    estimatedMinutes: 5,
  },
  {
    id: 'a2-return',
    title: 'Exchange an item politely',
    category: 'Everyday English',
    level: 'level1',
    scenario: 'You bought a notebook, but the pages are damaged. Ask the shop assistant for an exchange.',
    role: 'Patient shop assistant',
    goals: ['Explain the problem', 'Use a polite request', 'Agree on a solution'],
    starterPhrases: ['I bought this yesterday.', 'There is a problem with…', 'Could I exchange it?'],
    prompt: 'Roleplay a polite shop exchange. You are the shop assistant. Ask clarifying questions, stay realistic and kind, and guide the learner to explain the problem and request an exchange. Use A2 English and one question at a time.',
    estimatedMinutes: 5,
  },
  {
    id: 'b1-story',
    title: 'Tell a memorable story',
    category: 'Fluency & storytelling',
    level: 'level2',
    scenario: 'Tell a friend about a memorable day, including what happened first, next, and finally.',
    role: 'Interested friend',
    goals: ['Use at least three past-tense verbs', 'Sequence events clearly', 'Add one feeling or reaction'],
    starterPhrases: ['At first…', 'After that…', 'The best part was…'],
    prompt: 'Roleplay as an interested friend listening to a memorable-day story. Ask open follow-up questions that help the learner sequence events and use past-tense verbs. After the learner finishes, offer one concise correction and one natural vocabulary upgrade. Use B1 English.',
    estimatedMinutes: 6,
  },
  {
    id: 'b1-problem',
    title: 'Explain a problem clearly',
    category: 'Communication',
    level: 'level2',
    scenario: 'Explain to a teacher that a group project is delayed and propose a practical next step.',
    role: 'Supportive teacher',
    goals: ['Explain what happened', 'Use because / so / although', 'Suggest a solution'],
    starterPhrases: ['The main issue is…', 'This happened because…', 'I suggest that we…'],
    prompt: 'Roleplay a calm conversation with a supportive teacher about a delayed group project. Ask the learner what happened, why it happened, and what they propose next. Encourage clear connectors and a practical solution. Give concise feedback after the learner responds.',
    estimatedMinutes: 6,
  },
  {
    id: 'b2-opinion',
    title: 'Discuss online learning',
    category: 'Opinions & discussion',
    level: 'level3',
    scenario: 'Discuss the benefits and limitations of online learning with a classmate.',
    role: 'Thoughtful classmate',
    goals: ['Present a clear opinion', 'Give two reasons and an example', 'Respond to a different viewpoint'],
    starterPhrases: ['From my perspective…', 'One advantage is…', 'I see your point, however…'],
    prompt: 'Roleplay an engaged classmate in a balanced discussion about online learning. Ask for the learner’s view, challenge one point respectfully, and invite a real example. Evaluate clarity, argument structure, and natural phrasing after the exchange. Use B2 English.',
    estimatedMinutes: 7,
  },
  {
    id: 'b2-presentation',
    title: 'Present a project idea',
    category: 'Presentations',
    level: 'level3',
    scenario: 'Pitch a practical school or community project and answer questions from a panel.',
    role: 'Curious project reviewer',
    goals: ['Explain the problem and idea', 'Describe two benefits', 'Answer two follow-up questions'],
    starterPhrases: ['The problem I want to solve is…', 'My proposal is…', 'The main benefit would be…'],
    prompt: 'Act as a curious but fair reviewer listening to a short project pitch. Ask the learner to explain the problem, proposal, and benefits, then ask two concise follow-up questions. Give feedback on structure, clarity, and persuasive language without writing the pitch for them.',
    estimatedMinutes: 7,
  },
  {
    id: 'c1-debate',
    title: 'Lead a balanced debate',
    category: 'Advanced communication',
    level: 'level4',
    scenario: 'Discuss whether technology improves the quality of education, considering competing perspectives.',
    role: 'Well-informed discussion partner',
    goals: ['Qualify a position', 'Acknowledge a counterargument', 'Reach a nuanced conclusion'],
    starterPhrases: ['A more nuanced view would be…', 'That argument is valid to an extent…', 'The evidence suggests…'],
    prompt: 'Be a well-informed, respectful discussion partner in a nuanced debate about technology and education. Ask the learner to qualify claims, acknowledge a counterargument, and conclude carefully. Use C1 vocabulary naturally, but do not dominate the discussion. Give brief feedback on precision and nuance.',
    estimatedMinutes: 8,
  },
  {
    id: 'c2-negotiate',
    title: 'Negotiate a collaboration',
    category: 'Advanced communication',
    level: 'level5',
    scenario: 'Agree on roles, deadlines, and expectations for a collaborative project.',
    role: 'Constructive project partner',
    goals: ['Clarify priorities', 'Negotiate one disagreement', 'Summarise a shared agreement'],
    starterPhrases: ['Could we clarify the priorities?', 'A workable compromise might be…', 'To summarise our agreement…'],
    prompt: 'Roleplay a constructive, sophisticated project partner negotiating the details of a collaboration. Introduce one reasonable disagreement and invite the learner to clarify priorities, propose a compromise, and summarise the agreement. Assess precision, diplomacy, and flexibility after the conversation.',
    estimatedMinutes: 8,
  },
];

const LEVEL_ORDER: Record<LearningLevel, number> = {
  level0: 1, level1: 2, level2: 3, level3: 4, level4: 5, level5: 6,
};
const CEFR: Record<LearningLevel, string> = {
  level0: 'A1', level1: 'A2', level2: 'B1', level3: 'B2', level4: 'C1', level5: 'C2',
};

interface RoleplayMissionsViewProps {
  currentLevel: LearningLevel;
  onStartMission: (mission: RoleplayMission) => void;
}

export const RoleplayMissionsView: React.FC<RoleplayMissionsViewProps> = ({
  currentLevel,
  onStartMission,
}) => {
  const [showAllLevels, setShowAllLevels] = useState(false);
  const currentOrder = LEVEL_ORDER[currentLevel];
  const visibleMissions = useMemo(() => MISSIONS.filter((mission) =>
    showAllLevels || LEVEL_ORDER[mission.level] <= currentOrder + 1
  ), [showAllLevels, currentOrder]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <header className="rounded-3xl border border-teal-200/80 dark:border-teal-900/70 bg-gradient-to-br from-teal-50 via-white to-cyan-50 dark:from-teal-950/50 dark:via-[#111822] dark:to-cyan-950/30 p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-teal-100 dark:bg-teal-900/70 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-teal-800 dark:text-teal-200"><Target className="h-3.5 w-3.5" /> Speak with a purpose</span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Roleplay Missions</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Practise real conversations with a clear mission. Linguora plays the other person, adapts to your level, and helps you complete the communication goal aloud.</p>
          </div>
          <div className="rounded-2xl border border-white dark:border-slate-700 bg-white/90 dark:bg-slate-900/80 p-4 min-w-[150px]">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Your current level</p>
            <p className="mt-1 text-3xl font-bold text-teal-700 dark:text-teal-300">{CEFR[currentLevel]}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">CEFR-aligned practice</p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Choose your next mission</h2><p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Your level and one stretch level are shown by default.</p></div>
        <button type="button" onClick={() => setShowAllLevels((value) => !value)} className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200">{showAllLevels ? 'Show recommended levels' : 'Explore all levels'}</button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {visibleMissions.map((mission) => (
          <article key={mission.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111822] p-5 shadow-sm flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 flex items-center justify-center text-teal-700 dark:text-teal-300 shrink-0">
                  {mission.category.includes('Everyday') ? <Coffee className="h-5 w-5" /> : mission.category.includes('Travel') ? <Compass className="h-5 w-5" /> : mission.category.includes('Presentations') ? <GraduationCap className="h-5 w-5" /> : mission.category.includes('Advanced') ? <BriefcaseBusiness className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">{mission.category}</span>
                  <h3 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{mission.title}</h3>
                </div>
              </div>
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">{CEFR[mission.level]}</span>
            </div>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{mission.scenario}</p>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">Mission goals</p>
              <ul className="space-y-1.5">
                {mission.goals.map((goal) => <li key={goal} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"><span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-teal-600 shrink-0" />{goal}</li>)}
              </ul>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Helpful starters</p>
              <div className="mt-2 flex flex-wrap gap-1.5">{mission.starterPhrases.map((phrase) => <span key={phrase} className="rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300">{phrase}</span>)}</div>
            </div>
            <div className="mt-auto flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> About {mission.estimatedMinutes} min</span>
              <button type="button" onClick={() => onStartMission(mission)} className="min-h-[42px] rounded-xl bg-teal-700 hover:bg-teal-800 px-4 text-xs font-semibold text-white inline-flex items-center gap-2"><Mic className="h-3.5 w-3.5" /> Start speaking mission <ArrowRight className="h-3.5 w-3.5" /></button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
