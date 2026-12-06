/* Shytphone companion — behaviour / personality engine.
 *
 * Pure logic (no DOM, no timers): the controller feeds it events and asks what
 * to do next. Keeping it side-effect free makes the personality easy to tune
 * and to unit-test.
 *
 * Personality: cute & innocent, mischievous, dramatic, tantrum-prone,
 * affectionate & clingy, sometimes lazy/sleepy, occasionally sassy.
 */
(function (global) {
  'use strict';

  var MOODS = ['idle', 'happy', 'angry', 'sad', 'sleepy', 'sleeping', 'surprised', 'mischievous', 'love', 'bored', 'sassy'];

  // How long a temporary mood lasts before she drifts back to idle (ms).
  var MOOD_MS = { happy: 4600, angry: 4300, sad: 5400, sleepy: 5200, surprised: 1700, mischievous: 3900, love: 4600, bored: 5600, sassy: 3900, idle: 0, sleeping: 0 };

  // Interaction frequency presets. random = gap between spontaneous behaviours,
  // bubble = minimum gap between spontaneous speech bubbles.
  var FREQ = {
    calm:   { min: 100000, max: 230000, bubble: 150000 },
    normal: { min: 45000,  max: 100000, bubble: 75000 },
    chatty: { min: 22000,  max: 55000,  bubble: 38000 }
  };

  var PERSONALITY_LINES = {
    playful: { tap: ['Hehe, boop!', 'Catch me if you can!', 'I have mischief plans.'], mischief: ['I definitely did that on purpose.', 'Hehe. Tiny chaos!', 'Who, me? Never.'], happy: ['Wheee! This is fun!', 'Yay yay yay!'] },
    sweet: { love: ['You make my little heart happy. 💗', 'A tiny hug for you.', 'I’m right here, okay?'], happy: ['You make everything cozier.', 'Sending you a pocket-sized smile.'] },
    chaotic: { tap: ['BEEP BEEP. CHAOS.', 'I have no plan. Let’s go.', 'WOO— wait, what?'], mischief: ['I regret nothing.', 'The chaos has chosen us.', 'Oopsie. Probably.'] },
    sassy: { sassy: ['Bold choice. Interesting.', 'I would never. (I would.)', 'That’s certainly a decision.'], tap: ['Yes? Make it quick. Kidding. Maybe.'] },
    shy: { happy: ['Oh! You noticed me…', 'H-hi. I was just… here.'], love: ['Can I stay close? ♡', 'You’re really nice…'] },
    sleepy: { sleepy: ['Mmm… five more minutes.', 'Wake me when snacks arrive.'], night: ['Shhh… cozy hours.', 'Can we nap first?'] },
    curious: { curious: ['Ooh! What’s that?', 'Wait, tell me more!', 'I’m observing. Scientifically.'], glance: ['What was that?', 'Ooh, a thing!'] },
    dramatic: { surprised: ['THE PLOT THICKENS!', 'I cannot believe this development!'], sad: ['Alas… my tiny heart.', 'A tragedy in three acts.'], angry: ['I DEMAND A TINY APOLOGY!'] }
  };
  var activePersonalities = ['playful', 'sweet'];

  var LINES = {
    greet:    ['Hewwooo!', 'You came back! 💗', 'Hi hi hi!', 'Oh! It\u2019s you!'],
    returned: ['You\u2019re BACK! 🎉', 'I missed you!!', 'Where were you?! Never mind, hi!', 'Finally!! Hewwooo!'],
    tap:      ['Hmm?', 'Yes?', 'Boop!', 'Hehe!', 'I did nothing.', 'Hewwooo!'],
    double:   ['Hehe, gotcha!', 'Eeep!', 'Surprise!', 'Weee!'],
    poke:     ['STOP POKING ME!', 'HMPH! That\u2019s enough!', 'I\u2019m telling on you!'],
    pet:      ['Pet meeeee!', 'Mmm... more...', 'Right there... \ud83d\ude0c', 'Purrr...', 'Again, again!'],
    hug:      ['I love youuu!', 'Don\u2019t let go...', 'Squishy hug! 💗', 'Mine. You\u2019re mine now.'],
    feed:     ['NOM NOM NOM', 'Yummy!', 'More! Please?', 'For me?! 🍓'],
    play:     ['Hehe, gotcha!', 'Again! Throw it again!', 'I\u2019m the fastest!', 'Mine!'],
    dance:    ['La la la~ ♪', 'Watch me go!', 'Wheee!', 'I\u2019m a star!'],
    bored:    ['I\u2019m bored...', 'PAY ATTENTION TO ME!', 'Hello? Anyone?', 'Do something fun...', '*yaaawn*'],
    sad:      ['You ignored me 😭', 'Nobody loves me...', 'Sniff... \ud83e\udd7a', 'I\u2019m fine. (I\u2019m not.)'],
    angry:    ['HMPH!', 'I\u2019m NOT talking to you.', 'Hmph hmph hmph!', 'This is the WORST day!'],
    sassy:    ['Oh, so NOW you remember me?', 'Whatever.', 'Mmhm. Sure.', 'Wow. Rude.'],
    mischief: ['Hehe...', 'I did nothing.', 'Don\u2019t look at me.', 'Hehe, gotcha!'],
    love:     ['I love youuu!', 'You\u2019re my favourite.', 'Hehe... 💗', 'Stay with me?'],
    sleepy:   ['Five more minutes...', '*yaaawn*', 'So sleepy...', 'Nap time?'],
    happy:    ['Hehe!', 'Yay!', 'Best day ever!', 'Hewwooo!'],
    surprised:['Eep!', 'Whoa?!', 'Huh?!'],
    curious:  ['Ooh, what\u2019s happening?', 'So many pings!', 'Is something going on?', 'Ooooh!'],
    glance:   ['Ooh?', 'Ping!', 'Hm?'],
    wake:     ['Mmm... I was having the BEST nap!', 'Hewwooo again!', 'Okay okay, I\u2019m up!'],
    wakeEarly:['WHY?! I just fell asleep!', 'RUDE! Five more minutes!', 'You woke me up?! HMPH!'],
    pod:      ['Mmf... go away.', 'Zzz... ♡', 'Knock knock... who\u2019s there? Sleep.'],
    hide:     ['Peekaboo later!', 'I\u2019m hiding!', 'Don\u2019t find me!'],
    peek:     ['Found me!', 'Peekaboo!', 'Boo!'],
    night:    ['It\u2019s so late...', 'Shouldn\u2019t we be sleeping?', 'Nighty night soon?'],
    drop:     ['Wheee!', 'Soft landing!', 'This spot is mine now.'],
    lift:     ['Eep! Put me down!', 'Wheee!', 'Where are we going?']
  };

  var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

  function createBrain(options) {
    options = options || {};
    var rng = options.rng || Math.random;
    var nowFn = options.now || Date.now;
    var freq = options.frequency || 'normal';
    var hourFn = options.hour || function () { return new Date().getHours(); };

    var s = {
      mood: 'idle',
      affection: 55,      // 0..100 — how much she feels loved
      energy: 70,         // 0..100 — low makes her lazy
      lastInteraction: nowFn(),
      lastRandomAt: 0,
      lastBubbleAt: 0,
      lastNotifSpeechAt: 0,
      tapTimes: [],
      notifTimes: [],
      recent: [],
      pokeCooldownUntil: 0
    };
    if (options.state) hydrate(options.state);

    function hydrate(d) {
      if (!d || typeof d !== 'object') return;
      if (Number.isFinite(d.affection)) s.affection = clamp(d.affection, 0, 100);
      if (Number.isFinite(d.energy)) s.energy = clamp(d.energy, 0, 100);
      if (Number.isFinite(d.lastInteraction) && d.lastInteraction <= nowFn()) s.lastInteraction = d.lastInteraction;
    }
    function serialize() {
      return { affection: Math.round(s.affection), energy: Math.round(s.energy), lastInteraction: s.lastInteraction };
    }

    // Pick a line from a pool, avoiding the last few used.
    function line(kind) {
      var pool = (LINES[kind] || LINES.tap).slice();
      activePersonalities.forEach(function (trait) {
        var extra = PERSONALITY_LINES[trait] && PERSONALITY_LINES[trait][kind];
        if (extra) pool = pool.concat(extra);
      });
      var fresh = pool.filter(function (l) { return s.recent.indexOf(l) === -1; });
      var list = fresh.length ? fresh : pool;
      var pick = list[Math.floor(rng() * list.length)];
      s.recent.push(pick);
      if (s.recent.length > 5) s.recent.shift();
      return pick;
    }

    // Affection quietly fades if she is ignored (floor so she is never hopeless).
    function currentAffection(now) {
      var idleMin = Math.max(0, (now - s.lastInteraction) / 60000);
      return clamp(s.affection - idleMin * 0.35, 8, 100);
    }

    function touch(now, dAff, dEnergy) {
      s.affection = clamp(currentAffection(now) + (dAff || 0), 0, 100);
      s.energy = clamp(s.energy + (dEnergy || 0), 0, 100);
      s.lastInteraction = now;
    }

    function setFrequency(f) { if (FREQ[f]) freq = f; }
    function setPersonalities(list) { activePersonalities = Array.isArray(list) ? list.filter(function (x) { return Object.prototype.hasOwnProperty.call(PERSONALITY_LINES, x); }).slice(0, 8) : ['playful', 'sweet']; }
    function getFrequency() { return freq; }

    function nextDelay() {
      var f = FREQ[freq];
      return f.min + rng() * (f.max - f.min);
    }

    /**
     * React to a deliberate user interaction. Always returns a response:
     * { mood, say, anim, fx, ms }
     */
    function interact(type, info) {
      var now = nowFn();
      info = info || {};
      var r;
      switch (type) {
        case 'tap': {
          s.tapTimes = s.tapTimes.filter(function (t) { return now - t < 8000; });
          s.tapTimes.push(now);
          if (s.tapTimes.length > 6 && now > s.pokeCooldownUntil) {
            s.pokeCooldownUntil = now + 20000;
            s.tapTimes = [];
            touch(now, -4, -2);
            return { mood: 'angry', say: line('poke'), anim: 'a-tantrum', fx: ['anger'], ms: MOOD_MS.angry, tantrum: true };
          }
          touch(now, 1, 0);
          var roll = rng();
          if (roll < 0.28) r = { mood: 'surprised', say: null, anim: 'a-jump', ms: 1100 };
          else if (roll < 0.62) r = { mood: 'happy', say: rng() < 0.45 ? line('tap') : null, anim: 'a-hop', fx: ['star'], ms: 2200 };
          else if (roll < 0.8) r = { mood: 'mischievous', say: rng() < 0.5 ? line('mischief') : null, anim: 'a-tilt-r', ms: 2400 };
          else r = { mood: 'idle', say: line('tap'), anim: 'a-nod', ms: 0 };
          return r;
        }
        case 'doubleTap':
          touch(now, 3, -2);
          return { mood: 'happy', say: line('double'), anim: 'a-spin', fx: ['star', 'heart'], ms: 2600 };
        case 'longPress':
          touch(now, 1, 0);
          return { mood: 'surprised', say: null, anim: 'a-jump', ms: 1000 };
        case 'pet':
          touch(now, 7, -1);
          return { mood: 'love', say: line('pet'), anim: 'a-squish', fx: ['heart', 'heart', 'heart'], ms: 4200, pet: true };
        case 'hug':
          touch(now, 9, -1);
          return { mood: 'love', say: line('hug'), anim: 'a-squish', fx: ['heart', 'heart', 'heart', 'heart'], ms: 4600, hug: true };
        case 'feed':
          touch(now, 5, 12);
          return { mood: 'happy', say: line('feed'), anim: 'a-hop2', fx: ['heart'], ms: 4000, eat: true };
        case 'play':
          touch(now, 6, -6);
          return { mood: 'mischievous', say: line('play'), anim: 'a-pounce', fx: ['star'], ms: 4000, play: true };
        case 'dance':
          touch(now, 4, -8);
          return { mood: 'happy', say: line('dance'), anim: 'a-dance', fx: ['note', 'note'], ms: 4400, dance: true };
        case 'talk':
          touch(now, 2, 0);
          return { mood: moodFromAffection(now), say: talkLine(now), anim: 'a-nod', ms: 3200, talk: true };
        case 'drop':
          touch(now, 0, 0);
          return { mood: 'happy', say: rng() < 0.3 ? line('drop') : null, anim: 'a-squish', ms: 1800 };
        case 'lift':
          return { mood: 'surprised', say: rng() < 0.25 ? line('lift') : null, anim: null, ms: 0 };
        case 'wake': {
          var early = !!info.early;
          touch(now, early ? -3 : 2, early ? -2 : 25);
          return early
            ? { mood: 'angry', say: line('wakeEarly'), anim: 'a-tantrum', fx: ['anger'], ms: MOOD_MS.angry }
            : { mood: 'happy', say: line('wake'), anim: 'a-hop', fx: ['star'], ms: 3600 };
        }
        case 'returned':
          touch(now, 4, 0);
          return { mood: 'happy', say: line('returned'), anim: 'a-hop2', fx: ['star', 'heart'], ms: 4200 };
        default:
          return { mood: 'idle', say: null, anim: null, ms: 0 };
      }
    }

    function moodFromAffection(now) {
      var a = currentAffection(now);
      if (a > 75) return 'love';
      if (a > 45) return 'happy';
      if (a > 25) return 'sassy';
      return 'sad';
    }

    // The "Talk" action: something that fits how she currently feels.
    function talkLine(now) {
      var a = currentAffection(now), h = hourFn();
      if ((h >= 23 || h < 5) && rng() < 0.6) return line('night');
      if (s.energy < 25 && rng() < 0.6) return line('sleepy');
      if (a > 75) return line(rng() < 0.6 ? 'love' : 'happy');
      if (a > 45) return line(rng() < 0.5 ? 'happy' : 'mischief');
      if (a > 25) return line('sassy');
      return line('sad');
    }

    /**
     * Spontaneous behaviour. Called by the controller when its random timer
     * fires and only when it is safe to act. Returns null most of the time on
     * purpose: she should not constantly interrupt the user.
     */
    function randomTick(ctx) {
      var now = nowFn();
      ctx = ctx || {};
      if (now - s.lastRandomAt < FREQ[freq].min * 0.8) return null; // hard cooldown
      var idleMs = now - s.lastInteraction;
      if (ctx.inactiveMs > 4 * 60000) idleMs = Math.max(idleMs, 6 * 60000 + 1); // user themselves has been away
      var aff = currentAffection(now);
      var hour = hourFn();
      var night = hour >= 23 || hour < 5;
      var bubbleOk = now - s.lastBubbleAt >= FREQ[freq].bubble;
      var choice = null;

      if (idleMs > 18 * 60000 && aff < 40 && rng() < 0.7) {
        choice = rng() < 0.5
          ? { mood: 'sad', say: line('sad'), anim: null, fx: ['sweat'], ms: MOOD_MS.sad }
          : { mood: 'angry', say: line('angry'), anim: 'a-tantrum', fx: ['anger'], ms: MOOD_MS.angry };
      } else if (idleMs > 6 * 60000 && rng() < 0.75) {
        choice = rng() < 0.3
          ? { mood: 'sassy', say: line('sassy'), anim: 'a-tilt-l', ms: MOOD_MS.sassy }
          : { mood: 'bored', say: line('bored'), anim: 'a-tilt-l', fx: [], ms: MOOD_MS.bored, bored: true };
      } else {
        var table = [
          ['idle', 40], ['mischievous', 12], ['happy', 13], ['sleepy', night || s.energy < 35 ? 22 : 6],
          ['love', aff > 65 ? 9 : 1], ['surprised', 5], ['sassy', 5], ['angry', aff < 35 ? 7 : 2], ['sad', aff < 30 ? 6 : 1]
        ];
        var total = table.reduce(function (n, t) { return n + t[1]; }, 0), pick = rng() * total, mood = 'idle';
        for (var i = 0; i < table.length; i++) { pick -= table[i][1]; if (pick <= 0) { mood = table[i][0]; break; } }
        if (mood === 'idle') {
          choice = { mood: 'idle', say: null, anim: ['a-tilt-l', 'a-tilt-r', 'a-hop', 'a-wobble'][Math.floor(rng() * 4)], ms: 0 };
        } else {
          var sayKind = { mischievous: 'mischief', love: 'love', sleepy: night ? 'night' : 'sleepy', surprised: 'surprised' }[mood] || mood;
          var anim = { happy: 'a-hop', mischievous: 'a-tilt-r', surprised: 'a-jump', angry: 'a-tantrum', sassy: 'a-tilt-l', love: 'a-sway' }[mood] || null;
          var fx = { happy: ['star'], love: ['heart', 'heart'], angry: ['anger'], sad: ['sweat'] }[mood] || [];
          choice = { mood: mood, say: rng() < 0.55 ? line(sayKind) : null, anim: anim, fx: fx, ms: MOOD_MS[mood] };
        }
      }

      s.lastRandomAt = now;
      if (choice.say) {
        if (!bubbleOk) choice.say = null; else s.lastBubbleAt = now;
      }
      if (choice.mood === 'sleepy') { choice.yawn = true; }
      return choice;
    }

    // Marks that a bubble was shown so spontaneous ones respect the cooldown.
    function noteBubble() { s.lastBubbleAt = nowFn(); }

    /** A notification arrived. Never receives or stores its content. */
    function onNotification() {
      var now = nowFn();
      s.notifTimes = s.notifTimes.filter(function (t) { return now - t < 90000; });
      s.notifTimes.push(now);
      var many = s.notifTimes.length >= 3;
      var canSpeak = now - s.lastNotifSpeechAt > 60000;
      var out = { look: true, mood: many ? 'surprised' : null, say: null, anim: many ? 'a-tilt-r' : 'a-nod', many: many };
      if (canSpeak) {
        out.say = line(many ? 'curious' : 'glance');
        if (!many && rng() < 0.5) out.say = null;
        if (out.say) s.lastNotifSpeechAt = now;
      }
      return out;
    }

    return {
      MOODS: MOODS, state: s,
      interact: interact, randomTick: randomTick, onNotification: onNotification,
      line: line, nextDelay: nextDelay, noteBubble: noteBubble,
      setFrequency: setFrequency, getFrequency: getFrequency, setPersonalities: setPersonalities,
      hydrate: hydrate, serialize: serialize, currentAffection: currentAffection,
      touch: function (dA, dE) { touch(nowFn(), dA, dE); }
    };
  }

  global.ShytCompanionBrain = { create: createBrain, MOODS: MOODS, MOOD_MS: MOOD_MS, FREQ: FREQ, LINES: LINES };
})(typeof window !== 'undefined' ? window : globalThis);
