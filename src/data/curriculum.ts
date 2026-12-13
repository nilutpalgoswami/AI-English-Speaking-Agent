import { LearningLevel, TopicInfo } from '../types';

export interface LevelMeta {
  id: LearningLevel;
  label: string;
  shortLabel: string;
  description: string;
  defaultSpeed: number;
  focus: string;
}

export const LEARNING_LEVELS: LevelMeta[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    shortLabel: 'Beginner',
    description: 'Simple everyday English, unhurried pace, basic words, and warm guidance.',
    defaultSpeed: 0.85,
    focus: 'Everyday words & simple sentences',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    shortLabel: 'Intermediate',
    description: 'Natural daily conversations, smooth sentence formation, and gentle grammar fixes.',
    defaultSpeed: 1.0,
    focus: 'Daily flow, tenses & prepositions',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    shortLabel: 'Advanced',
    description: 'Fluent discussions, expressive idioms, nuanced opinions, and thoughtful debates.',
    defaultSpeed: 1.05,
    focus: 'Nuance, idioms & articulate opinions',
  },
  {
    id: 'professional',
    label: 'Professional',
    shortLabel: 'Professional',
    description: 'Job interviews, presentations, workplace communication, and public speaking.',
    defaultSpeed: 1.0,
    focus: 'Interviews, leadership & crisp structure',
  },
];

export const AI_VOICES = [
  { id: 'Zephyr', label: 'Zephyr', style: 'Warm & encouraging' },
  { id: 'Kore', label: 'Kore', style: 'Clear & articulate' },
  { id: 'Puck', label: 'Puck', style: 'Friendly & upbeat' },
  { id: 'Charon', label: 'Charon', style: 'Calm & steady' },
];

export const CONVERSATION_TOPICS: TopicInfo[] = [
  {
    id: 'daily-life',
    name: 'Daily Life',
    tagline: 'Morning routines, food, weather, and everyday stories',
    starterQuestion: 'Walk me through your morning today—what did you do first?',
    samplePhrases: ['Usually I wake up around...', 'This morning I ended up...', 'My favorite part of the day is...'],
    recommendedLevel: 'beginner',
  },
  {
    id: 'school',
    name: 'School',
    tagline: 'Classes, teachers, exams, campus memories, and study habits',
    starterQuestion: 'Which subject do you enjoy learning the most, and why?',
    samplePhrases: ['I find it interesting because...', 'Last semester I worked on...', 'I want to get better at...'],
    recommendedLevel: 'beginner',
  },
  {
    id: 'friends',
    name: 'Friends',
    tagline: 'Hanging out, making new friends, and fun weekend plans',
    starterQuestion: 'What do you and your closest friends usually do when you meet up?',
    samplePhrases: ['We usually catch up over tea...', 'One thing I admire about them is...', 'Last weekend we decided to...'],
    recommendedLevel: 'beginner',
  },
  {
    id: 'family',
    name: 'Family',
    tagline: 'Home traditions, festivals, cooking together, and loved ones',
    starterQuestion: 'Tell me about a family tradition or meal you really love.',
    samplePhrases: ['In my family, we always...', 'During Bihu or festivals, we...', 'I look up to my...'],
    recommendedLevel: 'beginner',
  },
  {
    id: 'shopping',
    name: 'Shopping',
    tagline: 'Markets, bargaining, comparing products, and online orders',
    starterQuestion: 'Do you prefer shopping at local markets or ordering online?',
    samplePhrases: ['Could you show me a different size?', 'I was looking for something durable...', 'It turned out to be great value...'],
    recommendedLevel: 'beginner',
  },
  {
    id: 'travel',
    name: 'Travel',
    tagline: 'Dream destinations, road trips, airports, and local culture',
    starterQuestion: 'If you could travel anywhere next month, where would you go first?',
    samplePhrases: ['I have always wanted to visit...', 'The most memorable trip I took was...', 'What stood out to me was...'],
    recommendedLevel: 'intermediate',
  },
  {
    id: 'sports',
    name: 'Sports',
    tagline: 'Cricket, football, badminton, fitness, and favorite matches',
    starterQuestion: 'Which sport do you love playing or watching, and what makes it exciting?',
    samplePhrases: ['What a close match that was...', 'I try to stay active by...', 'Teamwork makes a huge difference...'],
    recommendedLevel: 'intermediate',
  },
  {
    id: 'movies',
    name: 'Movies',
    tagline: 'Film reviews, web series, storytelling, and memorable scenes',
    starterQuestion: 'What is the last movie or series that really stayed with you?',
    samplePhrases: ['The plot kept me hooked because...', 'The lead performance was genuinely moving...', 'I would definitely recommend it to...'],
    recommendedLevel: 'intermediate',
  },
  {
    id: 'technology',
    name: 'Technology',
    tagline: 'Smartphones, AI, social media habits, and the future of work',
    starterQuestion: 'How has technology made your everyday life easier—or more distracting?',
    samplePhrases: ['On one hand, it saves time...', 'I am curious about how AI will...', 'Setting digital boundaries helps me...'],
    recommendedLevel: 'advanced',
  },
  {
    id: 'business',
    name: 'Business',
    tagline: 'Startups, careers, leadership, meetings, and pitching ideas',
    starterQuestion: 'If you could launch a small business in your city, what problem would it solve?',
    samplePhrases: ['Our primary goal is to...', 'From a customer perspective...', 'To scale sustainably, we would need...'],
    recommendedLevel: 'professional',
  },
  {
    id: 'general-knowledge',
    name: 'General Knowledge',
    tagline: 'History, science, global news, culture, and big curious questions',
    starterQuestion: 'What is a fascinating fact or historical moment you learned recently?',
    samplePhrases: ['What surprised me most was...', 'Looking at it from another angle...', 'In the long run, that changed...'],
    recommendedLevel: 'advanced',
  },
];

export const ANGLO_ASSAMESE_EXAMPLES = [
  { label: 'Past tense fix', text: 'Yesterday I go market and buy fresh vegetables.' },
  { label: 'Assamese confidence', text: 'Moi English kobo nuwaru, kintu xikibo bisaru.' },
  { label: 'Anglo-Assamese mix', text: 'Moi school goisil yesterday, aru aji mur mood bhal nai.' },
  { label: 'Ask for guidance', text: 'Moi English improve koribo bisaru. What should I do etiya?' },
];

export const PRONUNCIATION_DRILLS: {
  id: string;
  level: LearningLevel;
  focus: string;
  sentence: string;
  tip: string;
}[] = [
  {
    id: 'p1',
    level: 'beginner',
    focus: 'Clear "th" & vowel rhythm',
    sentence: 'I think this Thursday weather is really warm and pleasant.',
    tip: 'Place the tip of your tongue gently between your front teeth for "think" and "this".',
  },
  {
    id: 'p2',
    level: 'beginner',
    focus: 'V vs W distinction',
    sentence: 'We visited a very peaceful village near the wide river.',
    tip: 'For "V", lightly touch your upper teeth to your lower lip; for "W", round your lips into a small circle.',
  },
  {
    id: 'p3',
    level: 'intermediate',
    focus: 'Word stress & past tense -ed',
    sentence: 'She planned an unforgettable trip and photographed every mountain sunrise.',
    tip: 'Pronounce "planned" with a crisp /d/ ending and stress the third syllable of "un-for-GET-ta-ble".',
  },
  {
    id: 'p4',
    level: 'intermediate',
    focus: 'S vs SH clarity',
    sentence: 'She surely sells fresh seasonal snacks at the sunny station shop.',
    tip: 'Round your lips slightly forward for "sh" (/ʃ/) and keep them relaxed for "s" (/s/).',
  },
  {
    id: 'p5',
    level: 'advanced',
    focus: 'Connected speech & intonation',
    sentence: 'Although the schedule shifted unexpectedly, our team delivered thorough results.',
    tip: 'Link "shifted unexpectedly" smoothly and let your voice rise slightly before the comma.',
  },
  {
    id: 'p6',
    level: 'professional',
    focus: 'Executive pacing & articulation',
    sentence: 'Our quarterly strategy prioritizes sustainable growth, transparent communication, and measurable impact.',
    tip: 'Pause briefly after each comma and articulate the final consonants in "growth" and "impact".',
  },
];

export const INTERVIEW_TRACKS = [
  {
    id: 'hr-general',
    role: 'General & HR Interview',
    summary: 'Tell me about yourself, strengths, weaknesses, and career goals.',
    starterQuestions: [
      'Tell me about yourself and what motivates you in your career.',
      'Describe a challenge you faced recently and how you handled it.',
      'Why do you think you would be a strong fit for this role?',
    ],
  },
  {
    id: 'software-tech',
    role: 'Software & Tech Role',
    summary: 'Project walk-throughs, problem-solving, collaboration, and system trade-offs.',
    starterQuestions: [
      'Walk me through a technical project you are proud of building.',
      'How do you debug an issue when the root cause is not immediately obvious?',
      'Tell me about a time you explained a technical decision to a non-technical teammate.',
    ],
  },
  {
    id: 'university-scholarship',
    role: 'University & Scholarship',
    summary: 'Academic ambitions, leadership stories, community impact, and study plans.',
    starterQuestions: [
      'Why have you chosen this field of study, and what impact do you hope to create?',
      'Tell me about a leadership experience that shaped how you work with others.',
      'How do you stay disciplined when juggling multiple academic deadlines?',
    ],
  },
  {
    id: 'client-leadership',
    role: 'Management & Client Pitch',
    summary: 'Handling difficult clients, presenting KPIs, and leading cross-functional teams.',
    starterQuestions: [
      'How do you align stakeholders when two teams have competing priorities?',
      'Tell me about a time you turned around an unhappy client or tough deadline.',
      'How would you present a complex quarterly update in two minutes?',
    ],
  },
];

export const STARTER_VOCABULARY: Record<
  LearningLevel,
  { word: string; phonetic: string; meaning: string; assameseMeaning: string; example: string }[]
> = {
  beginner: [
    {
      word: 'Confident',
      phonetic: '/ˈkɒn.fɪ.dənt/',
      meaning: 'Feeling sure about your own abilities.',
      assameseMeaning: 'Atmabishwasi (nijor uporot bishwas thoka)',
      example: 'I feel more confident when I practice English every morning.',
    },
    {
      word: 'Catch up',
      phonetic: '/kætʃ ʌp/',
      meaning: 'To talk with someone you have not seen for a while and share news.',
      assameseMeaning: 'Bahu dinor pisot kotha pata / khobor lua',
      example: 'Let us meet for tea this evening and catch up.',
    },
    {
      word: 'Gradually',
      phonetic: '/ˈɡrædʒ.u.ə.li/',
      meaning: 'Happening slowly over time, step by step.',
      assameseMeaning: 'Lahe lahe / dhire dhire',
      example: 'My spoken English is gradually getting smoother.',
    },
  ],
  intermediate: [
    {
      word: 'Figure out',
      phonetic: '/ˈfɪɡ.ər aʊt/',
      meaning: 'To understand or solve something after thinking about it.',
      assameseMeaning: 'Bujhi pua ba homadhan uluwa',
      example: 'It took me a week to figure out how to use past tense naturally.',
    },
    {
      word: 'Overwhelming',
      phonetic: '/ˌəʊ.vəˈwel.mɪŋ/',
      meaning: 'So strong or large that it feels hard to handle at once.',
      assameseMeaning: 'Ati besikoi bhar lagaa / bohut besi',
      example: 'Speaking in front of a crowd felt overwhelming at first, but practice helped.',
    },
    {
      word: 'Worthwhile',
      phonetic: '/ˌwɜːθˈwaɪl/',
      meaning: 'Valuable enough to justify the time or effort spent.',
      assameseMeaning: 'Mulya thoka / proyojoniyo',
      example: 'Spending fifteen minutes speaking English daily is truly worthwhile.',
    },
  ],
  advanced: [
    {
      word: 'Articulate',
      phonetic: '/ɑːˈtɪk.jə.lət/',
      meaning: 'Able to express thoughts and ideas clearly and effectively.',
      assameseMeaning: 'Sposto aru dhuniya koi kotha prokash koribo para',
      example: 'She was remarkably articulate during the panel debate.',
    },
    {
      word: 'Nuance',
      phonetic: '/ˈnjuː.ɑːns/',
      meaning: 'A subtle difference in meaning, tone, or expression.',
      assameseMeaning: 'Xukhma parthokyo ba bhab',
      example: 'Listening to podcasts helped me pick up the subtle nuances of spoken English.',
    },
    {
      word: 'Resilient',
      phonetic: '/rɪˈzɪl.jənt/',
      meaning: 'Able to recover quickly from setbacks and keep going.',
      assameseMeaning: 'Dhridho / bipodor pora punor uthi ahibo para',
      example: 'Resilient learners treat mistakes as stepping stones rather than failures.',
    },
  ],
  professional: [
    {
      word: 'Stakeholder',
      phonetic: '/ˈsteɪkˌhəʊl.dər/',
      meaning: 'A person or group with an interest in the outcome of a project or decision.',
      assameseMeaning: 'Kono kam ba prokolpor logot jorito byokti ba dol',
      example: 'Before launching the feature, we aligned all key stakeholders.',
    },
    {
      word: 'Streamline',
      phonetic: '/ˈstriːm.laɪn/',
      meaning: 'To make a process simpler, faster, and more efficient.',
      assameseMeaning: 'Prokriya to xohoj aru druto kora',
      example: 'We streamlined our onboarding workflow and cut response time by half.',
    },
    {
      word: 'Takeaway',
      phonetic: '/ˈteɪk.ə.weɪ/',
      meaning: 'The main point or key lesson to remember from a discussion.',
      assameseMeaning: 'Mul kotha ba guruttapurno xikshya',
      example: 'My biggest takeaway from today’s meeting is that clarity beats speed.',
    },
  ],
};
