/* Rumi's daily coordination primitives: validated events, dialogue, planner and intent parser. */
(() => {
  'use strict';
  const EVENT_TYPES = new Set([
    'task.created', 'task.updated', 'task.completed', 'task.postponed',
    'habit.completed', 'habit.missed', 'goal.progress_updated', 'goal.milestone_reached',
    'focus.started', 'focus.completed'
  ]);
  const CATALOGUE = Object.freeze({
    morning: ['Good morninggg! ☀️ Did you sleep well?', 'Morning, sunshine. Ready to see what today has in store? ☀️', 'Good morning! I brought a tiny bit of enthusiasm and a plan. 💜'],
    afternoon: ["Good afternoon! How's your day going so far? 💜", 'Hey! Taking a little pause to check in with you.'],
    evening: ["Good evening! Let's see how your day is going.", 'Evening check-in time. We can keep it gentle. 💜'],
    late: ["Still awake? 👀 Let's check what needs to be done, but don't forget to rest.", 'It is late, bestie. We can plan quietly, then let you rest. 🌙'],
    empty: ["Ummm... looks like we haven't planned anything for today.\n\nWhat are we working on today? Tell me! 💜", 'No tasks on today’s list yet. Want to add a small first step? 💜'],
    ready: ['We can take it one step at a time. Ready?', 'Nothing here needs to be perfect. Pick a place to begin.'],
    upcoming: ['Heyy! {task} is coming up. Ready to get started? 📚', 'A little heads-up: {task} is next on your list.'],
    due: ["Alright, it's {task} time! Let's get this done. 💜", 'Your {task} task is due now. Want to open To-do?'],
    completed: ['YAYYY! {task} is done! 🎉 One less thing to worry about!', 'You finished {task}! That is one real step forward. 💜'],
    postponed: ["Okay, we'll move it. But let's not keep pushing it forever, okay? 👀"],
    overdue: ['Ummm... {task} is still waiting for us. Should we tackle it now or reschedule?', 'Looks like {task} is still on the list. We can choose what to do next.'],
    overdue3: ['{task} is still open. Would a smaller first step or a new time make it easier?', 'A quick check-in about {task}: should we start, snooze, or reschedule it?'],
    overdue4: ['This is my last nudge about {task} for now. Choose a next step that works for you.', 'We have checked in a few times about {task}. I’ll pause after this unless you ask for more.'],
    multiple: ['We still have a few things left today. Let’s choose the most important one first.', 'There are a few things on our list. One at a time, okay?'],
    taskAdded: ["Added! I'll remind you when it's time. 💜", 'It is on your list now. I’ll keep an eye on it with you.'],
    askTime: ['What time should I put down?', 'When would you like to schedule it?'],
    askTitle: ['What should I call the task?', 'Tell me the task name and I’ll help set it up.'],
    confirmTask: ['{title}{when}. Should I add it to To-do?'],
    unavailable: ["I can't reach To-do right now. Your task hasn't been saved yet. Let's try again in a moment."],
    completionGuard: ['I can’t mark that complete for you. Open To-do and tap the task when you finish; I’ll celebrate the update.'],
    focusStart: ['Okayyy, study mode activated! Let’s focus together. 📚', 'Study mode is on. I’ll stay close and keep things calm.'],
    focusEncourage: ['You’re doing great. Keep going!', 'Nice steady work. Stay with this one step.'],
    break: ['Break time! Stretch a little and drink some water.', 'Pause time. Let your brain breathe for a bit.'],
    return: ['Alright, break’s over. Ready for round two?', 'Back when you are ready. One more gentle round?'],
    focusDone: ['YOU DID IT! That session is complete! 🎉', 'Focus session complete. You showed up for it. 💜'],
    quiet: ['I’ve saved that thought for later. Quiet hours are on, so I’ll keep this low-key.'],
    error: ['I’m having trouble reading that. Could you say it another way?']
  });
  const PERSONALITY = {
    sweet: {completed: ['That was lovely progress, {task}. I’m proud of your effort. 💜']},
    playful: {completed: ['Task defeated! {task} never stood a chance. ✨']},
    sassy: {overdue: ['Bestie, {task} is still waiting. Shall we stop side-eyeing it and pick a next step? 👀']},
    sleepy: {late: ['It’s late, {name}. Let’s keep this short and make room for rest. 🌙']},
    curious: {ready: ['Ooh, where should we start?']},
    shy: {completed: ['You did that, {task}. I’m quietly cheering for you. ♡']},
    chaotic: {completed: ['{task}: conquered. Tiny chaos celebrates! 🌀']},
    dramatic: {completed: ['A triumph! {task} has fallen! 🎭']}
  };
  const pick = (list, rng = Math.random) => list[Math.floor(Math.max(0, Math.min(0.999999, rng())) * list.length)];
  const dateKey = (date = new Date(), timeZone) => new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'}).format(date);
  const timeBand = (date = new Date(), timeZone) => {
    const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone, hour:'2-digit', hourCycle:'h23'}).format(date));
    return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'late';
  };
  function renderLine(kind, context = {}, options = {}) {
    const traits = Array.isArray(context.personalities) ? context.personalities : [];
    const personalized = traits.flatMap(t => PERSONALITY[t]?.[kind] || []);
    let line = pick(personalized.length ? personalized : (CATALOGUE[kind] || CATALOGUE.error), options.rng);
    const values = {...context, name:context.rumiName || 'Rumi', task:context.task || 'that task'};
    return line.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')).replace(/\{when\}/g, context.when ? ` ${context.when}` : '');
  }
  function createEventBus() {
    const listeners = new Set();
    return {
      subscribe(fn) { if (typeof fn !== 'function') return () => {}; listeners.add(fn); return () => listeners.delete(fn); },
      publish(type, payload = {}, source = 'unknown') {
        if (!EVENT_TYPES.has(type) || !payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
        if (type.endsWith('.completed') && type.startsWith('task.') && source !== 'todo') return false;
        const event = Object.freeze({type, source, at:Date.now(), payload:Object.freeze({...payload})});
        listeners.forEach(fn => { try { fn(event); } catch (error) { console.error('Rumi event listener failed', error); } });
        return true;
      },
      types: () => [...EVENT_TYPES]
    };
  }
  function parseTaskRequest(raw, now = new Date()) {
    const original = String(raw || '').trim();
    if (!original || original.length > 500) return {intent:'unknown', reason:'empty_or_long'};
    const text = original.replace(/[.!?]+$/,'').trim();
    if (/^(what'?s next|show my tasks|my tasks|show tasks)$/i.test(text)) return {intent:'show_tasks'};
    if (/^(show my habits|my habits)$/i.test(text)) return {intent:'show_habits'};
    if (/^(how are my goals doing|show my goals|my goals)$/i.test(text)) return {intent:'show_goals'};
    if (/^(how much have i completed|progress today|my progress)$/i.test(text)) return {intent:'progress'};
    if (/^(i need a break|take a break|break time)$/i.test(text)) return {intent:'break'};
    if (/^(start a focus session|start focus|study mode)$/i.test(text)) return {intent:'start_focus'};
    if (/^(i finished|i completed|mark .+ complete|complete .+)\b/i.test(text)) return {intent:'completion_request', title:text.replace(/^(i finished|i completed|mark|complete)\s*/i,'').replace(/\s+complete$/i,'').trim()};
    const startsTask = /^(?:please\s+)?(?:add|create|schedule|study|revise|review|practice|finish|work on|i need to|i have to|remind me to)\b/i.test(text);
    if (!startsTask) return {intent:'unknown'};
    let title = text.replace(/^(?:please\s+)?(?:add|create|schedule)\s+(?:a\s+)?(?:task\s+to\s+)?|^(?:i need to|i have to|remind me to|work on|study|revise|review|practice|finish)\s+/i,'').trim();
    const result = {intent:'create_task', title:'', date:'', time:'', duration:0, priority:'none', missing:[]};
    const timeMatch = title.match(/\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/i);
    if (timeMatch && (/(\bat\s+\d{1,2})|\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm)\b/i.test(title))) {
      let hour=Number(timeMatch[1]),minute=Number(timeMatch[2]||0),meridian=(timeMatch[3]||'').toLowerCase();
      if (hour>12 || (hour===0 && meridian)) return {intent:'clarify', question:'What time did you mean? Use a time like 10 AM or 2:30 PM.'};
      if (meridian==='pm'&&hour<12)hour+=12; if(meridian==='am'&&hour===12)hour=0;
      result.time=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
      title=title.replace(timeMatch[0],' ').replace(/\bat\s*$/i,'').trim();
    }
    const dayMatch=title.match(/\b(today|tomorrow)\b/i);
    if(dayMatch){const d=new Date(now);if(dayMatch[1].toLowerCase()==='tomorrow')d.setDate(d.getDate()+1);result.date=dateKey(d);title=title.replace(dayMatch[0],' ').trim();}
    const durationMatch=title.match(/\bfor\s+(\d+)\s*(minutes?|mins?|hours?|hrs?)\b/i)||title.match(/\bfor\s+(one|half)\s+hour\b/i);
    if(durationMatch){let n=/^one$/i.test(durationMatch[1])?60:/^half$/i.test(durationMatch[1])?30:Number(durationMatch[1]);if(/hour|hr/i.test(durationMatch[2]||'hour'))n*=60;result.duration=Math.min(1440,n);title=title.replace(durationMatch[0],' ').trim();}
    if(/\b(high priority|urgent|important)\b/i.test(title)){result.priority='high';title=title.replace(/\b(high priority|urgent|important)\b/ig,' ').trim();}
    else if(/\blow priority\b/i.test(title)){result.priority='low';title=title.replace(/\blow priority\b/ig,' ').trim();}
    title=title.replace(/\b(before evening|this evening)\b/ig,' ').replace(/\s+/g,' ').trim();
    result.title=title.replace(/^(?:to\s+)?/i,'').slice(0,140);
    if(!result.title)result.missing.push('title');
    if(/\bat\s+\d{1,2}\s*$/i.test(text)&&!timeMatch?.[3]) result.missing.push('time_meridian');
    return result.missing.length?{...result,intent:'clarify'}:result;
  }
  function quietHoursContain(hour, start, end, enabled = true) {
    if (!enabled) return false;
    const h=((Number(hour)%24)+24)%24,s=((Number(start)%24)+24)%24,e=((Number(end)%24)+24)%24;
    return s===e ? true : s<e ? h>=s&&h<e : h>=s||h<e;
  }
  function taskState(task, today) {
    if(task.completed)return 'completed';
    if(task.postponedUntil && task.postponedUntil>today)return 'postponed';
    if(task.due && task.due<today)return 'overdue';
    if(task.due===today)return task.dueTime ? 'due':'upcoming';
    return task.due && task.due>today ? 'upcoming':'in_progress';
  }
  function advanceFocusSession(session, now = Date.now(), breakMs = 5 * 60000, maxTransitions = 288) {
    if (!session || !Number.isFinite(Number(session.endsAt)) || !Number.isFinite(Number(now))) return {transitions:0,completed:[],phase:session?.phase||null};
    const completed=[];let transitions=0;const duration=Math.max(1,Math.min(1440,Number(session.minutes)||25))*60000;
    while(Number(session.endsAt)<=Number(now)&&transitions<maxTransitions){const at=Number(session.endsAt);if(session.phase==='focus'){completed.push({startedAt:Number(session.startedAt)||at,endedAt:at,minutes:duration/60000});session.phase='break';session.focusCompletedAt=at;session.endsAt=at+Math.max(60000,Number(breakMs)||300000);}else if(session.phase==='break'){session.phase='focus';session.startedAt=at;session.endsAt=at+duration;}else return {transitions,completed,phase:session.phase};transitions++;}
    return {transitions,completed,phase:session.phase};
  }
  function interventionLevel(ignoreCount, requestedMax = 4) { return Math.max(1,Math.min(4,Math.min(requestedMax,1+Math.floor(Math.max(0,ignoreCount)/2)))); }
  const api = {EVENT_TYPES,CATALOGUE,createEventBus,parseTaskRequest,renderLine,dateKey,timeBand,quietHoursContain,taskState,interventionLevel,advanceFocusSession};
  if (typeof window !== 'undefined') window.RumiDailyCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.RumiDailyCore = api;
})();
