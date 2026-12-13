import { LearningLevel, LessonUnit, TopicInfo } from '../types';

export interface LevelMeta {
  id: LearningLevel;
  badge: string;
  label: string;
  shortLabel: string;
  description: string;
  assameseDesc: string;
  defaultSpeed: number;
  focus: string;
}

export const LEARNING_LEVELS: LevelMeta[] = [
  {
    id: 'level0',
    badge: 'Level 0',
    label: 'Level 0: Absolute Beginner',
    shortLabel: 'Level 0 · Absolute Beginner',
    description: 'Start from zero grammar: alphabet sounds, greetings, basic words, pronouns, is/am/are, and tiny sentences with Assamese guidance.',
    assameseDesc: 'Ekdom xunyoro pora arambho: xohoj sobdo, greetings, I/you/he/she, is/am/are.',
    defaultSpeed: 0.8,
    focus: 'Zero grammar assumed · Full Assamese support',
  },
  {
    id: 'level1',
    badge: 'Level 1',
    label: 'Level 1: Basic English',
    shortLabel: 'Level 1 · Basic English',
    description: 'Nouns, pronouns, action verbs, articles (a/an/the), singular & plural, present simple, and daily routine sentences.',
    assameseDesc: 'Noun, verb, a/an/the, present simple aru protidinor kotha.',
    defaultSpeed: 0.85,
    focus: 'Core building blocks & daily routine',
  },
  {
    id: 'level2',
    badge: 'Level 2',
    label: 'Level 2: Elementary',
    shortLabel: 'Level 2 · Elementary',
    description: 'Past, future & continuous tenses, prepositions, do/does/did, negative sentences, and everyday questions.',
    assameseDesc: 'Past, future, continuous tense, prepositions aru proshno xudha.',
    defaultSpeed: 0.95,
    focus: 'Talking about past, present & future clearly',
  },
  {
    id: 'level3',
    badge: 'Level 3',
    label: 'Level 3: Intermediate',
    shortLabel: 'Level 3 · Intermediate',
    description: 'All key tenses, perfect tenses, modals, conjunctions, longer sentences, storytelling, and natural conversations.',
    assameseDesc: 'Perfect tense, modals, dighol bakyo aru khula kotha-botora.',
    defaultSpeed: 1.0,
    focus: 'Connected thoughts & fluent storytelling',
  },
  {
    id: 'level4',
    badge: 'Level 4',
    label: 'Level 4: Advanced',
    shortLabel: 'Level 4 · Advanced',
    description: 'Fluent discussions, natural expressions, debates, job interviews, presentations, public speaking, and professional English.',
    assameseDesc: 'Interview, presentation, debate aru professional English fluency.',
    defaultSpeed: 1.05,
    focus: 'Debates, interviews & professional mastery',
  },
];

export const LESSON_CURRICULUM: LessonUnit[] = [
  // LEVEL 0 — ABSOLUTE BEGINNER
  {
    id: 'l0-1',
    order: 1,
    level: 'level0',
    title: 'Alphabet & Basic English Sounds',
    shortTitle: 'Alphabet & Sounds',
    conceptSummary: 'Recognize clean English vowel and consonant sounds (A-Z) and pronounce simple everyday words clearly.',
    assameseIntro: 'Ingrajir basic sound aru xohoj sobdo kenekoi sposto koi koibo lage xikim.',
    assameseScriptIntro: 'ইংৰাজীৰ মৌলিক উচ্চাৰণ আৰু সহজ শব্দ কেনেকৈ স্পষ্টকৈ ক’ব লাগে শিকিম।',
    examples: [
      { english: 'Apple — A as in Apple.', assamese: 'Apple (Apel).', assameseScript: 'এপল — A ৰ উচ্চাৰণ।' },
      { english: 'Book — B as in Book.', assamese: 'Book (Kitap).', assameseScript: 'বুক — কিতাপ।' },
      { english: 'Water — Please give me water.', assamese: 'Pani — Onugroho kori mok pani diya.', assameseScript: 'অনুগ্ৰহ কৰি মোক পানী দিয়ক।' },
    ],
    practicePrompt: 'Say these three words slowly: Book, Water, Morning.',
    practicePromptAssamese: 'Ei tini-ta sobdo lahe lahe kowa: Book, Water, Morning.',
    targetStructure: 'Clear word sounds',
    estimatedMinutes: 5,
  },
  {
    id: 'l0-2',
    order: 2,
    level: 'level0',
    title: 'Warm Greetings & Introducing Yourself',
    shortTitle: 'Greetings',
    conceptSummary: 'Greet anyone politely with Good morning, Hello, How are you?, and My name is...',
    assameseIntro: 'Karubak log pale Ingrajit kenekoi xomvodhon koriba aru nijor nam koba.',
    assameseScriptIntro: 'কাৰোবাক লগ পালে ইংৰাজীত কেনেকৈ সম্ভাষণ জনাব আৰু নিজৰ নাম ক’ব।',
    examples: [
      { english: 'Good morning! My name is Rahul.', assamese: 'Xuprobhat! Mur nam Rahul.', assameseScript: 'সুপ্ৰভাত! মোৰ নাম ৰাহুল।' },
      { english: 'Hello! How are you today?', assamese: 'Nomoskar! Aji apuni kene ase?', assameseScript: 'নমস্কাৰ! আজি আপুনি কেনে আছে?' },
      { english: 'I am fine, thank you.', assamese: 'Moi bhal asu, dhonyobad.', assameseScript: 'মই ভাল আছোঁ, ধন্যবাদ।' },
    ],
    practicePrompt: 'Greet me and tell me your name in English.',
    practicePromptAssamese: 'Mok greeting diya aru Ingrajit tomar nam kowa.',
    targetStructure: 'Hello! My name is ...',
    estimatedMinutes: 5,
  },
  {
    id: 'l0-3',
    order: 3,
    level: 'level0',
    title: 'Basic Everyday Words',
    shortTitle: 'Basic Words',
    conceptSummary: 'Use essential daily words like home, school, friend, food, tea, yes, no, please, and thank you.',
    assameseIntro: 'Protidine proyojon huwa xohoj Ingraji sobdo-bor byobohar koribo xikim.',
    assameseScriptIntro: 'প্ৰতিদিনে প্ৰয়োজন হোৱা সহজ ইংৰাজী শব্দবোৰ ব্যৱহাৰ কৰিব শিকিম।',
    examples: [
      { english: 'Please help me.', assamese: 'Onugroho kori mok xohay kora.', assameseScript: 'অনুগ্ৰহ কৰি মোক সহায় কৰা।' },
      { english: 'Thank you very much.', assamese: 'Bohut bohut dhonyobad.', assameseScript: 'বহুত বহুত ধন্যবাদ।' },
      { english: 'Excuse me, where is the bus?', assamese: 'Khoma koribo, bus-khon kot ase?', assameseScript: 'ক্ষমা কৰিব, বাছখন ক’ত আছে?' },
    ],
    practicePrompt: 'How do you politely ask for tea or water in English?',
    practicePromptAssamese: 'Ingrajit bhodro koi sah ba pani kenekoi khujiba?',
    targetStructure: 'Please ... / Thank you',
    estimatedMinutes: 5,
  },
  {
    id: 'l0-4',
    order: 4,
    level: 'level0',
    title: 'Pronouns: I, You, He, She, We, They',
    shortTitle: 'Pronouns',
    conceptSummary: 'Talk about yourself and other people using I (Moi), You (Tumi), He (Teo - lorar babe), She (Teo - suwalir babe), We (Ami), They (Teolok).',
    assameseIntro: 'Nijor aru an manuhar kotha kobo-loi I, You, He, She, We, They byobohar kora hoi.',
    assameseScriptIntro: 'নিজৰ আৰু আন মানুহৰ কথা ক’বলৈ I, You, He, She, We, They ব্যৱহাৰ কৰা হয়।',
    examples: [
      { english: 'I live in Assam.', assamese: 'Moi Axomot thaku.', assameseScript: 'মই অসমত থাকোঁ।' },
      { english: 'She is my sister.', assamese: 'Teo mur bhonti / baideo.', assameseScript: 'তেওঁ মোৰ ভণ্টী।' },
      { english: 'We are good friends.', assamese: 'Ami bhal bondhu.', assameseScript: 'আমি ভাল বন্ধু।' },
    ],
    practicePrompt: 'Translate: "Moi Axomot thaku." and "Teo mur bondhu."',
    practicePromptAssamese: 'Ingrajit kowa: "Moi Axomot thaku." aru "Teo mur bondhu."',
    targetStructure: 'I / You / He / She / We / They',
    estimatedMinutes: 6,
  },
  {
    id: 'l0-5',
    order: 5,
    level: 'level0',
    title: 'Using Is, Am, and Are',
    shortTitle: 'Is, Am, Are',
    conceptSummary: 'Use "am" ONLY with I (I am), "is" with one person/thing (He is, She is, It is), and "are" with You, We, They.',
    assameseIntro: 'Nijor kotha kole "I am", ejon manuh hole "He/She is", aru besi manuh ba "You" hole "are" byobohar koriba.',
    assameseScriptIntro: 'নিজৰ কথা ক’লে "I am", এজন মানুহ হ’লে "He/She is", আৰু বেছি মানুহ বা "You" হ’লে "are" ব্যৱহাৰ কৰিবা।',
    examples: [
      { english: 'I am a student.', assamese: 'Moi ejon student.', assameseScript: 'মই এজন ছাত্ৰ।' },
      { english: 'She is very kind.', assamese: 'Teo bohut doyalu.', assameseScript: 'তেওঁ বহুত দয়ালু।' },
      { english: 'You are my friend.', assamese: 'Tumi mur bondhu.', assameseScript: 'তুমি মোৰ বন্ধু।' },
    ],
    practicePrompt: 'Now tell me in English: "Moi ejon student."',
    practicePromptAssamese: 'Etiya Ingrajit kowa: "Moi ejon student."',
    targetStructure: 'I am / He is / You are',
    estimatedMinutes: 6,
  },
  {
    id: 'l0-6',
    order: 6,
    level: 'level0',
    title: 'Simple 3-Word Sentences',
    shortTitle: 'Simple Sentences',
    conceptSummary: 'Build easy sentences with Person + Action + Thing (I drink tea. I read books. I love music.).',
    assameseIntro: 'Ingrajit bakyo bonaute prothomote Manuh (I), tar pisot Kam (drink), tar pisot Bostu (tea) bohe.',
    assameseScriptIntro: 'ইংৰাজীত বাক্য বনাওঁতে প্ৰথমতে মানুহ (I), তাৰ পিছত কাম (drink), তাৰ পিছত বস্তু (tea) বহে।',
    examples: [
      { english: 'I drink tea.', assamese: 'Moi sah khau.', assameseScript: 'মই চাহ খাওঁ।' },
      { english: 'I like cricket.', assamese: 'Moi cricket bhal pau.', assameseScript: 'মই ক্ৰিকেট ভাল পাওঁ।' },
      { english: 'I read books.', assamese: 'Moi kitap porhu.', assameseScript: 'মই কিতাপ পঢ়োঁ।' },
    ],
    practicePrompt: 'Make one short sentence about something you like or eat.',
    practicePromptAssamese: 'Tumi ki bhal puwa ba ki khuwa, eta xoru Ingraji bakyo kowa.',
    targetStructure: 'Subject + Verb + Object',
    estimatedMinutes: 6,
  },

  // LEVEL 1 — BASIC ENGLISH
  {
    id: 'l1-1',
    order: 7,
    level: 'level1',
    title: 'Nouns — Naming People, Places & Things',
    shortTitle: 'Nouns',
    conceptSummary: 'A Noun is simply a naming word — the name of any person (teacher), place (Guwahati, school), or thing (phone, tea).',
    assameseIntro: 'Noun mane hol jikono manuh, thai ba bostur nam — jekon teacher, school, phone, chai.',
    assameseScriptIntro: 'Noun মানে হ’ল যিকোনো মানুহ, ঠাই বা বস্তুৰ নাম — যেনে teacher, school, phone।',
    examples: [
      { english: 'My teacher is helpful.', assamese: 'Mur teacher bohut xohaykari. ("teacher" hol Noun)', assameseScript: 'মোৰ শিক্ষক বহুত সহায়কাৰী।' },
      { english: 'Guwahati is a busy city.', assamese: 'Guwahati ekhon byosto sohor.', assameseScript: 'গুৱাহাটী এখন ব্যস্ত চহৰ।' },
      { english: 'This phone is new.', assamese: 'Ei phone-tu notun.', assameseScript: 'এই ফোনটো নতুন।' },
    ],
    practicePrompt: 'Name one person, one place, and one thing around you in English.',
    practicePromptAssamese: 'Tomar usorot thoka ejon manuh, ekhon thai aru eta bostur nam Ingrajit kowa.',
    targetStructure: 'Naming words (Nouns)',
    estimatedMinutes: 6,
  },
  {
    id: 'l1-2',
    order: 8,
    level: 'level1',
    title: 'Action Verbs — Doing Words',
    shortTitle: 'Action Verbs',
    conceptSummary: 'A Verb is an action word — something you do, like walk, speak, eat, study, work, and sleep.',
    assameseIntro: 'Verb mane hol kam bujowa sobdo — jene khuwa (eat), kotha kowa (speak), porha (study), jowa (go).',
    assameseScriptIntro: 'Verb মানে হ’ল কাম বুজোৱা শব্দ — যেনে eat, speak, study, go।',
    examples: [
      { english: 'I wake up early.', assamese: 'Moi rati-puwa xunkale uthu.', assameseScript: 'মই ৰাতিপুৱা সোনকালে উঠোঁ।' },
      { english: 'I speak English every day.', assamese: 'Moi protidine Ingraji kou.', assameseScript: 'মই প্ৰতিদিনে ইংৰাজী কওঁ।' },
      { english: 'They play football.', assamese: 'Teoloke football khele.', assameseScript: 'তেওঁলোকে ফুটবল খেলে।' },
    ],
    practicePrompt: 'Tell me two actions you do every morning.',
    practicePromptAssamese: 'Rati-puwa tumi ki duita kam kora, Ingrajit kowa.',
    targetStructure: 'Action Verbs',
    estimatedMinutes: 6,
  },
  {
    id: 'l1-3',
    order: 9,
    level: 'level1',
    title: 'Articles: A, An, and The',
    shortTitle: 'Articles (A, An, The)',
    conceptSummary: 'Use "a" before consonant sounds (a book), "an" before vowel sounds (an apple, an hour), and "the" for a specific known thing (the sun, the market).',
    assameseIntro: 'Eta bostu bujabo-loi "a" ba "an" bohe (vowel sound a,e,i,o,u hole "an"), aru nirdisto bostu hole "the" bohe.',
    assameseScriptIntro: 'এটা বস্তু বুজাবলৈ "a" বা "an" বহে, আৰু নিৰ্দিষ্ট বস্তু হ’লে "the" বহে।',
    examples: [
      { english: 'I have a notebook.', assamese: 'Mur usorot ekhon notebook ase.', assameseScript: 'মোৰ ওচৰত এখন বহী আছে।' },
      { english: 'She eats an orange.', assamese: 'Tai eta komola khai.', assameseScript: 'তাই এটা কমলা খায়।' },
      { english: 'The weather is nice today.', assamese: 'Aji botor-tu bhal.', assameseScript: 'আজি বতৰটো ভাল।' },
    ],
    practicePrompt: 'Say: "I have ___ apple and ___ pen."',
    practicePromptAssamese: 'Kowa: "I have ___ apple and ___ pen."',
    targetStructure: 'a / an / the',
    estimatedMinutes: 6,
  },
  {
    id: 'l1-4',
    order: 10,
    level: 'level1',
    title: 'Singular & Plural + Present Simple Daily Routine',
    shortTitle: 'Daily Routine & Plurals',
    conceptSummary: 'Add -s/-es for more than one (book → books) and describe your daily routine using Present Simple (I go, He goes).',
    assameseIntro: 'Ekatko besi bostu hole s/es jog hoi, aru He/She r logot present simple verb ot s/es lage (He goes).',
    assameseScriptIntro: 'এটাতকৈ বেছি বস্তু হ’লে s/es যোগ হয়, আৰু He/She ৰ লগত verb ত s/es লাগে।',
    examples: [
      { english: 'I have two brothers.', assamese: 'Mur dujon bhaity/dada ase.', assameseScript: 'মোৰ দুজন ভাই আছে।' },
      { english: 'I go to college at nine.', assamese: 'Moi no-ta bojat college jau.', assameseScript: 'মই নটা বজাত কলেজলৈ যাওঁ।' },
      { english: 'My mother cooks delicious food.', assamese: 'Mur maai bhal khana bonaai.', assameseScript: 'মোৰ মায়ে ভাল খাদ্য বনায়।' },
    ],
    practicePrompt: 'Tell me two things from your daily routine.',
    practicePromptAssamese: 'Tomar protidinor routine r pora duita kotha Ingrajit kowa.',
    targetStructure: 'Present Simple & Plurals',
    estimatedMinutes: 7,
  },
  {
    id: 'l1-5',
    order: 11,
    level: 'level1',
    title: 'Simple Questions & Answers',
    shortTitle: 'Questions & Answers',
    conceptSummary: 'Ask and answer everyday questions using What, Where, Who, and Do you...?',
    assameseIntro: 'Ki (What), Kot (Where), Kon (Who) byobohar kori xohoj proshno xudhibo aru uttor dibo xikim.',
    assameseScriptIntro: 'What, Where, Who ব্যৱহাৰ কৰি সহজ প্ৰশ্ন সুধিব আৰু উত্তৰ দিব শিকিম।',
    examples: [
      { english: 'Where do you live?', assamese: 'Tumi kot thaka?', assameseScript: 'তুমি ক’ত থাকা?' },
      { english: 'What do you do?', assamese: 'Tumi ki kora?', assameseScript: 'তুমি কি কৰা?' },
      { english: 'Do you like music? Yes, I do.', assamese: 'Tumi gaan bhal puwane? Hoi, pau.', assameseScript: 'তুমি গান ভাল পোৱানে? হয়, পাওঁ।' },
    ],
    practicePrompt: 'Answer me: Where do you live, and what do you enjoy doing?',
    practicePromptAssamese: 'Uttor diya: Tumi kot thaka aru ki kori bhal puwa?',
    targetStructure: 'What / Where / Do you...?',
    estimatedMinutes: 7,
  },

  // LEVEL 2 — ELEMENTARY
  {
    id: 'l2-1',
    order: 12,
    level: 'level2',
    title: 'Past Tense — Talking About Yesterday',
    shortTitle: 'Past Tense',
    conceptSummary: 'Talk about things that already happened using past verbs: go → went, eat → ate, buy → bought, study → studied.',
    assameseIntro: 'Juwakali ba agote hoi jowa kotha kole verb-tu Past Tense hoi jai — jene go → went, eat → ate.',
    assameseScriptIntro: 'যোৱাকালি বা আগতে হৈ যোৱা কথা ক’লে verb টো Past Tense হৈ যায় — যেনে go → went।',
    examples: [
      { english: 'Yesterday, I went to school.', assamese: 'Juwakali moi school goisilu.', assameseScript: 'যোৱাকালি মই স্কুললৈ গৈছিলোঁ।' },
      { english: 'I bought fresh vegetables at the market.', assamese: 'Moi bojaror pora taja xak-pasoli kinisilu.', assameseScript: 'মই বজাৰৰ পৰা তাজা শাক-পাচলি কিনিছিলোঁ।' },
      { english: 'We watched a great movie last night.', assamese: 'Juwakali rati ami ekhon dhuniya cinema saisilu.', assameseScript: 'যোৱাকালি ৰাতি আমি এখন ধুনীয়া চিনেমা চাইছিলোঁ।' },
    ],
    practicePrompt: 'What did you do yesterday? Tell me in 1–2 sentences.',
    practicePromptAssamese: 'Juwakali tumi ki korisila? Ingrajit kowa.',
    targetStructure: 'Past Tense (went / ate / did)',
    estimatedMinutes: 7,
  },
  {
    id: 'l2-2',
    order: 13,
    level: 'level2',
    title: 'Future Tense — Plans for Tomorrow',
    shortTitle: 'Future Tense',
    conceptSummary: 'Talk about tomorrow and future goals using "will" and "going to".',
    assameseIntro: 'Ahami kalir ba bhobisyotor porikolpona kobo-loi "will" ba "going to" byobohar kora hoi.',
    assameseScriptIntro: 'অহাকালিৰ বা ভৱিষ্যতৰ পৰিকল্পনা ক’বলৈ "will" বা "going to" ব্যৱহাৰ কৰা হয়।',
    examples: [
      { english: 'Tomorrow, I will practice English for twenty minutes.', assamese: 'Ahami kali moi bis minute Ingraji obhyakh korim.', assameseScript: 'অহাকালি মই ২০ মিনিট ইংৰাজী অভ্যাস কৰিম।' },
      { english: 'I am going to meet my friend.', assamese: 'Moi mur bondhuk log dhoribo jam.', assameseScript: 'মই মোৰ বন্ধুক লগ ধৰিব যাম।' },
      { english: 'We will visit Kaziranga next winter.', assamese: 'Ahaa xitkalot ami Kaziranga furibo jam.', assameseScript: 'অহা শীতকালত আমি কাজিৰঙা ফুৰিব যাম।' },
    ],
    practicePrompt: 'What are your plans for tomorrow?',
    practicePromptAssamese: 'Ahami kalir babe tomar ki plan ase?',
    targetStructure: 'will / going to',
    estimatedMinutes: 7,
  },
  {
    id: 'l2-3',
    order: 14,
    level: 'level2',
    title: 'Continuous Tense — Happening Right Now',
    shortTitle: 'Continuous Tense',
    conceptSummary: 'Describe actions happening right now with is/am/are + verb-ing (I am learning, She is cooking).',
    assameseIntro: 'Etiya soli thoka kam bujabo-loi is/am/are + verb-ing byobohar kora hoi.',
    assameseScriptIntro: 'এতিয়া চলি থকা কাম বুজাবলৈ is/am/are + verb-ing ব্যৱহাৰ কৰা হয়।',
    examples: [
      { english: 'I am learning spoken English right now.', assamese: 'Moi etiya spoken English xiki asu.', assameseScript: 'মই এতিয়া স্প’কেন ইংলিছ শিকি আছোঁ।' },
      { english: 'It is raining outside.', assamese: 'Bahirot boroxun di ase.', assameseScript: 'বাহিৰত বৰষুণ দি আছে।' },
      { english: 'My brother is studying for his exam.', assamese: 'Mur bhaity porikshar babe porhi ase.', assameseScript: 'মোৰ ভাইটি পৰীক্ষাৰ বাবে পঢ়ি আছে।' },
    ],
    practicePrompt: 'What are you doing right now, and what is happening around you?',
    practicePromptAssamese: 'Etiya tumi ki kori asa?',
    targetStructure: 'am/is/are + verb-ing',
    estimatedMinutes: 7,
  },
  {
    id: 'l2-4',
    order: 15,
    level: 'level2',
    title: 'Prepositions: In, On, At, To',
    shortTitle: 'Prepositions',
    conceptSummary: 'Place time and locations accurately: "at" for exact time/places (at 7 PM, at home), "on" for days/surfaces (on Monday, on the table), "in" for months/cities (in Guwahati, in July), "to" for movement (go to market).',
    assameseIntro: 'Xomoy aru thai thik koi bujabo-loi in, on, at, to byobohar hoi — jekon "go to market", "on Monday", "in the morning".',
    assameseScriptIntro: 'সময় আৰু ঠাই ঠিককৈ বুজাবলৈ in, on, at, to ব্যৱহাৰ হয়।',
    examples: [
      { english: 'I go to the market on Sunday.', assamese: 'Moi deobare bojaroloi jau.', assameseScript: 'মই দেওবাৰে বজাৰলৈ যাওঁ।' },
      { english: 'She wakes up at 6 AM.', assamese: 'Tai puwa sota bojat uthe.', assameseScript: 'তাই পুৱা ৬ বজাত উঠে।' },
      { english: 'The keys are on the table.', assamese: 'Sabi-keita table-r uporot ase.', assameseScript: 'চাবিকেইটা টেবুলৰ ওপৰত আছে।' },
    ],
    practicePrompt: 'Tell me what time you wake up and where you go during the week.',
    practicePromptAssamese: 'Tumi keita bojat utha aru xoptahot kot jowa, in/on/at/to di kowa.',
    targetStructure: 'in / on / at / to',
    estimatedMinutes: 7,
  },
  {
    id: 'l2-5',
    order: 16,
    level: 'level2',
    title: 'Auxiliary Verbs (Do, Does, Did) & Negative Sentences',
    shortTitle: 'Do/Does/Did & Negatives',
    conceptSummary: 'Say "no" and ask clear questions using do not (don’t), does not (doesn’t), and did not (didn’t) + base verb.',
    assameseIntro: '"Nai kora" ba proshno xudhibo-loi do/does/did lage. Monot rakhiba: did/didn’t r pisot verb-tu base form ot thake (didn’t go, NOT didn’t went).',
    assameseScriptIntro: 'Did/didn’t ৰ পিছত verb সদায় মূল ৰূপত থাকে (didn’t go)।',
    examples: [
      { english: 'I do not drink coffee.', assamese: 'Moi coffee nakhau.', assameseScript: 'মই কফি নাখাওঁ।' },
      { english: 'He does not like cold weather.', assamese: 'Teo thanda botor bhal napai.', assameseScript: 'তেওঁ ঠাণ্ডা বতৰ ভাল নাপায়।' },
      { english: 'I did not go to school yesterday.', assamese: 'Juwakali moi school jowa nasilu.', assameseScript: 'যোৱাকালি মই স্কুল যোৱা নাছিলোঁ।' },
    ],
    practicePrompt: 'Tell me one thing you did not do yesterday.',
    practicePromptAssamese: 'Juwakali tumi ki kam nokorila, "I did not..." di kowa.',
    targetStructure: 'do/does/did + base verb',
    estimatedMinutes: 8,
  },

  // LEVEL 3 — INTERMEDIATE
  {
    id: 'l3-1',
    order: 17,
    level: 'level3',
    title: 'Perfect Tenses — Sharing Life Experiences',
    shortTitle: 'Perfect Tenses',
    conceptSummary: 'Use Present Perfect (have/has + past participle) to connect past experiences to now (I have visited Shillong. I have just finished dinner.).',
    assameseIntro: 'Jibonor obhigyota ba ei-matro xekh huwa kam bujabo-loi "have/has + V3" byobohar kora hoi.',
    assameseScriptIntro: 'জীৱনৰ অভিজ্ঞতা বা এইমাত্ৰ শেষ হোৱা কাম বুজাবলৈ have/has + V3 ব্যৱহাৰ কৰা হয়।',
    examples: [
      { english: 'I have started practicing English every day.', assamese: 'Moi protidine Ingraji obhyakh koribo arambho korisu.', assameseScript: 'মই প্ৰতিদিনে ইংৰাজী অভ্যাস কৰিব আৰম্ভ কৰিছোঁ।' },
      { english: 'Have you ever visited Shillong?', assamese: 'Tumi ketiyaba Shillong goisane?', assameseScript: 'তুমি কেতিয়াবা শ্বিলঙলৈ গৈছানে?' },
      { english: 'She has already finished her assignment.', assamese: 'Tai itimodhye nijor kam xekh korise.', assameseScript: 'তাই ইতিমধ্যে নিজৰ কাম শেষ কৰিছে।' },
    ],
    practicePrompt: 'Tell me one memorable place you have visited or a skill you have learned.',
    practicePromptAssamese: 'Tumi jowa ekhon xundor thai ba xika eta skill "I have..." di kowa.',
    targetStructure: 'have / has + V3',
    estimatedMinutes: 8,
  },
  {
    id: 'l3-2',
    order: 18,
    level: 'level3',
    title: 'Modals: Can, Could, Should, Would',
    shortTitle: 'Modals',
    conceptSummary: 'Express ability (can), polite requests (could), advice (should), and wishes/hypotheticals (would).',
    assameseIntro: 'Paru (can), bhodro onurodh (could), poramorsho (should), aru kolpona/ichha (would) prokash koribo xikim.',
    assameseScriptIntro: 'Can, could, should, would ব্যৱহাৰ কৰি ভদ্ৰভাৱে কথা ক’ব শিকিম।',
    examples: [
      { english: 'Could you please speak a little slower?', assamese: 'Apuni olop lahe lahe kobo paribone?', assameseScript: 'আপুনি অলপ লাহে লাহে ক’ব পাৰিবনে?' },
      { english: 'You should speak for ten minutes daily.', assamese: 'Tumi protidine dox minute kotha kowa usit.', assameseScript: 'তুমি প্ৰতিদিনে ১০ মিনিট কথা কোৱা উচিত।' },
      { english: 'I would love to travel around the world.', assamese: 'Moi prithibi furibo pale bohut bhal pam.', assameseScript: 'মই পৃথিৱী ফুৰিব পালে বহুত ভাল পাম।' },
    ],
    practicePrompt: 'What would you do if you could travel anywhere tomorrow?',
    practicePromptAssamese: 'Jodi tumi jikono thailoi jabo parilaheten, kot galaheten?',
    targetStructure: 'can / could / should / would',
    estimatedMinutes: 8,
  },
  {
    id: 'l3-3',
    order: 19,
    level: 'level3',
    title: 'Conjunctions & Longer Connected Sentences',
    shortTitle: 'Conjunctions & Flow',
    conceptSummary: 'Connect short ideas smoothly using because, although, however, so, and while.',
    assameseIntro: 'Xoru bakyo-bor jura logai dighol aru dhuniya kotha kobo-loi because, although, so, while byobohar kora hoi.',
    assameseScriptIntro: 'সৰু বাক্যবোৰ জোৰা লগাই ধুনীয়া কথা ক’বলৈ because, although, so ব্যৱহাৰ কৰা হয়।',
    examples: [
      { english: 'I felt nervous at first, although I kept speaking.', assamese: 'Prothomote mur bhoy lagisil, jodio moi kotha koi thakilu.', assameseScript: 'প্ৰথমতে মোৰ ভয় লাগিছিল, যদিও মই কথা কৈ থাকিলোঁ।' },
      { english: 'I practice daily because I want to speak fluently.', assamese: 'Moi protidine obhyakh koru karon moi sposto koi Ingraji kobo bisaru.', assameseScript: 'মই প্ৰতিদিনে অভ্যাস কৰোঁ কাৰণ মই স্পষ্টকৈ ইংৰাজী ক’ব বিচাৰোঁ।' },
      { english: 'It rained heavily, so we stayed indoors and drank tea.', assamese: 'Bohut boroxun disil, heibabe ami ghorote thaki sah khalu.', assameseScript: 'বহুত বৰষুণ দিছিল, সেইবাবে আমি ঘৰতে থাকি চাহ খালোঁ।' },
    ],
    practicePrompt: 'Explain why you are learning English using "because" and "so".',
    practicePromptAssamese: '"because" aru "so" byobohar kori tumi kiyo Ingraji xikisa kowa.',
    targetStructure: 'because / although / so / while',
    estimatedMinutes: 8,
  },
  {
    id: 'l3-4',
    order: 20,
    level: 'level3',
    title: 'Storytelling & Natural Everyday Conversation',
    shortTitle: 'Storytelling',
    conceptSummary: 'Tell a short story with a clear beginning ("Last week..."), middle ("Suddenly..."), and ending ("In the end...").',
    assameseIntro: 'Eta xoru golpo ba ghotona dhuniya koi prothom, majot aru xekhot xojai kobo xikim.',
    assameseScriptIntro: 'এটা সৰু গল্প বা ঘটনা ধুনীয়াকৈ সজাই ক’ব শিকিম।',
    examples: [
      { english: 'Last weekend, something funny happened to me.', assamese: 'Jowa xoptahot mur logot eta dhemali ghotona ghotil.', assameseScript: 'যোৱা সপ্তাহত মোৰ লগত এটা ধেমালি ঘটনা ঘটিল।' },
      { english: 'At first I was confused, then I realized what happened.', assamese: 'Prothomote moi gom pua nasilu, pisot bujhi palu.', assameseScript: 'প্ৰথমতে মই গম পোৱা নাছিলোঁ, পিছত বুজি পালোঁ।' },
      { english: 'In the end, we all laughed together.', assamese: 'Xekhot ami xokoluye ekeloge hahilu.', assameseScript: 'শেষত আমি সকলোৱে একেলগে হাঁহিলোঁ।' },
    ],
    practicePrompt: 'Tell me a short 3-sentence story about a fun memory from school or with friends.',
    practicePromptAssamese: 'School ba bondhur logor eta xoru monorom ghotona tini-ta bakyot kowa.',
    targetStructure: 'Narrative flow & transitions',
    estimatedMinutes: 9,
  },

  // LEVEL 4 — ADVANCED
  {
    id: 'l4-1',
    order: 21,
    level: 'level4',
    title: 'Natural Expressions & Everyday Idioms',
    shortTitle: 'Idioms & Expressions',
    conceptSummary: 'Sound effortlessly natural using idiomatic phrases like "get the hang of", "on the same page", and "step out of my comfort zone".',
    assameseIntro: 'Native speaker r dore swabhabik bhabe kotha kobo-loi idiom aru natural expression xikim.',
    assameseScriptIntro: 'স্বাভাৱিক ইংৰাজী ক’বলৈ প্ৰয়োজনীয় idiom আৰু expression শিকিম।',
    examples: [
      { english: 'Once you practice daily, you really get the hang of it.', assamese: 'Protidine korile tumi xohojote ayotto kori loba.', assameseScript: 'প্ৰতিদিনে কৰিলে তুমি সহজতে আয়ত্ত কৰি ল’বা।' },
      { english: 'Speaking aloud helped me step out of my comfort zone.', assamese: 'Jor koi kotha kowai mok nijor jorota bhangibo xohay korise.', assameseScript: 'জোৰকৈ কথা কোৱাই মোক নিজৰ জড়তা ভাঙিব সহায় কৰিছে।' },
      { english: 'Let us make sure everyone is on the same page.', assamese: 'Xokoluye jate ekedore buji pai, xei-tu nischit koru.', assameseScript: 'সকলোৱে যাতে একেদৰে বুজি পায়, সেইটো নিশ্চিত কৰোঁ।' },
    ],
    practicePrompt: 'Use "step out of my comfort zone" or "get the hang of" in a sentence about your own life.',
    practicePromptAssamese: 'Nijor jibonor kotha koi ei expression-ta byobohar kora.',
    targetStructure: 'Idiomatic fluency',
    estimatedMinutes: 9,
  },
  {
    id: 'l4-2',
    order: 22,
    level: 'level4',
    title: 'Debates, Opinions & Persuasive Speaking',
    shortTitle: 'Debates & Opinions',
    conceptSummary: 'Express balanced arguments politely with "From my perspective...", "On the other hand...", and "I see your point, however...".',
    assameseIntro: 'Nijor motamot jukti aru bhodrota di prokash koribo xikim.',
    assameseScriptIntro: 'নিজৰ মতামত যুক্তি আৰু ভদ্ৰতাৰে প্ৰকাশ কৰিব শিকিম।',
    examples: [
      { english: 'From my perspective, technology saves time when used mindfully.', assamese: 'Mur dristikonor pora, xothik byobohar korile technology-e xomoy bosai.', assameseScript: 'মোৰ দৃষ্টিকোণৰ পৰা প্ৰযুক্তিয়ে সময় বচায়।' },
      { english: 'I see your point; however, face-to-face communication still matters.', assamese: 'Moi tomar kotha bujisu, kintu mukha-mukhi kotha-botorar gurutto etiyau ase.', assameseScript: 'মই তোমাৰ কথা বুজিছোঁ, কিন্তু মুখামুখি কথা-বতৰাৰ গুৰুত্ব এতিয়াও আছে।' },
      { english: 'To sum up, balance is the key to healthy habits.', assamese: 'Xonkhepot, bharoxamyo hol xustho obhyakhor mul sabykathi.', assameseScript: 'সংক্ষেপত, ভাৰসাম্য হ’ল সুস্থ অভ্যাসৰ মূল চাবিকাঠি।' },
    ],
    practicePrompt: 'Do you think smartphones help students more or distract them more? Give both sides.',
    practicePromptAssamese: 'Smartphone chatro-chatrir babe besi upokari ne khyotikarok? Tomar motamot kowa.',
    targetStructure: 'Balanced opinion framing',
    estimatedMinutes: 10,
  },
  {
    id: 'l4-3',
    order: 23,
    level: 'level4',
    title: 'Job Interviews, Presentations & Public Speaking',
    shortTitle: 'Interviews & Presentations',
    conceptSummary: 'Structure persuasive career answers using the STAR method (Situation, Task, Action, Result) and crisp executive openings.',
    assameseIntro: 'Interview aru presentation ot atmabishwasere aru xojai-porai kotha kobo xikim.',
    assameseScriptIntro: 'ইণ্টাৰভিউ আৰু প্ৰেজেণ্টেচনত আত্মবিশ্বাসেৰে কথা ক’ব শিকিম।',
    examples: [
      { english: 'Thank you for having me. I am excited to share my background.', assamese: 'Mok xujog diyar babe dhonyobad. Mur obhigyota jonabo pai anondito.', assameseScript: 'মোক সুযোগ দিয়াৰ বাবে ধন্যবাদ।' },
      { english: 'In my previous project, we faced a tight deadline, so I reorganized our workflow.', assamese: 'Agor project-ot kom xomoy asil, heibabe moi kamor poddhoti notun koi xojalu.', assameseScript: 'আগৰ প্ৰজেক্টত কম সময় আছিল, সেইবাবে মই কামৰ পদ্ধতি সজালোঁ।' },
      { english: 'As a result, we delivered ahead of schedule with zero major bugs.', assamese: 'Folsworupe, ami xomoyor agote bhal folafol dibo parilu.', assameseScript: 'ফলস্বৰূপে আমি সময়ৰ আগতে ভাল ফলাফল দিব পাৰিলোঁ।' },
    ],
    practicePrompt: 'Introduce yourself as if you are speaking in your dream job interview (30 seconds).',
    practicePromptAssamese: 'Job interview ot thoka dore nijor porichoy diya.',
    targetStructure: 'STAR Method & Executive Clarity',
    estimatedMinutes: 10,
  },
];

export function getNextRecommendedLesson(
  completedIds: string[],
  currentLevel: LearningLevel
): LessonUnit {
  const done = new Set(completedIds);
  // First look for next uncompleted lesson in the user's current level
  const inCurrentLevel = LESSON_CURRICULUM.find(
    (l) => l.level === currentLevel && !done.has(l.id)
  );
  if (inCurrentLevel) return inCurrentLevel;
  // Otherwise next uncompleted overall
  const nextOverall = LESSON_CURRICULUM.find((l) => !done.has(l.id));
  return nextOverall || LESSON_CURRICULUM[LESSON_CURRICULUM.length - 1];
}

export const DAILY_ROUTINE_BLOCKS = [
  {
    id: 'vocab',
    title: 'Vocabulary',
    targetMinutes: 5,
    description: 'Learn 3–5 useful everyday words',
    section: 'vocabulary' as const,
  },
  {
    id: 'grammar',
    title: 'Grammar',
    targetMinutes: 5,
    description: 'Practice one clear sentence rule',
    section: 'grammar' as const,
  },
  {
    id: 'conversation',
    title: 'AI Conversation',
    targetMinutes: 10,
    description: 'Speak naturally with SpeakUp AI',
    section: 'speak' as const,
  },
  {
    id: 'pronunciation',
    title: 'Pronunciation',
    targetMinutes: 5,
    description: 'Slow & normal speaking clarity',
    section: 'pronunciation' as const,
  },
  {
    id: 'revision',
    title: 'Lesson & Revision',
    targetMinutes: 5,
    description: 'Review today’s lesson & past mistakes',
    section: 'lesson' as const,
  },
];

export const SMART_CONVERSATION_STARTERS = [
  { label: 'Morning check-in', text: 'Good morning! How was your day?' },
  { label: 'Past tense chat', text: 'What did you do yesterday?' },
  { label: 'Future plans', text: 'What are your plans for tomorrow?' },
  { label: 'School & study', text: 'Tell me about your school and your favourite subject.' },
  { label: 'Dream travel', text: 'What would you do if you could travel anywhere?' },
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
    starterQuestion: 'Good morning! How was your day so far?',
    samplePhrases: ['Usually I wake up around...', 'This morning I...', 'My favorite part of the day is...'],
    recommendedLevel: 'level0',
  },
  {
    id: 'school',
    name: 'School',
    tagline: 'Classes, teachers, favourite subjects, exams, and study habits',
    starterQuestion: 'Tell me about your school—what is your favourite subject?',
    samplePhrases: ['My favourite subject is...', 'I find it interesting because...', 'I want to improve my...'],
    recommendedLevel: 'level0',
  },
  {
    id: 'friends',
    name: 'Friends',
    tagline: 'Hanging out, making new friends, and fun weekend plans',
    starterQuestion: 'What do you and your closest friends usually do when you meet?',
    samplePhrases: ['We usually meet for tea...', 'Last weekend we went...', 'My best friend is...'],
    recommendedLevel: 'level1',
  },
  {
    id: 'family',
    name: 'Family',
    tagline: 'Home traditions, Bihu festivals, cooking together, and loved ones',
    starterQuestion: 'Tell me about your family or a meal you love eating at home.',
    samplePhrases: ['In my family, we always...', 'During Bihu, we...', 'My mother makes...'],
    recommendedLevel: 'level0',
  },
  {
    id: 'shopping',
    name: 'Shopping',
    tagline: 'Local markets, asking prices, comparing products, and online orders',
    starterQuestion: 'Do you prefer shopping at local markets or ordering online?',
    samplePhrases: ['How much does this cost?', 'Yesterday I bought...', 'I prefer local markets because...'],
    recommendedLevel: 'level1',
  },
  {
    id: 'travel',
    name: 'Travel',
    tagline: 'Dream destinations, road trips, airports, and local culture',
    starterQuestion: 'What would you do if you could travel anywhere?',
    samplePhrases: ['I would love to visit...', 'The best trip I took was...', 'Next year I plan to...'],
    recommendedLevel: 'level2',
  },
  {
    id: 'sports',
    name: 'Sports',
    tagline: 'Cricket, football, badminton, fitness, and exciting matches',
    starterQuestion: 'Which sport do you enjoy playing or watching the most?',
    samplePhrases: ['I love playing...', 'What an exciting match...', 'Staying active helps me...'],
    recommendedLevel: 'level2',
  },
  {
    id: 'movies',
    name: 'Movies',
    tagline: 'Film reviews, web series, storytelling, and memorable scenes',
    starterQuestion: 'What is a movie or series that you recently enjoyed?',
    samplePhrases: ['The story was interesting because...', 'I watched it last week...', 'I would recommend it...'],
    recommendedLevel: 'level3',
  },
  {
    id: 'technology',
    name: 'Technology',
    tagline: 'Smartphones, AI, social media habits, and the future of learning',
    starterQuestion: 'How has technology made your everyday life easier?',
    samplePhrases: ['On one hand, it helps me...', 'I use my phone to learn...', 'Balancing screen time is...'],
    recommendedLevel: 'level3',
  },
  {
    id: 'business',
    name: 'Business',
    tagline: 'Startups, careers, leadership, meetings, and pitching ideas',
    starterQuestion: 'If you could start a small business in your town, what would it be?',
    samplePhrases: ['My primary goal would be...', 'From a customer perspective...', 'To grow steadily, we would...'],
    recommendedLevel: 'level4',
  },
  {
    id: 'general-knowledge',
    name: 'General Knowledge',
    tagline: 'History, science, global news, culture, and curious questions',
    starterQuestion: 'What is something interesting you learned recently?',
    samplePhrases: ['What surprised me most was...', 'Looking at it another way...', 'In the long run...'],
    recommendedLevel: 'level4',
  },
];

export const ANGLO_ASSAMESE_EXAMPLES = [
  { label: 'Absolute Beginner', text: 'Moi English najanu. Mur grammar ekdom weak.' },
  { label: 'Past Tense Fix', text: 'Yesterday I go school.' },
  { label: 'Ask in Assamese', text: 'What is noun? Assamese bujai diya.' },
  { label: 'Anglo-Assamese Mix', text: 'Yesterday moi market goisilu aru fresh vegetables kinisilu.' },
];

export const PRONUNCIATION_WORDS: {
  id: string;
  level: LearningLevel;
  word: string;
  phonetic: string;
  assameseMeaning: string;
  tip: string;
}[] = [
  { id: 'w1', level: 'level0', word: 'Student', phonetic: '/ˈstjuː.dənt/', assameseMeaning: 'ছাত্ৰ / ছাত্ৰী (Shatro)', tip: 'Say "STOO-dunt" cleanly without adding an "i" sound before S.' },
  { id: 'w2', level: 'level0', word: 'Morning', phonetic: '/ˈmɔː.nɪŋ/', assameseMeaning: 'ৰাতিপুৱা (Rati-puwa)', tip: 'Keep the ending "-ing" soft through your nose without a hard "g".' },
  { id: 'w3', level: 'level1', word: 'Vegetable', phonetic: '/ˈvedʒ.tə.bəl/', assameseMeaning: 'শাক-পাচলি (Xak-pasoli)', tip: '3 syllables: "VEJ-tuh-bul" (not ve-ge-ta-ble).' },
  { id: 'w4', level: 'level2', word: 'Yesterday', phonetic: '/ˈjes.tə.deɪ/', assameseMeaning: 'যোৱাকালি (Juwakali)', tip: 'Stress the first syllable "YES-ter-day".' },
  { id: 'w5', level: 'level3', word: 'Comfortable', phonetic: '/ˈkʌm.fə.tə.bəl/', assameseMeaning: 'আৰামদায়ক (Aramdayok)', tip: 'Pronounce smoothly as "KUMF-tuh-bul".' },
  { id: 'w6', level: 'level4', word: 'Opportunity', phonetic: '/ˌɒp.əˈtjuː.nə.ti/', assameseMeaning: 'সুযোগ (Xujog)', tip: 'Stress the third syllable: "op-er-TOO-ni-tee".' },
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
    level: 'level0',
    focus: 'Simple introductions & clear rhythm',
    sentence: 'Good morning! I am a student, and I am learning English.',
    tip: 'Speak slowly and pause lightly at the comma.',
  },
  {
    id: 'p2',
    level: 'level1',
    focus: 'Clear "th" & vowel rhythm',
    sentence: 'I think this Thursday weather is really warm and pleasant.',
    tip: 'Place the tip of your tongue gently between your front teeth for "think" and "this".',
  },
  {
    id: 'p3',
    level: 'level2',
    focus: 'V vs W distinction',
    sentence: 'We visited a very peaceful village near the wide river.',
    tip: 'For "V", lightly touch your upper teeth to your lower lip; for "W", round your lips.',
  },
  {
    id: 'p4',
    level: 'level2',
    focus: 'S vs SH clarity',
    sentence: 'She surely sells fresh seasonal snacks at the sunny station shop.',
    tip: 'Round your lips slightly forward for "sh" (/ʃ/) and relax them for "s" (/s/).',
  },
  {
    id: 'p5',
    level: 'level3',
    focus: 'Word stress & past tense -ed',
    sentence: 'She planned an unforgettable trip and photographed every mountain sunrise.',
    tip: 'Pronounce "planned" with a crisp /d/ ending and stress "un-for-GET-ta-ble".',
  },
  {
    id: 'p6',
    level: 'level4',
    focus: 'Executive pacing & articulation',
    sentence: 'Our quarterly strategy prioritizes sustainable growth, transparent communication, and measurable impact.',
    tip: 'Pause briefly after each comma and finish the final consonants in "growth" and "impact".',
  },
];

export const INTERVIEW_TRACKS = [
  {
    id: 'hr-general',
    role: 'General & HR Interview',
    summary: 'Tell me about yourself, strengths, weaknesses, and career goals.',
    starterQuestions: [
      'Tell me about yourself and what motivates you.',
      'Describe a challenge you faced recently and how you handled it.',
      'Why do you think you would be a strong fit for this role?',
    ],
  },
  {
    id: 'software-tech',
    role: 'Software & Tech Role',
    summary: 'Project walk-throughs, problem-solving, collaboration, and trade-offs.',
    starterQuestions: [
      'Walk me through a technical project you are proud of building.',
      'How do you debug an issue when the root cause is not obvious?',
      'Tell me about a time you explained a technical idea to a non-technical teammate.',
    ],
  },
  {
    id: 'university-scholarship',
    role: 'University & Scholarship',
    summary: 'Academic ambitions, leadership stories, community impact, and study plans.',
    starterQuestions: [
      'Why have you chosen this field of study, and what impact do you hope to create?',
      'Tell me about a leadership experience that shaped how you work with others.',
      'How do you stay disciplined when juggling multiple deadlines?',
    ],
  },
  {
    id: 'client-leadership',
    role: 'Management & Client Pitch',
    summary: 'Handling tough questions, presenting KPIs, and leading teams.',
    starterQuestions: [
      'How do you align stakeholders when two teams have competing priorities?',
      'Tell me about a time you turned around a tight deadline.',
      'How would you present a quarterly update clearly in two minutes?',
    ],
  },
];

export const STARTER_VOCABULARY: Record<
  LearningLevel,
  { word: string; phonetic: string; meaning: string; assameseMeaning: string; example: string }[]
> = {
  level0: [
    {
      word: 'Morning',
      phonetic: '/ˈmɔː.nɪŋ/',
      meaning: 'The early part of the day before noon.',
      assameseMeaning: 'ৰাতিপুৱা (Rati-puwa)',
      example: 'Good morning! How are you today?',
    },
    {
      word: 'Student',
      phonetic: '/ˈstjuː.dənt/',
      meaning: 'A person who is studying at a school, college, or course.',
      assameseMeaning: 'ছাত্ৰ / ছাত্ৰী (Shatro / Shatri)',
      example: 'I am a student and I want to learn English.',
    },
    {
      word: 'Friend',
      phonetic: '/frend/',
      meaning: 'Someone you know well and like spending time with.',
      assameseMeaning: 'বন্ধু (Bondhu)',
      example: 'You are my good friend.',
    },
  ],
  level1: [
    {
      word: 'Daily routine',
      phonetic: '/ˈdeɪ.li ruːˈtiːn/',
      meaning: 'The regular things you do every single day.',
      assameseMeaning: 'প্ৰতিদিনৰ নিয়মীয়া কাম (Protidinor niyomiya kam)',
      example: 'Speaking English for ten minutes is part of my daily routine.',
    },
    {
      word: 'Confident',
      phonetic: '/ˈkɒn.fɪ.dənt/',
      meaning: 'Feeling sure about your own abilities.',
      assameseMeaning: 'আত্মবিশ্বাসী (Atmabishwasi)',
      example: 'I feel more confident every week.',
    },
    {
      word: 'Gradually',
      phonetic: '/ˈɡrædʒ.u.ə.li/',
      meaning: 'Happening slowly over time, step by step.',
      assameseMeaning: 'লাহে লাহে (Lahe lahe)',
      example: 'My English is gradually getting clearer.',
    },
  ],
  level2: [
    {
      word: 'Yesterday',
      phonetic: '/ˈjes.tə.deɪ/',
      meaning: 'The day before today.',
      assameseMeaning: 'যোৱাকালি (Juwakali)',
      example: 'Yesterday, I went to school with my friend.',
    },
    {
      word: 'Catch up',
      phonetic: '/kætʃ ʌp/',
      meaning: 'To talk with someone you have not seen recently and share news.',
      assameseMeaning: 'বহু দিনৰ পিছত খবৰ লোৱা (Bahu dinor pisot khobor lua)',
      example: 'Let us meet for tea this evening and catch up.',
    },
    {
      word: 'Decide',
      phonetic: '/dɪˈsaɪd/',
      meaning: 'To make a choice after thinking about options.',
      assameseMeaning: 'সিদ্ধান্ত লোৱা (Xiddhanto lua)',
      example: 'I decided to practice English every morning.',
    },
  ],
  level3: [
    {
      word: 'Figure out',
      phonetic: '/ˈfɪɡ.ər aʊt/',
      meaning: 'To understand or solve something after thinking about it.',
      assameseMeaning: 'বুজিব পৰা বা সমাধান উলিওৱা (Bujhi pua / homadhan uluwa)',
      example: 'It took me a week to figure out past tense naturally.',
    },
    {
      word: 'Worthwhile',
      phonetic: '/ˌwɜːθˈwaɪl/',
      meaning: 'Valuable enough to justify the time or effort spent.',
      assameseMeaning: 'মূল্যৱান / উপযোগী (Mulyowan)',
      example: 'Practicing spoken English daily is truly worthwhile.',
    },
    {
      word: 'Memorable',
      phonetic: '/ˈmem.ər.ə.bəl/',
      meaning: 'Special and easy to remember for a long time.',
      assameseMeaning: 'স্মৰণীয় (Xmoroniyo)',
      example: 'Our trip to Kaziranga was truly memorable.',
    },
  ],
  level4: [
    {
      word: 'Articulate',
      phonetic: '/ɑːˈtɪk.jə.lət/',
      meaning: 'Able to express thoughts and ideas clearly and effectively.',
      assameseMeaning: 'স্পষ্টকৈ কথা প্ৰকাশ কৰিব পৰা (Sposto koi kotha prokash kora)',
      example: 'She was remarkably articulate during the interview.',
    },
    {
      word: 'Streamline',
      phonetic: '/ˈstriːm.laɪn/',
      meaning: 'To make a process simpler, faster, and more efficient.',
      assameseMeaning: 'প্ৰক্ৰিয়া সহজ আৰু দ্ৰুত কৰা (Prokriya xohoj kora)',
      example: 'We streamlined our workflow and saved four hours each week.',
    },
    {
      word: 'Resilient',
      phonetic: '/rɪˈzɪl.jənt/',
      meaning: 'Able to recover quickly from setbacks and keep improving.',
      assameseMeaning: 'দৃঢ় / সাহসী (Dhridho)',
      example: 'Resilient learners treat mistakes as stepping stones.',
    },
  ],
};
