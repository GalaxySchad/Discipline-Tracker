'use client';

import { useEffect, useRef, useState } from 'react';
import { DAY_KEYS, DAY_LABELS, normalizeDocument } from '../lib/defaults';

const PASS_KEY = 'discipline.passcode';
const SAVE_LABEL = { saving: 'Saving', saved: 'Saved', offline: 'Offline' };

// Documents loaded from the server, or already written, are in this set.
// A new object from an edit is not, so the debounce effect can tell them apart
// even when React Strict Mode runs effects twice.
const cleanDocs = new WeakSet();

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'stats', label: 'Stats' },
  { id: 'library', label: 'Library' },
  { id: 'setup', label: 'Setup' },
];

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2, 10);
}

function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayIso() {
  return isoDate(new Date());
}

// Noon avoids DST edges when we only care about calendar days.
function parseDate(iso) {
  return new Date(`${iso}T12:00:00`);
}

function formatLong(iso) {
  return parseDate(iso).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function formatShort(iso) {
  return parseDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function daysBetween(fromIso, toIso) {
  const from = parseDate(fromIso);
  const to = parseDate(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;
  return Math.max(0, Math.round((to - from) / 86400000));
}

function shiftIso(iso, days) {
  const date = parseDate(iso);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

function weekdayKey(iso) {
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][parseDate(iso).getDay()];
}

function weekStart(iso) {
  const date = parseDate(iso);
  if (Number.isNaN(date.getTime())) return iso;
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return isoDate(date);
}

function lastDates(endIso, count) {
  const dates = [];
  for (let i = count - 1; i >= 0; i -= 1) dates.push(shiftIso(endIso, -i));
  return dates;
}

// Past days keep the routine and habit ids that existed when they were edited,
// so renaming the lists later does not rewrite history. Today is always live.
function dayScore(day, routine, habits, live) {
  const routineMap = day?.routine || {};
  const habitMap = day?.habits || {};
  const tasks = Array.isArray(day?.tasks) ? day.tasks : [];
  const routineIds = !live && Array.isArray(day?.routineIds) ? day.routineIds : routine.map((item) => item.id);
  const habitIds = !live && Array.isArray(day?.habitIds) ? day.habitIds : habits.map((item) => item.id);
  const total = routineIds.length + habitIds.length + tasks.length;
  if (!total) return 0;
  const done = routineIds.filter((id) => routineMap[id]).length
    + habitIds.filter((id) => habitMap[id]).length
    + tasks.filter((task) => task.done).length;
  return Math.round((done / total) * 100);
}

// Today stays off the streak until it reaches 70%, so a morning does not wipe the run.
function currentStreak(doc, today) {
  let cursor = today;
  if (dayScore(doc.days[today], doc.routine, doc.habits, true) < 70) {
    cursor = shiftIso(today, -1);
  }
  let count = 0;
  while (count < 2000) {
    const live = cursor === today;
    if (dayScore(doc.days[cursor], doc.routine, doc.habits, live) < 70) break;
    count += 1;
    cursor = shiftIso(cursor, -1);
  }
  return count;
}

function splitClass(line) {
  const match = String(line).match(/^(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})\s+([\s\S]+)$/);
  if (!match) return { when: '', what: line };
  return { when: match[1].replace(/\s+/g, ''), what: match[2] };
}

async function requestData(pass, method, body) {
  let response;
  try {
    response = await fetch('/api/data', {
      method,
      headers: {
        'x-pass': pass,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    const error = new Error('offline');
    error.status = 0;
    throw error;
  }
  if (!response.ok) {
    const error = new Error('request');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function errorText(error) {
  if (error?.status === 401) return 'Wrong passcode.';
  if (error?.status === 503) return 'Storage is not configured yet. Add the Upstash variables and reload.';
  if (error?.status === 0) return 'Can’t reach the server.';
  return 'The log could not be saved.';
}

function RemoveButton({ label, onClick }) {
  return (
    <button type="button" className="icon" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}

function LockScreen({ pending, error, onSubmit }) {
  const [value, setValue] = useState('');

  return (
    <main className="lock">
      <p className="eyebrow">Private record</p>
      <h1>Discipline</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const next = value.trim();
          if (!next || pending) return;
          onSubmit(next);
        }}
      >
        <label htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          name="password"
          type="password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="current-password"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
        />
        <button className="primary" type="submit" disabled={pending || !value.trim()}>
          {pending ? 'Checking' : 'Unlock'}
        </button>
        {error ? <p role="alert" className="alert">{error}</p> : null}
      </form>
    </main>
  );
}

function TodayView({ doc, today, onDay, onReset }) {
  const [confirming, setConfirming] = useState(false);
  const [taskText, setTaskText] = useState('');
  const day = doc.days[today] || {};
  const tasks = Array.isArray(day.tasks) ? day.tasks : [];
  const body = day.body || {};
  const score = dayScore(day, doc.routine, doc.habits, true);
  const streak = currentStreak(doc, today);
  const cleanDays = daysBetween(doc.clean.lastReset, today);
  const best = Math.max(Number(doc.clean.best) || 0, cleanDays);
  const classes = doc.timetable[weekdayKey(today)] || [];

  function setBody(field, value) {
    onDay((next) => {
      next.body = { ...next.body, [field]: value };
      return next;
    });
  }

  return (
    <article>
      <h1>{formatLong(today)}</h1>
      <p className="lede">Routine, habits, and today’s tasks. Today joins the streak once it reaches 70%; until then the streak runs through yesterday.</p>

      <section className="hero" aria-label="Today’s numbers">
        <div>
          <p className={score >= 70 ? 'score-num good' : 'score-num'}>
            {score}<span className="pct">%</span>
          </p>
          <p className="stat-label">Discipline today</p>
        </div>
        <div className="stat">
          <b>{streak}</b>
          <p className="stat-label">Day streak</p>
        </div>
        <div className="stat">
          <b>{cleanDays}</b>
          <p className="stat-label">Clean days · best {best}</p>
          {confirming ? (
            <div className="confirm">
              <button type="button" className="ghost" onClick={() => setConfirming(false)}>Cancel</button>
              <button
                type="button"
                className="textish"
                onClick={() => {
                  setConfirming(false);
                  onReset();
                }}
              >
                Confirm reset
              </button>
            </div>
          ) : (
            <button type="button" className="textish" onClick={() => setConfirming(true)}>Reset clean streak</button>
          )}
        </div>
      </section>

      <h2>College</h2>
      {classes.length === 0 ? <p className="quiet">No classes today.</p> : (
        <div>
          {classes.map((line, index) => {
            const item = splitClass(line);
            return (
              <div className="class-row" key={`${line}-${index}`}>
                <span className="when">{item.when}</span>
                <span>{item.what}</span>
              </div>
            );
          })}
        </div>
      )}

      <h2>Routine</h2>
      <div>
        {doc.routine.map((item) => {
          const checked = Boolean(day.routine?.[item.id]);
          return (
            <label className="check" key={item.id}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onDay((next) => {
                  next.routine = { ...next.routine, [item.id]: !next.routine[item.id] };
                  return next;
                })}
              />
              <span className="time">{item.time}</span>
              <span className="name">{item.label}</span>
            </label>
          );
        })}
      </div>

      <h2>Habits</h2>
      <div>
        {doc.habits.map((item) => (
          <label className="check habit" key={item.id}>
            <input
              type="checkbox"
              checked={Boolean(day.habits?.[item.id])}
              onChange={() => onDay((next) => {
                next.habits = { ...next.habits, [item.id]: !next.habits[item.id] };
                return next;
              })}
            />
            <span className="name">{item.label}</span>
          </label>
        ))}
      </div>

      <h2>Today’s tasks</h2>
      {tasks.length === 0 ? <p className="quiet">Nothing added.</p> : null}
      <div>
        {tasks.map((task, index) => (
          <div className="task" key={task.id}>
            <input
              type="checkbox"
              checked={Boolean(task.done)}
              aria-label={`Mark task ${index + 1} done`}
              onChange={() => onDay((next) => {
                next.tasks = next.tasks.map((item) => (
                  item.id === task.id ? { ...item, done: !item.done } : item
                ));
                return next;
              })}
            />
            <input
              type="text"
              value={task.text}
              aria-label={`Task ${index + 1}`}
              onChange={(event) => onDay((next) => {
                next.tasks = next.tasks.map((item) => (
                  item.id === task.id ? { ...item, text: event.target.value } : item
                ));
                return next;
              })}
            />
            <RemoveButton
              label={`Delete task ${index + 1}`}
              onClick={() => onDay((next) => {
                next.tasks = next.tasks.filter((item) => item.id !== task.id);
                return next;
              })}
            />
          </div>
        ))}
      </div>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const text = taskText.trim();
          if (!text) return;
          onDay((next) => {
            next.tasks = [...next.tasks, { id: uid(), text, done: false }];
            return next;
          });
          setTaskText('');
        }}
      >
        <input
          type="text"
          value={taskText}
          onChange={(event) => setTaskText(event.target.value)}
          placeholder="Add a task"
          aria-label="New task"
        />
        <button className="primary" type="submit">Add</button>
      </form>

      <h2>Body</h2>
      <div className="metrics">
        <label>
          Water (L)
          <input inputMode="decimal" value={body.water || ''} onChange={(event) => setBody('water', event.target.value)} />
        </label>
        <label>
          Sleep (h)
          <input inputMode="decimal" value={body.sleep || ''} onChange={(event) => setBody('sleep', event.target.value)} />
        </label>
        <label>
          Weight (kg)
          <input inputMode="decimal" value={body.weight || ''} onChange={(event) => setBody('weight', event.target.value)} />
        </label>
        <label>
          Steps
          <input inputMode="numeric" value={body.steps || ''} onChange={(event) => setBody('steps', event.target.value)} />
        </label>
      </div>
      <label className="stack">
        Diet
        <textarea value={body.diet || ''} onChange={(event) => setBody('diet', event.target.value)} />
      </label>
      <label className="stack">
        Exercise
        <textarea value={body.exercise || ''} onChange={(event) => setBody('exercise', event.target.value)} />
      </label>
    </article>
  );
}

function WeekView({ doc, onChange }) {
  return (
    <article>
      <h1>Week</h1>
      <p className="lede">VIT Pune · ME-D · Sem 1 · Batch B3 · German. A class is a time, a name, and a room.</p>
      {DAY_KEYS.map((key) => (
        <DayEditor key={key} name={DAY_LABELS[key]} lines={doc.timetable[key] || []} onChange={(lines) => onChange(key, lines)} />
      ))}
    </article>
  );
}

function DayEditor({ name, lines, onChange }) {
  const [draft, setDraft] = useState('');

  return (
    <section className="day-block">
      <h2>{name}</h2>
      {lines.length === 0 ? <p className="quiet">No classes.</p> : null}
      {lines.map((line, index) => (
        <div className="edit-row" key={`${name}-${index}`}>
          <span className="when">{index + 1}</span>
          <input
            type="text"
            value={line}
            aria-label={`${name} class ${index + 1}`}
            onChange={(event) => {
              const next = lines.slice();
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          <RemoveButton
            label={`Delete ${name} class ${index + 1}`}
            onClick={() => onChange(lines.filter((_, item) => item !== index))}
          />
        </div>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const line = draft.trim();
          if (!line) return;
          const next = [...lines, line].sort((a, b) => a.localeCompare(b));
          onChange(next);
          setDraft('');
        }}
      >
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="09:00-10:00 German, E101"
          aria-label={`New class on ${name}`}
        />
        <button className="primary" type="submit">Add</button>
      </form>
    </section>
  );
}

function StatsView({ doc, today }) {
  const dates = lastDates(today, 30);
  const scores = dates.map((date) => dayScore(doc.days[date], doc.routine, doc.habits, date === today));
  const weekAvg = Math.round(scores.slice(-7).reduce((sum, score) => sum + score, 0) / 7);
  const streak = currentStreak(doc, today);
  const width = 300;
  const height = 128;
  const padTop = 14;
  const padBottom = 8;
  const inner = height - padTop - padBottom;
  const gap = 3;
  const barWidth = (width - gap * (scores.length - 1)) / scores.length;
  const yOf = (percent) => padTop + inner - (percent / 100) * inner;

  return (
    <article>
      <h1>Stats</h1>
      <p className="lede">Thirty days ending today. The dashed line is the 70% mark a streak day has to clear.</p>
      <section className="hero" aria-label="Streak and average">
        <div className="stat">
          <b>{streak}</b>
          <p className="stat-label">Current streak</p>
        </div>
        <div className="stat">
          <b>{weekAvg}%</b>
          <p className="stat-label">7-day average</p>
        </div>
      </section>
      <div className="chart-wrap">
        <svg
          className="chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Consistency for 30 days. Today is ${scores[scores.length - 1]} percent. Seven-day average is ${weekAvg} percent.`}
        >
          <line className="target-line" x1="0" x2={width} y1={yOf(70)} y2={yOf(70)} />
          <text className="target-label" x={width} y={yOf(70) - 3} textAnchor="end">70%</text>
          {scores.map((score, index) => {
            const barHeight = Math.max(score === 0 ? 1 : (score / 100) * inner, 1);
            const x = index * (barWidth + gap);
            const y = padTop + inner - barHeight;
            return (
              <rect
                key={dates[index]}
                className={score >= 70 ? 'bar ok' : 'bar'}
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
              >
                <title>{`${dates[index]}: ${score}%`}</title>
              </rect>
            );
          })}
        </svg>
        <div className="axis">
          <span>{formatShort(dates[0])}</span>
          <span>{formatShort(dates[dates.length - 1])}</span>
        </div>
        <p className="legend"><span className="swatch" /> 70% target · green bars cleared it</p>
      </div>
    </article>
  );
}

function LibraryView({ doc, today, onDoc }) {
  const [book, setBook] = useState('');
  const [skill, setSkill] = useState('');
  const start = weekStart(today);
  const weekCount = doc.skills.filter((item) => weekStart(item.at) === start).length;
  const groups = new Map();
  doc.skills.forEach((item) => {
    const key = weekStart(item.at);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  const ordered = [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));

  return (
    <article>
      <h1>Library</h1>
      <p className="lede">Books to finish, and skills as you learn them.</p>

      <h2>Books</h2>
      {doc.books.length === 0 ? <p className="quiet">No books yet.</p> : null}
      {doc.books.map((item, index) => (
        <div className="task" key={item.id}>
          <input
            type="checkbox"
            checked={item.done}
            aria-label={`Mark book ${index + 1} finished`}
            onChange={() => onDoc((current) => ({
              ...current,
              books: current.books.map((bookItem) => (
                bookItem.id === item.id ? { ...bookItem, done: !bookItem.done } : bookItem
              )),
            }))}
          />
          <input
            type="text"
            value={item.title}
            aria-label={`Book ${index + 1}`}
            onChange={(event) => onDoc((current) => ({
              ...current,
              books: current.books.map((bookItem) => (
                bookItem.id === item.id ? { ...bookItem, title: event.target.value } : bookItem
              )),
            }))}
          />
          <RemoveButton
            label={`Delete book ${index + 1}`}
            onClick={() => onDoc((current) => ({
              ...current,
              books: current.books.filter((bookItem) => bookItem.id !== item.id),
            }))}
          />
        </div>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const title = book.trim();
          if (!title) return;
          onDoc((current) => ({
            ...current,
            books: [...current.books, { id: uid(), title, done: false }],
          }));
          setBook('');
        }}
      >
        <input type="text" value={book} onChange={(event) => setBook(event.target.value)} placeholder="Book title" aria-label="New book" />
        <button className="primary" type="submit">Add</button>
      </form>

      <h2>Skills learned</h2>
      <p className="count-line">
        {weekCount}
        <span>This week</span>
      </p>
      {ordered.length === 0 ? <p className="quiet">Nothing logged yet.</p> : null}
      {ordered.map(([key, items]) => (
        <section className="group" key={key}>
          <h3>Week of {formatShort(key)}</h3>
          {items.map((item, index) => (
            <div className="edit-row" key={item.id}>
              <span className="when">{index + 1}</span>
              <input
                type="text"
                value={item.text}
                aria-label={`Skill ${index + 1} in week of ${formatShort(key)}`}
                onChange={(event) => onDoc((current) => ({
                  ...current,
                  skills: current.skills.map((skillItem) => (
                    skillItem.id === item.id ? { ...skillItem, text: event.target.value } : skillItem
                  )),
                }))}
              />
              <RemoveButton
                label={`Delete skill ${index + 1} in week of ${formatShort(key)}`}
                onClick={() => onDoc((current) => ({
                  ...current,
                  skills: current.skills.filter((skillItem) => skillItem.id !== item.id),
                }))}
              />
            </div>
          ))}
        </section>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const text = skill.trim();
          if (!text) return;
          onDoc((current) => ({
            ...current,
            skills: [...current.skills, { id: uid(), text, at: today }],
          }));
          setSkill('');
        }}
      >
        <input type="text" value={skill} onChange={(event) => setSkill(event.target.value)} placeholder="What did you learn?" aria-label="New skill" />
        <button className="primary" type="submit">Add</button>
      </form>
    </article>
  );
}

function SetupView({ doc, onDoc, onLock }) {
  const [routineTime, setRoutineTime] = useState('');
  const [routineLabel, setRoutineLabel] = useState('');
  const [habitLabel, setHabitLabel] = useState('');

  function stampToday(current) {
    const key = todayIso();
    const day = current.days[key];
    if (!day) return current;
    return {
      ...current,
      days: {
        ...current.days,
        [key]: {
          ...day,
          routineIds: current.routine.map((item) => item.id),
          habitIds: current.habits.map((item) => item.id),
        },
      },
    };
  }

  return (
    <article>
      <h1>Setup</h1>
      <p className="lede">Rename, add, or delete the lines that make up the daily score.</p>

      <h2>Routine</h2>
      {doc.routine.map((item, index) => (
        <div className="setup-line" key={item.id}>
          <input
            className="time-input"
            type="text"
            value={item.time}
            aria-label={`Time for routine ${index + 1}`}
            onChange={(event) => onDoc((current) => ({
              ...current,
              routine: current.routine.map((row) => (
                row.id === item.id ? { ...row, time: event.target.value } : row
              )),
            }))}
          />
          <input
            type="text"
            value={item.label}
            aria-label={`Routine ${index + 1}`}
            onChange={(event) => onDoc((current) => ({
              ...current,
              routine: current.routine.map((row) => (
                row.id === item.id ? { ...row, label: event.target.value } : row
              )),
            }))}
          />
          <RemoveButton
            label={`Delete routine ${index + 1}`}
            onClick={() => onDoc((current) => stampToday({
              ...current,
              routine: current.routine.filter((row) => row.id !== item.id),
            }))}
          />
        </div>
      ))}
      <form
        className="setup-line"
        onSubmit={(event) => {
          event.preventDefault();
          const label = routineLabel.trim();
          if (!label) return;
          onDoc((current) => stampToday({
            ...current,
            routine: [...current.routine, { id: uid(), time: routineTime.trim(), label }],
          }));
          setRoutineTime('');
          setRoutineLabel('');
        }}
      >
        <input className="time-input" type="text" value={routineTime} onChange={(event) => setRoutineTime(event.target.value)} placeholder="05:30" aria-label="New routine time" />
        <input type="text" value={routineLabel} onChange={(event) => setRoutineLabel(event.target.value)} placeholder="What happens" aria-label="New routine" />
        <button className="primary" type="submit">Add</button>
      </form>

      <h2>Habits</h2>
      {doc.habits.map((item, index) => (
        <div className="setup-line" key={item.id}>
          <input
            type="text"
            value={item.label}
            aria-label={`Habit ${index + 1}`}
            onChange={(event) => onDoc((current) => ({
              ...current,
              habits: current.habits.map((row) => (
                row.id === item.id ? { ...row, label: event.target.value } : row
              )),
            }))}
          />
          <RemoveButton
            label={`Delete habit ${index + 1}`}
            onClick={() => onDoc((current) => stampToday({
              ...current,
              habits: current.habits.filter((row) => row.id !== item.id),
            }))}
          />
        </div>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const label = habitLabel.trim();
          if (!label) return;
          onDoc((current) => stampToday({
            ...current,
            habits: [...current.habits, { id: uid(), label }],
          }));
          setHabitLabel('');
        }}
      >
        <input type="text" value={habitLabel} onChange={(event) => setHabitLabel(event.target.value)} placeholder="New habit" aria-label="New habit" />
        <button className="primary" type="submit">Add</button>
      </form>

      <h2>This device</h2>
      <p className="quiet lock-note">The passcode stays in this browser until you lock it. Your log on the server is left as it is.</p>
      <div className="row-actions">
        <button type="button" className="primary" onClick={onLock}>Lock this device</button>
      </div>
    </article>
  );
}

export default function HomePage() {
  const [booting, setBooting] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [pass, setPass] = useState('');
  const [doc, setDoc] = useState(null);
  const [tab, setTab] = useState('today');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState('saved');
  const today = todayIso();
  const passRef = useRef('');
  const docRef = useRef(null);
  passRef.current = pass;
  docRef.current = doc;

  function showDocument(next) {
    cleanDocs.add(next);
    setDoc(next);
  }

  function lockDevice() {
    window.localStorage.removeItem(PASS_KEY);
    setPass('');
    setDoc(null);
    setUnlocked(false);
    setError('');
    setTab('today');
  }

  async function unlock(code) {
    setPending(true);
    setError('');
    try {
      const payload = await requestData(code, 'GET');
      window.localStorage.setItem(PASS_KEY, code);
      setPass(code);
      showDocument(normalizeDocument(payload.data, todayIso()));
      setUnlocked(true);
    } catch (err) {
      if (err.status === 401) window.localStorage.removeItem(PASS_KEY);
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    const saved = window.localStorage.getItem(PASS_KEY) || '';
    if (!saved) {
      setBooting(false);
      return undefined;
    }
    let cancel = false;
    requestData(saved, 'GET')
      .then((payload) => {
        if (cancel) return;
        setPass(saved);
        showDocument(normalizeDocument(payload.data, todayIso()));
        setUnlocked(true);
        setBooting(false);
      })
      .catch((err) => {
        if (cancel) return;
        if (err.status === 401) window.localStorage.removeItem(PASS_KEY);
        setError(err.status === 401 ? '' : errorText(err));
        setBooting(false);
      });
    return () => { cancel = true; };
  }, []);

  useEffect(() => {
    if (!unlocked || !doc || cleanDocs.has(doc)) return undefined;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSaveState('offline');
      return undefined;
    }
    setSaveState('saving');
    let cancel = false;
    const handle = setTimeout(async () => {
      const snapshot = doc;
      try {
        await requestData(passRef.current, 'PUT', snapshot);
        if (cancel || docRef.current !== snapshot) return;
        cleanDocs.add(snapshot);
        setSaveState('saved');
      } catch (err) {
        if (cancel) return;
        if (err.status === 401) {
          lockDevice();
          setError('Wrong passcode.');
          return;
        }
        setSaveState('offline');
      }
    }, 700);
    return () => {
      cancel = true;
      clearTimeout(handle);
    };
  }, [doc, unlocked]);

  useEffect(() => {
    function onOnline() {
      const current = docRef.current;
      if (!current || cleanDocs.has(current) || !passRef.current) return;
      setSaveState('saving');
      const snapshot = current;
      requestData(passRef.current, 'PUT', snapshot)
        .then(() => {
          if (docRef.current !== snapshot) return;
          cleanDocs.add(snapshot);
          setSaveState('saved');
        })
        .catch((err) => {
          if (err.status === 401) {
            lockDevice();
            setError('Wrong passcode.');
            return;
          }
          setSaveState('offline');
        });
    }
    function onOffline() { setSaveState('offline'); }
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (booting) {
    return (
      <main className="lock">
        <p className="eyebrow">Private record</p>
        <h1>Discipline</h1>
      </main>
    );
  }

  if (!unlocked || !doc) {
    return <LockScreen pending={pending} error={error} onSubmit={unlock} />;
  }

  function commit(recipe) {
    setDoc((current) => (current ? recipe(current) : current));
  }

  function commitDay(recipe) {
    commit((current) => {
      const existing = current.days[today] || {};
      const base = {
        routine: { ...(existing.routine || {}) },
        habits: { ...(existing.habits || {}) },
        tasks: Array.isArray(existing.tasks) ? existing.tasks.map((task) => ({ ...task })) : [],
        body: { ...(existing.body || {}) },
        routineIds: current.routine.map((item) => item.id),
        habitIds: current.habits.map((item) => item.id),
      };
      return {
        ...current,
        days: { ...current.days, [today]: recipe(base) },
      };
    });
  }

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <p className="eyebrow">Private</p>
          <strong>Discipline</strong>
        </div>
        <nav aria-label="Sections">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <p className="save" data-state={saveState}>{SAVE_LABEL[saveState]}</p>
          <button type="button" className="textish" onClick={lockDevice}>Lock this device</button>
        </div>
      </aside>
      <main className="main">
        <div className="mobile-bar">
          <strong>Discipline</strong>
          <p className="save" data-state={saveState}>{SAVE_LABEL[saveState]}</p>
        </div>
        {tab === 'today' ? (
          <TodayView
            doc={doc}
            today={today}
            onDay={commitDay}
            onReset={() => commit((current) => {
              const cleanDays = daysBetween(current.clean.lastReset, today);
              return {
                ...current,
                clean: {
                  lastReset: today,
                  best: Math.max(Number(current.clean.best) || 0, cleanDays),
                },
              };
            })}
          />
        ) : null}
        {tab === 'week' ? (
          <WeekView
            doc={doc}
            onChange={(key, lines) => commit((current) => ({
              ...current,
              timetable: { ...current.timetable, [key]: lines },
            }))}
          />
        ) : null}
        {tab === 'stats' ? <StatsView doc={doc} today={today} /> : null}
        {tab === 'library' ? <LibraryView doc={doc} today={today} onDoc={commit} /> : null}
        {tab === 'setup' ? <SetupView doc={doc} onDoc={commit} onLock={lockDevice} /> : null}
      </main>
    </div>
  );
}
