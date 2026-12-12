/** Our Story page copy — final draft. Keep claims/quotes/stats verbatim. */

/** Local brand photography under /public/images (story graphics TBD later) */
export const ABOUT_MEDIA = {
  hero: {
    src: "/images/our-story-fabric.png",
    alt: "Close-up of SHIFTKNIT fabric draped in soft folds",
  },
  fabric: {
    src: "/images/our-story-fabric.png",
    alt: "SHIFTKNIT fabric texture close-up",
  },
  stretch: {
    src: "/images/fabric-4way-stretch.jpg",
    alt: "Hands stretching a navy ShiftsHappn scrub top to show four-way give",
  },
} as const;

export const ABOUT_SEO = {
  title: "Our Story | ShiftsHappn: Nova Scotia’s First Scrubs Brand",
  description:
    "ShiftsHappn is Canadian-owned and started in Halifax. After six months listening to HRM healthcare workers, we built scrubs brought straight to you with no shipping fees, no duties and no waiting.",
  path: "/about",
} as const;

export const ABOUT_HERO = {
  eyebrow: "ShiftsHappn",
  headline: "Real Shifts. Real Scrubs.",
  support:
    "Canadian-owned. Started in Halifax. Built from six months of listening to the people who wear scrubs every day.",
  careLine: "You take care of everyone. We take care of you.",
} as const;

export const WHY_WE_STARTED = {
  eyebrow: "Origins",
  headline: "Why we started",
  paragraphs: [
    "ShiftsHappn was started right here in Halifax by two friends, Parag Anand and Keshav Angra.",
    "Neither of us is a nurse. But we have friends who are, and we’ve spent enough time around healthcare workers to see what you deal with every day.",
    "In 2025, there was a lot of talk about Canada becoming “the 51st state,” and many Canadians started asking a simple question: where does my money actually go? We asked it about scrubs. We found very few Canadian-owned scrubs brands. Most of what healthcare workers here were buying came from big companies based outside Canada, selling in our neighbourhoods and taking the money with them.",
    "And healthcare workers were paying a lot. At a time when Canadians were already stretched, the people working the hardest, the ones who look after the rest of us, were paying the most for the clothes they need to do it.",
    "So we decided to do our part: make great scrubs at fair prices for one of the hardest-working groups of people in this country. Scrubs you’re proud to wear, with a little something extra. A brand from your own backyard, flying the same flag you do.",
    "That’s how ShiftsHappn became Nova Scotia’s first scrubs brand.",
  ],
} as const;

export const WE_ASKED = {
  eyebrow: "Listening first",
  headline: "We asked before we made anything",
  intro: [
    "Before we made a single scrub, we did something most brands skip. We asked.",
    "For six months, we went to hospitals across HRM, including the Halifax Infirmary, the VG and the IWK, and talked to the people wearing scrubs every day. We had thousands of conversations and collected 70 detailed surveys. What do you hate about your scrubs? What do you wish someone would fix? What makes you love a brand, or leave one?",
    "Some of what we heard has stayed with us:",
  ],
  quotes: [
    {
      text: "We’re one of the few professions in the province whose uniforms are not paid for or compensated for. We work hard and deserve good quality, comfortable scrubs.",
      cite: "Nurse, HRM",
    },
    {
      text: "Ever too often brands are trying to be competitive and forget about the small man.",
      cite: "Nurse, HRM",
    },
    {
      text: "I’ve got a long road ahead of me in health care. I want a brand that’ll always be there, always be accessible.",
      cite: "Nursing student, HRM",
    },
  ],
  stat: {
    value: "48",
    of: "70",
    label:
      "Of the 70 people we surveyed, 48 said the thing that frustrated them most about scrubs was the price.",
  },
  closing:
    "So we took all of it: the pockets people asked for, the fit, the colours and the price. We tried sample after sample of fabric, and only then placed our first big order.",
} as const;

export const WHY_NAME = {
  eyebrow: "The name",
  headline: "Why “ShiftsHappn”?",
  paragraphs: [
    "Yes, we know. Say it out loud. We’ve heard it all, and we’re fine with it. (Parag’s partner came up with the name, and she knew exactly what she was doing.)",
    "It’s two words made one: shifts happen. The meaning underneath is the part we hold on to.",
    "Twice a day, the Bay of Fundy empties out and fills back up. It has the highest tides in the world. It’s one of the biggest changes in nature, and nobody calls it easy. But everybody who’s seen it calls it beautiful.",
    "Healthcare is full of shifts like that. The first time you take a patient with no one at your elbow. Your first night as a nurse, not a student. Standing on your own two feet for the first time is scary, and it’s big. It’s also the moment you become who you’ve spent years working toward.",
    "That’s the shift this brand is named after. Every scrub we make is for that moment, and every one after it.",
  ],
} as const;

export const SHIFT_DROP = {
  eyebrow: "What we do differently",
  headline: "Shift Drop",
  intro: [
    "You have endless options when it comes to scrubs, and that’s a good thing. We’re not trying to be the loudest. We’re trying to take away the parts that hurt.",
    "It’s called Shift Drop. Instead of ordering online and waiting days or weeks for a box to cross a border, we bring your order to you, at your hospital or campus, on a set day.",
  ],
  howHeadline: "How Shift Drop works",
  howLead: "Skip the boxes crossing borders. Your scrubs come to you.",
  steps: [
    {
      number: "1",
      title: "Pick your scrubs.",
      body: "Choose your style, colour and size.",
    },
    {
      number: "2",
      title: "Tell us where to find you.",
      body: "Add your details and your hospital or campus. We’ll email to confirm your order and how to pay before anything is charged.",
    },
    {
      number: "3",
      title: "We bring them to you.",
      body: "On Shift Drop day, your scrubs arrive right where you work or study.",
    },
  ],
  benefitsHeadline: "That means:",
  benefits: [
    { icon: "fee" as const, label: "No shipping fees" },
    { icon: "duty" as const, label: "No duties" },
    { icon: "wait" as const, label: "No waiting on a carrier" },
    {
      icon: "halifax" as const,
      label:
        "If a size needs swapping, you’re talking to a team in Halifax, not a warehouse in another country",
    },
  ],
  closing:
    "You skip the wait and the extra charges that quietly push the price up. And the money you spend goes to a Canadian company, run by people who live here.",
} as const;

export const WHO_FOR = {
  eyebrow: "Audience",
  headline: "Who we make them for",
  audiences: [
    "Nurses",
    "Nursing students and new grads",
    "Care-home and allied health staff",
    "The guys in healthcare too, with men’s styles",
  ],
  sizes: "Sizes: Women’s XS to XXL, men’s S to XXL.",
} as const;

export const STAND_FOR = {
  eyebrow: "Promise",
  headline: "What we stand for",
  paragraphs: [
    "There are things we never want to be: a brand that takes your money and gives nothing back, that stops trying to make things better, or that leaves you feeling you got less than you paid for. We’ve all felt that disappointment, and people who work this hard and give this much shouldn’t have to.",
    "So here’s our promise instead. You take care of everyone else. We want to take care of you. Not just as a customer, but as someone we’re committed to: supported, understood and listened to. If something isn’t right, we want to hear about it.",
    "That commitment goes past scrubs:",
  ],
  commitments: [
    {
      title: "Giving back",
      body: "As we grow, we plan to support the QEII Foundation, which strengthens care at the QEII here in Halifax.",
    },
    {
      title: "Student programs",
      body: "We’re starting programs for nursing students and new grads, so the next generation of healthcare workers has a brand that’s accessible from day one.",
    },
  ],
} as const;

export const ABOUT_SCRUBS = {
  eyebrow: "Product",
  headline: "About our scrubs",
  specs: [
    {
      label: "Fabric",
      body: "All our styles use SHIFTKNIT™, a blend of 72% polyester, 21% rayon and 7% spandex.",
    },
    {
      label: "Care",
      body: "Machine wash cold, inside out. Tumble dry low.",
    },
    {
      label: "Where they’re made",
      body: "Our scrubs are made by our manufacturing partner in China and packed here in Halifax. The company, the decisions and the people behind it are Canadian.",
    },
  ],
  fabricLink: {
    href: "/shiftknit",
    label: "Learn more about SHIFTKNIT™",
  },
} as const;

export const WHERE_GOING = {
  eyebrow: "Looking ahead",
  headline: "Where we’re going",
  paragraphs: [
    "We’re starting from Halifax, and within the next two years we’re going global. But it starts here, with the people who keep this community healthy.",
  ],
  tagline: "Real shifts. Real scrubs. Made for the people who take care of everyone else.",
} as const;

export const ABOUT_CTAS = {
  primary: { href: "/shop", label: "Shop scrubs" },
  secondary: {
    href: "https://instagram.com/shiftshappn",
    label: "Follow Shift Drop updates",
  },
  tertiary: { href: "/contact", label: "Drop us a note" },
  followHandle: "@shiftshappn",
} as const;
