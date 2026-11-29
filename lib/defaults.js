// Preloaded log for VIT Pune, ME-D, Semester 1, Batch B3 (German).
// Used only when Redis has no document yet. Once you save, your copy is the record,
// including empty days and lists you have deleted.

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const DAY_LABELS = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

export function defaultTimetable() {
  return {
    mon: [
      '12:00-13:00 Robotics Theory (E312)',
      '13:00-14:00 Calculus Theory (E312)',
      '14:00-15:00 Calculus Tutorial (E302)',
    ],
    tue: [
      '08:00-10:00 Programming Lab (E111)',
      '10:00-11:00 Design Thinking Theory (E216)',
      '11:00-12:00 Environmental Studies Theory (E216)',
      '13:00-14:00 Robotics Theory (E215)',
    ],
    wed: [
      '09:00-10:00 Environmental Studies Theory (E305)',
      '10:00-11:00 Calculus Theory (E305)',
      '12:00-14:00 Logic and Aptitude Theory (E312)',
      '14:00-15:00 Programming Theory (E312)',
    ],
    thu: [
      '08:00-10:00 Robotics Lab (E302)',
      '10:00-11:00 Calculus Theory (E312)',
      '11:00-12:00 Programming Theory (E312)',
    ],
    fri: [
      '10:00-11:00 Design Thinking Theory (E310)',
      '12:00-13:00 Language slot (E312, German)',
      '13:00-14:00 Environmental Studies Theory (E312)',
      '14:00-16:00 Programming Lab (E111)',
    ],
    sat: [],
    sun: [],
  };
}

export function defaultRoutine() {
  return [
    { id: 'wake', time: '05:30', label: 'Wake, water, no phone' },
    { id: 'workout', time: '06:00', label: 'Workout' },
    { id: 'breakfast', time: '07:00', label: 'Protein breakfast' },
    { id: 'college', time: '08:00-16:00', label: 'College' },
    { id: 'study', time: '17:00', label: 'Deep study' },
    { id: 'dinner', time: '19:00', label: 'Dinner and walk' },
    { id: 'skill', time: '20:00', label: 'Skill block (code, German, design thinking)' },
    { id: 'read', time: '21:30', label: 'Read 20 pages' },
    { id: 'plan', time: '22:00', label: 'Plan tomorrow, screens off' },
    { id: 'sleep', time: '22:30', label: 'Sleep' },
  ];
}

export function defaultHabits() {
  return [
    { id: 'water3', label: 'Water 3L' },
    { id: 'nojunk', label: 'No junk food' },
    { id: 'noreels', label: 'No reels' },
    { id: 'german', label: '30 min German' },
    { id: 'journal', label: 'Journal' },
  ];
}

export function blankDocument(today) {
  return {
    routine: defaultRoutine(),
    habits: defaultHabits(),
    timetable: defaultTimetable(),
    days: {},
    clean: { lastReset: today, best: 0 },
    books: [],
    skills: [],
  };
}

function asRoutine(list) {
  if (!Array.isArray(list)) return null;
  return list
    .filter((item) => item && typeof item === 'object' && item.id)
    .map((item) => ({
      id: String(item.id),
      time: String(item.time || ''),
      label: String(item.label || ''),
    }));
}

function asHabits(list) {
  if (!Array.isArray(list)) return null;
  return list
    .filter((item) => item && typeof item === 'object' && item.id)
    .map((item) => ({
      id: String(item.id),
      label: String(item.label || ''),
    }));
}

function asBooks(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item === 'object' && item.id)
    .map((item) => ({
      id: String(item.id),
      title: String(item.title || ''),
      done: Boolean(item.done),
    }));
}

function asSkills(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item === 'object' && item.id && item.at)
    .map((item) => ({
      id: String(item.id),
      text: String(item.text || ''),
      at: String(item.at),
    }));
}

// Fill missing pieces without resurrecting lists the user has cleared.
export function normalizeDocument(raw, today) {
  const blank = blankDocument(today);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return blank;

  const timetable = { ...blank.timetable };
  const storedWeek = raw.timetable && typeof raw.timetable === 'object' ? raw.timetable : null;
  if (storedWeek) {
    for (const key of DAY_KEYS) {
      if (Array.isArray(storedWeek[key])) {
        timetable[key] = storedWeek[key].filter((line) => typeof line === 'string');
      }
    }
  }

  const routine = asRoutine(raw.routine);
  const habits = asHabits(raw.habits);
  const lastReset = typeof raw.clean?.lastReset === 'string' ? raw.clean.lastReset : today;
  const best = Number(raw.clean?.best);

  return {
    routine: routine || blank.routine,
    habits: habits || blank.habits,
    timetable: storedWeek ? timetable : blank.timetable,
    days: raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days) ? raw.days : {},
    clean: { lastReset, best: Number.isFinite(best) ? best : 0 },
    books: asBooks(raw.books),
    skills: asSkills(raw.skills),
  };
}
