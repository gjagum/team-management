import { Hono } from 'hono';

/**
 * "Quote of the Day" for the dashboard banner.
 *
 * The pool is curated per category (motivation, communication, quality,
 * teamwork, work-life balance, diversity, gratitude). The category rotates
 * daily and the quote inside it is picked from the date, so:
 *   - everyone sees the same quote for the whole day,
 *   - it changes at midnight,
 *   - a restart does not reshuffle it mid-day.
 */
const quotesRouter = new Hono();

interface Quote {
  text: string;
  author: string;
  category: string;
  application: string;
}

const CATEGORIES: string[] = [
  "Motivation & Fresh Starts",
  "Communication",
  "Quality & Excellence",
  "Teamwork & Collaboration",
  "Work-Life Balance & Wellbeing",
  "Diversity & Respect",
  "Gratitude & Celebration",
];

const QUOTES: Quote[] = [
  {
    category: "Motivation & Fresh Starts",
    text: "The journey of a thousand miles begins with a single step.",
    author: "Lao Tzu",
    application: "Big tasks feel lighter once you do the first small step: open the file, send the first email, make the first call.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "Well begun is half done.",
    author: "Aristotle",
    application: "Time spent planning at the start (clear goals, a short checklist) saves rework later.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "Start where you are. Use what you have. Do what you can.",
    author: "Arthur Ashe",
    application: "Don't wait for perfect conditions or resources. Take today's next step with what you have.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "Nothing will work unless you do.",
    author: "Maya Angelou",
    application: "Goals need action. Pick one task you planned this week and finish it today.",
  },
  {
    category: "Communication",
    text: "The most important thing in communication is hearing what isn't said.",
    author: "Peter Drucker",
    application: "Listen for the concern behind the words. If a colleague says \"it's fine\" hesitantly, ask a follow-up question.",
  },
  {
    category: "Communication",
    text: "Seek first to understand, then to be understood.",
    author: "Stephen R. Covey",
    application: "Before replying or pushing your view, restate what the other person said to confirm you understood.",
  },
  {
    category: "Communication",
    text: "We have two ears and one mouth so that we can listen twice as much as we speak.",
    author: "Epictetus",
    application: "In meetings, listen more than you talk. Let people finish before you respond.",
  },
  {
    category: "Communication",
    text: "Communication works for those who work at it.",
    author: "John Powell",
    application: "Good communication takes effort: write clear emails, confirm deadlines, and follow up instead of assuming.",
  },
  {
    category: "Quality & Excellence",
    text: "Quality is not an act, it is a habit.",
    author: "Will Durant (often attributed to Aristotle)",
    application: "Do your quality checks every time, not only when a deadline or client is watching. Review your work before sending it.",
  },
  {
    category: "Quality & Excellence",
    text: "Quality is never an accident; it is always the result of intelligent effort.",
    author: "John Ruskin",
    application: "Good results come from deliberate effort: a clear procedure, a second look, and learning from errors.",
  },
  {
    category: "Quality & Excellence",
    text: "Excellence is doing ordinary things extraordinarily well.",
    author: "John W. Gardner",
    application: "Excellence lives in the basics: accurate records, on-time updates and tidy files, done consistently.",
  },
  {
    category: "Quality & Excellence",
    text: "Quality is everyone's responsibility.",
    author: "W. Edwards Deming",
    application: "Quality isn't one member's job. Everyone who touches a task is responsible for getting it right.",
  },
  {
    category: "Quality & Excellence",
    text: "Whatever is worth doing is worth doing well.",
    author: "Lord Chesterfield",
    application: "Even routine tasks deserve full attention. Take the extra minute to do it properly.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Alone we can do so little; together we can do so much.",
    author: "Helen Keller",
    application: "Share the workload and ask for help. Combined skills solve problems no one can solve alone.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Coming together is a beginning; keeping together is progress; working together is success.",
    author: "Henry Ford",
    application: "Teams are built over time: stay aligned, keep in step, then deliver together. Check in regularly, not only at crunch time.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Talent wins games, but teamwork and intelligence win championships.",
    author: "Michael Jordan",
    application: "Individual skill matters, but sharing information and supporting others is what wins projects.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Great things in business are never done by one person; they're done by a team of people.",
    author: "Steve Jobs",
    application: "Big results never come from one person. Credit contributors and bring the right people in early.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Almost everything will work again if you unplug it for a few minutes, including you.",
    author: "Anne Lamott",
    application: "Take real breaks: step away from your screen, walk, breathe. You'll come back sharper.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Take rest; a field that has rested gives a bountiful crop.",
    author: "Ovid",
    application: "Rest is part of productivity. Protect your days off and use your leave.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "You can do anything, but not everything.",
    author: "David Allen",
    application: "Prioritize. Decide what truly matters this week and let go of the rest without guilt.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "It is not enough to be busy; so are the ants. The question is: what are we busy about?",
    author: "Henry David Thoreau",
    application: "Being busy isn't the same as being effective. Ask whether your tasks serve your goals.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "How we spend our days is, of course, how we spend our lives.",
    author: "Annie Dillard",
    application: "Your daily habits add up to your life. Make time for family, health and things you enjoy, not only work.",
  },
  {
    category: "Diversity & Respect",
    text: "Diversity is being invited to the party; inclusion is being asked to dance.",
    author: "Verna Myers",
    application: "Invite everyone's input, and make sure quieter voices are heard, not just present.",
  },
  {
    category: "Diversity & Respect",
    text: "Respect for ourselves guides our morals; respect for others guides our manners.",
    author: "Laurence Sterne",
    application: "Respect shows in daily manners: be courteous, be on time, and speak kindly to everyone, whatever their role.",
  },
  {
    category: "Diversity & Respect",
    text: "Strength lies in differences, not in similarities.",
    author: "Stephen R. Covey",
    application: "Different backgrounds and viewpoints make better solutions. Welcome disagreement and learn from it.",
  },
  {
    category: "Diversity & Respect",
    text: "In diversity there is beauty and there is strength.",
    author: "Maya Angelou",
    application: "Diverse teams are stronger and more creative. Value what each person brings.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "Whether you think you can, or you think you can't, you're right.",
    author: "Henry Ford",
    application: "Mindset shapes outcomes. Approach a tough task believing you can figure it out.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "It always seems impossible until it's done.",
    author: "Nelson Mandela",
    application: "Hard goals feel impossible at the start. Break them into steps and keep going.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "Success is the sum of small efforts, repeated day in and day out.",
    author: "Robert Collier",
    application: "Small daily efforts add up. A little progress each day beats waiting for one big push.",
  },
  {
    category: "Motivation & Fresh Starts",
    text: "The only way to do great work is to love what you do.",
    author: "Steve Jobs",
    application: "Look for what you enjoy in your work and seek tasks or roles that fit your strengths.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "If you want to go fast, go alone. If you want to go far, go together.",
    author: "African proverb",
    application: "Working alone is fine for small tasks, but lasting results need collaboration. Take time to bring others along.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Teamwork makes the dream work.",
    author: "John C. Maxwell",
    application: "Shared effort makes shared goals reachable. Ask how you can help a teammate this week.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Individually, we are one drop. Together, we are an ocean.",
    author: "Ryunosuke Satoro",
    application: "Your contribution matters most when combined with others'. Link your work to the team's goals.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "The strength of the team is each individual member. The strength of each member is the team.",
    author: "Phil Jackson",
    application: "A strong team needs reliable individuals who look out for each other. Do your part and support others.",
  },
  {
    category: "Teamwork & Collaboration",
    text: "Many hands make light work.",
    author: "English proverb",
    application: "Delegate and share tasks. Spreading the work makes it lighter and faster.",
  },
  {
    category: "Quality & Excellence",
    text: "Quality means doing it right when no one is looking.",
    author: "Henry Ford",
    application: "Integrity in quality means doing it right even when no one will check.",
  },
  {
    category: "Quality & Excellence",
    text: "Perfection is not attainable, but if we chase perfection we can catch excellence.",
    author: "Vince Lombardi",
    application: "You may never be perfect, but aiming for it raises your standards. Aim high and improve each time.",
  },
  {
    category: "Quality & Excellence",
    text: "Quality in a service or product is not what you put into it. It is what the client or customer gets out of it.",
    author: "Peter Drucker",
    application: "Quality is judged by the person receiving your work. Ask what your client or colleague actually needs.",
  },
  {
    category: "Quality & Excellence",
    text: "If you can't describe what you are doing as a process, you don't know what you're doing.",
    author: "W. Edwards Deming",
    application: "Document your steps. A task written as a clear process (SOP, checklist) can be repeated and improved.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Health is not valued till sickness comes.",
    author: "Thomas Fuller",
    application: "Look after your health before problems appear: sleep, meals, breaks and check-ups.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Lack of direction, not lack of time, is the problem. We all have twenty-four hour days.",
    author: "Zig Ziglar",
    application: "Everyone has the same hours. Set clear priorities and plan your day around them.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Rest is not idleness.",
    author: "John Lubbock",
    application: "Rest is not wasted time. Time off restores energy and creativity.",
  },
  {
    category: "Work-Life Balance & Wellbeing",
    text: "Happiness is not a matter of intensity but of balance, order, rhythm and harmony.",
    author: "Thomas Merton",
    application: "Aim for a steady rhythm between work, rest and relationships instead of extremes.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Gratitude unlocks the fullness of life. It turns what we have into enough, and more.",
    author: "Melody Beattie",
    application: "Notice what you already have: a steady job, supportive coworkers, a team that works. Gratitude improves outlook.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Feeling gratitude and not expressing it is like wrapping a present and not giving it.",
    author: "William Arthur Ward",
    application: "Say thank you out loud. A short message to a colleague takes seconds and means a lot.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Appreciation can make a day, even change a life.",
    author: "Margaret Cousins",
    application: "A sincere compliment or acknowledgement can lift someone's whole day. Give one today.",
  },
  {
    category: "Gratitude & Celebration",
    text: "The deepest craving of human nature is the need to be appreciated.",
    author: "William James",
    application: "People want their work noticed. Recognize colleagues' effort, ideally in front of others.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Gratitude is not only the greatest of virtues, but the parent of all others.",
    author: "Cicero",
    application: "Gratitude strengthens other values like humility, generosity and respect. Practice it daily.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Celebrate what you've accomplished, but raise the bar a little higher each time you succeed.",
    author: "Mia Hamm",
    application: "Pause to celebrate your wins, then set a slightly higher goal for next year.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Let us be grateful to the people who make us happy; they are the charming gardeners who make our souls blossom.",
    author: "Marcel Proust",
    application: "Thank the people who make your work and life better: colleagues, family and friends.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Success is best when it's shared.",
    author: "Howard Schultz",
    application: "Share credit. Celebrate team results together.",
  },
  {
    category: "Gratitude & Celebration",
    text: "Joy is what happens to us when we allow ourselves to recognize how good things really are.",
    author: "Marianne Williamson",
    application: "Take a moment to notice what's going well, even small things, and enjoy it.",
  },
];

function dateKey(input?: string): string {
  if (input && /^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

quotesRouter.get('/daily', (c) => {
  const date = dateKey(c.req.query('date'));
  const day = dayNumber(date);

  // Rotate the category daily; pick the quote inside it from the date.
  const category = CATEGORIES[day % CATEGORIES.length];
  const pool = QUOTES.filter((q) => q.category === category);
  const quote = pool[hash(date) % pool.length];

  return c.json({ ...quote, date, source: 'curated' });
});

export default quotesRouter;
