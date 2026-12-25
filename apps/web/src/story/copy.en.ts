/**
 * The home pages' words in English ("For me" and "For my child"). `copy.am.ts` holds the same in
 * Amharic; the type below keeps the two in step. A dentist reads both before launch.
 */
export type Step = readonly [title: string, text: string];
export interface Treatment {
  /** Its name. */
  t: string;
  /** How the problem feels, in the patient's words. */
  feel: string;
  /** "Good to know". */
  know: string;
  s: readonly Step[];
}
export interface Copy {
  /** The opening walk: the stop, the first words people read there, and a line under them. */
  journey: Record<'me' | 'kid', readonly (readonly [stop: string, phrase: string, text: string])[]>;
  ui: Record<string, string>;
  asks: Record<'me' | 'kid', readonly (readonly [short: string, question: string, answer: string])[]>;
  treats: Record<string, Treatment>;
  ages: readonly { t: string; say: string; what: string; home: string; us: string }[];
  /** Names on the 3D street: the monument, the university wall, the school, the bank compound. */
  city: readonly string[];
  open: Record<'when' | 'now' | 'today' | 'tomorrow' | 'monday', string>;
}

export const en: Copy = {
  journey: {
    me: [
      ['On the way', 'Yegna means “ours”. That includes you.', 'This is your clinic too. Come as you are.'],
      ['Welcome', 'Come in. We are glad you came.', 'A warm hello first. The teeth can wait a minute.'],
      [
        'In the chair',
        'Nothing starts until you say yes.',
        'We look, show you what we see, and explain every step.',
      ],
      [
        'Back home',
        'Then go home and laugh out loud.',
        'Coffee, kolo and the people you love. That is what teeth are for.',
      ],
    ],
    kid: [
      ['At home', 'Small teeth. Big day.', 'Play dentist with teddy the night before. It helps.'],
      ['Hello', 'First, we make a friend.', 'We talk to your child first, and take our time.'],
      [
        'In the chair',
        'Then we count teeth together.',
        'We show each thing before we use it. You stay close.',
      ],
      ['Well done', 'And they go home proud.', 'With a story to tell at dinner.'],
    ],
  },
  ui: {
    who: 'Who is the visit for?',
    forMe: 'For me',
    forKid: 'For my child',
    stopsLabel: 'One visit, from start to finish',
    askedTitleMe: 'What people ask us first',
    askedTitleKid: 'What parents ask us first',
    call: 'Call',
    navGrow: 'Growing up',
    navTreat: 'Treatments',
    navVisit: 'Your visit',
    navFind: 'Find us',
    growTitle: 'We will be there as they grow up',
    growLead:
      "Slide to your child's age. See what is happening with their teeth, and what you can do together.",
    jump: 'Jump to an age',
    babyTeeth: 'baby teeth',
    adultTeeth: 'adult teeth',
    atHome: 'At home',
    withUs: 'With us',
    growNote:
      'Ages and tooth counts are typical. Children grow at their own pace, and a little early or late is common.',
    treatTitleMe: 'Does this feel familiar?',
    treatLeadMe: 'Four everyday problems. Tap yours, and see how a visit usually goes.',
    treatTitleKid: 'What children come to us for',
    treatLeadKid: 'Watch it together before you come, so your child knows what to expect.',
    treatChoose: 'Choose a treatment',
    play: 'Play',
    pause: 'Pause',
    again: 'Watch again',
    know: 'Good to know:',
    treatNote:
      'These pictures are simplified. Every mouth is different, so your dentist examines you and explains your own options first.',
    enamel: 'enamel',
    nerve: 'nerve',
    gum: 'gum',
    dayLead: 'We do many more treatments.',
    dayAll: 'Read about every treatment',
    visitTitleMe: 'Your first visit, step by step',
    visitTitleKid: 'A calm first visit, step by step',
    v1me: 'You call',
    v1meText: 'We find a day and time that suits you.',
    v2me: 'We look and explain',
    v2meText: 'We ask about your health, check your teeth and gums, and show you what we found.',
    v3me: "Why we don't list prices",
    v3meText: 'Treatment differs from person to person, so the price does too.',
    v4me: 'You decide',
    v4meText: 'Nothing is done without your agreement. Take time to think if you want it.',
    v1kid: 'Before: keep it simple',
    v1kidText: 'Say “They will count your teeth.” Leave out words like needle or pain.',
    v2kid: 'Bring a friend',
    v2kidText: 'A favourite toy can sit in the chair first. Come rested and fed.',
    v3kid: 'In the room: together',
    v3kidText: "We show each thing before we use it, and go at your child's pace.",
    v4kid: 'After: you decide',
    v4kidText:
      'We explain what we saw and the price of any treatment. Nothing starts without your agreement.',
    questions: 'More questions, answered',
    findTitle: 'We are right across from the school.',
    directions: 'Open directions',
    wayText:
      'From the 6 Kilo monument, go north towards Entoto. Turn left where the Addis Ababa University wall ends, then go straight until you reach Etege Menen school. Right in front of it is the Dashen Bank compound. We are inside.',
    cityLabel:
      'A small 3D model of the way: north from the 6 Kilo monument along the Addis Ababa University wall, left where the wall ends, then straight to Etege Menen school, with the Dashen Bank compound and the clinic right in front of it. Not to scale.',
    cityNote: 'Drag to look around. A simple model, not to scale.',
    driver: 'Show this to your driver',
    large: 'Show it large',
    copy: 'Copy address',
    copied: 'Copied',
    driverDialog: 'Address for your driver',
    close: 'Close',
    callClinic: 'Call the clinic',
    hours: '3:00 to 12:00',
    hoursText: 'Monday to Saturday, Ethiopian time. That is 9:00 to 18:00.',
    hoursClosed: 'Closed on Sundays and public holidays.',
    detailsLabel: 'Address, hours and phone',
    callUs: 'Call us',
    callText: 'We book by phone, in Amharic or English. Lost on the way? Call, and we will guide you in.',
  },
  asks: {
    me: [
      ['Pain', 'Will it hurt?', 'If it could, we numb the area first. Raise a hand and we stop.'],
      ['Price', 'What will it cost?', "Every person's treatment is different, so the price is too."],
      ['First visit', 'What happens first?', 'We look, then explain. You decide.'],
      ['Toothache', 'Can you see me soon?', 'Call us. We look for the earliest free time.'],
    ],
    kid: [
      ['Fear', 'Will my child be scared?', 'Many are, at first. We go slowly and show each thing first.'],
      ['First visit', 'When should we first come?', 'Around the first birthday, or with the first tooth.'],
      [
        'Baby teeth',
        "Don't they fall out anyway?",
        'Yes. Until then your child eats and talks with them, and they keep a place for adult teeth.',
      ],
      [
        'Get ready',
        'How do I prepare my child?',
        'Count the teddy’s teeth together. Come when your child is rested.',
      ],
    ],
  },
  treats: {
    cleaning: {
      t: 'Cleaning',
      feel: 'My gums bleed when I brush',
      know: 'Brushing cannot lift hardened tartar. Cleaning tools can.',
      s: [
        [
          'One morning',
          'You brush, and there is red in the sink. It happens to many people, and it is worth a visit.',
        ],
        ['What we find', 'Tartar has hardened along the gum. The gum is sore, so it bleeds easily.'],
        [
          'We lift it away',
          'We take the tartar off, tooth by tooth, with water to rinse. Sore gums can bleed a little.',
        ],
        ['We polish', 'A soft spinning cup makes every surface smooth. It tickles.'],
        ['Back at the mirror', 'Smooth teeth, and you know which spots to look after at home.'],
      ],
    },
    filling: {
      t: 'Filling',
      feel: 'Something cold makes me jump',
      know: 'A filling can match the colour of your tooth.',
      s: [
        ['One cold sip', 'A sweet drink, and suddenly a sharp sting on one side.'],
        ['What we find', 'The dark part is decay. It has gone through the hard outside of the tooth.'],
        ['We numb the area', 'A small pinch, then heavy and tingly. We wait until it is asleep.'],
        [
          'We clean it out',
          'We remove only the soft, decayed part. You feel buzzing and water. Raise a hand and we stop.',
        ],
        ['We build it back', 'We fill it in thin layers, and a light hardens each one.'],
        ['Coffee again', 'We check that your bite feels right, and you go back to your day.'],
      ],
    },
    rootcanal: {
      t: 'Root canal',
      feel: 'The pain wakes me at night',
      know: 'It is a way to keep your own tooth. It often takes more than one visit.',
      s: [
        ['In the middle of the night', 'The tooth throbs, and nobody can sleep with that.'],
        ['What we find', 'The decay has reached the nerve, deep in the middle of the tooth.'],
        [
          'We numb and open it',
          'Once it is asleep, we make a small opening at the top. Raise a hand and we stop.',
        ],
        ['We clean inside', 'Fine files clear out the sick nerve, and we rinse the space.'],
        [
          'We fill and close it',
          'We fill the clean canals to the tip and close the top. Many of these teeth then get a crown.',
        ],
        ['A quiet night', 'Some tenderness is common at first. We tell you what to expect.'],
      ],
    },
    extraction: {
      t: 'Taking a tooth out',
      feel: 'I cannot chew on that side',
      know: 'We show you how to look after the place before you go home, and we can talk about replacing the tooth.',
      s: [
        ['At the table', 'The food is good, but one tooth makes every bite hard.'],
        [
          'We look for another way',
          'We first check if the tooth can stay. If it cannot, we show you why, and you decide.',
        ],
        [
          'We numb the area',
          'A small pinch, then heavy and tingly. We test that it is asleep before we begin.',
        ],
        [
          'We ease it loose',
          'We rock it slowly. You feel pushing, and a little blood is normal. Raise a hand and we stop.',
        ],
        ['It lifts out', 'The empty place fills with blood. That is how healing begins.'],
        ['A soft pad', 'You bite on a clean pad while the bleeding slows.'],
        ['Together again', 'Once it has healed, back to the table with the family.'],
      ],
    },
    kfirst: {
      t: 'First check-up',
      feel: 'It is our first time',
      know: 'The first visits are short. Getting to know us is the whole point.',
      s: [
        ['We say hello', 'We talk to your child first. A few shy minutes are fine.'],
        [
          'We count the teeth',
          'One, two, three, out loud and together. A small mirror helps us see the back.',
        ],
        ['Well done!', 'You hear how the teeth are growing, and your child goes home proud.'],
      ],
    },
    kfill: {
      t: 'Filling a baby tooth',
      feel: 'Sweets make the tooth hurt',
      know: 'A baby tooth holds the place for the adult tooth growing below it.',
      s: [
        ['After the lollipop', 'Something sweet, and then a small hand on the cheek.'],
        ['What we find', 'A hole in a baby tooth. Look below: the adult tooth is already waiting.'],
        ['We help it sleep', 'We explain it in simple words. A pinch, then a funny, fat lip.'],
        ['We clean it', 'Only the soft part goes. If your child raises a hand, we stop.'],
        [
          'We fill it',
          'Layer by layer, with a bright light. Watch the numb lip after: children like to bite it.',
        ],
        ['Ready to chew', 'The tooth can keep its place until it is time to fall out.'],
      ],
    },
    kout: {
      t: 'Taking out a baby tooth',
      feel: 'A tooth is loose and will not fall',
      know: 'Most baby teeth fall out by themselves. We only help when there is a reason.',
      s: [
        ['It wobbles', 'Every child knows this moment. Mostly, we just wait.'],
        ['We numb it', 'If it needs help, we first make it sleep, and say what each step feels like.'],
        ['Out it comes', 'A push, and done. A little blood is normal, and it soon slows.'],
        ['A soft pad', 'Your child bites on a clean pad for a while.'],
        ['Something to show', 'A gap, a story, and an adult tooth on its way.'],
      ],
    },
  },
  ages: [
    {
      t: 'About 1 year old',
      say: 'Ba! Four up, two down.',
      what: 'The first teeth have come through, usually at the front. Every new one is a reason to smile, and sometimes to dribble.',
      home: 'You do the brushing. A thin smear of toothpaste, morning and bedtime.',
      us: 'A first hello. A short look from the safety of your lap.',
    },
    {
      t: 'About 3 years old',
      say: 'I can brush! A bit.',
      what: 'The whole first set is usually here: twenty small teeth, with little spaces that leave room for bigger ones.',
      home: 'Toothpaste the size of a pea. Let them try, then you finish.',
      us: 'We count the teeth together and make friends with the chair.',
    },
    {
      t: 'About 7 years old',
      say: 'Look, it came out!',
      what: 'The gap-tooth years. Big front teeth arrive, and four adult teeth quietly come in at the very back.',
      home: 'They brush, you check. Look right to the back.',
      us: 'We watch the new teeth come in, and check the ones you cannot see.',
    },
    {
      t: 'About 10 years old',
      say: 'My smile is changing.',
      what: 'Half baby teeth, half grown-up teeth. It can look a little untidy for a while, and that is common.',
      home: 'They brush alone. A quick look from you still helps.',
      us: 'A good age to see if there is room for every tooth.',
    },
    {
      t: 'About 13 years old',
      say: 'All grown. Almost.',
      what: 'The adult teeth are mostly in place. This is the smile they take into the rest of their life.',
      home: 'Twice a day, and in between the teeth too.',
      us: 'We help them take over the care of their own smile.',
    },
  ],
  city: ['6 Kilo', 'University wall', 'Etege Menen school', 'Dashen Bank compound'],
  open: {
    when: 'When we are open',
    now: 'Open now, until 12:00',
    today: 'Closed now. Opens today at 3:00',
    tomorrow: 'Closed now. Opens tomorrow at 3:00',
    monday: 'Closed now. Opens on Monday at 3:00',
  },
};
