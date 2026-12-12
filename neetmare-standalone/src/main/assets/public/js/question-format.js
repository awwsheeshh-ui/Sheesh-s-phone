/* Question formatting — turns one line of exam text into the blocks a reader
 * expects: a real two-column table for "match the columns" questions, labelled
 * boxes for assertion/reason and statement pairs, and paragraph text otherwise.
 *
 * The packs store plain strings, so this module only *presents* them; it never
 * rewrites question content. Everything it emits is escaped.
 *
 *   QuestionFormat.parse(text) -> { kind, stem, columns, items, tail, text }
 *   QuestionFormat.html(text)  -> escaped HTML for the gate's question card
 */
(() => {
  'use strict';
  if (window.QuestionFormat) return;

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ESCAPES[c]);

  /* Where the enumerations stop and the instruction starts again. */
  const TAIL = /\b(?:Choose|Select|Which of the (?:following|options)|Mark the correct|In the light of)\b|(?:Codes?|Options?)\s*:/i;

  /* A marker is a bare letter, a roman numeral or a small number, optionally in
     brackets, followed by a dot/bracket. Practical use is (A) / A. / I. / (i). */
  const MARKER = /(?:^|[\s;:,])(\([IVX]{1,4}\)|\([ivx]{1,4}\)|\([A-Za-z]\)|\(\d{1,2}\)|[IVX]{1,4}[.)]|[ivx]{2,4}[.)]|[A-Za-z][.)]|\d{1,2}[.)])\s+/g;
  /* Some papers drop the dots entirely: "A Adenosine I Nitrogen base B ...".
     Only used for match questions when no dotted marker was found. */
  const BARE_MARKER = /(?:^|[\s;:,])([A-E]|[IVX]{1,4})\s+(?=[A-Z(])/g;
  const ROMAN = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|i|ii|iii|iv|v|vi|vii|viii|ix|x)$/;

  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const bare = marker => clean(marker).replace(/^\(/, '').replace(/\)$/, '').replace(/[.)]$/, '');

  /* Split a block into { marker, text } items without losing any words. */
  function splitItems(block) {
    const text = clean(block);
    if (!text) return [];
    const found = [];
    MARKER.lastIndex = 0;
    let match;
    while ((match = MARKER.exec(text))) {
      found.push({ index: match.index, marker: bare(match[1]), end: MARKER.lastIndex });
      if (MARKER.lastIndex <= match.index) MARKER.lastIndex = match.index + 1;
    }
    if (!found.length) return splitBare(block);
    const items = [];
    const lead = text.slice(0, found[0].index).trim();
    if (lead) items.push({ marker: '', text: lead.replace(/[.,;:]$/, '').trim(), lead: true });
    found.forEach((entry, index) => {
      const stop = index + 1 < found.length ? found[index + 1].index : text.length;
      const body = text.slice(entry.end, stop).trim().replace(/[.,;:]+$/, '').replace(/[-–—|]+$/, '').trim();
      if (body) items.push({ marker: entry.marker, text: body });
    });
    return items;
  }

  function splitBare(block) {
    const text = clean(block);
    if (!text) return [];
    const found = [];
    BARE_MARKER.lastIndex = 0;
    let match;
    while ((match = BARE_MARKER.exec(text))) {
      found.push({ index: match.index, marker: match[1], end: BARE_MARKER.lastIndex });
      if (BARE_MARKER.lastIndex <= match.index) BARE_MARKER.lastIndex = match.index + 1;
    }
    if (found.length < 4) return [];
    const items = [];
    found.forEach((entry, index) => {
      const stop = index + 1 < found.length ? found[index + 1].index : text.length;
      const body = text.slice(entry.end, stop).trim().replace(/[.,;:]+$/, '').replace(/[-–—|]+$/, '').trim();
      if (body) items.push({ marker: entry.marker, text: body });
    });
    return items;
  }

  /* Column side of a marker: roman numerals and numbers are the right-hand list
     in every NEET paper this app ships, letters are the left-hand list. */
  function sideOf(marker) {
    const value = bare(marker);
    if (!value) return '';
    if (ROMAN.test(value)) return 'right';
    if (/^\d{1,2}$/.test(value)) return 'right';
    if (/^[A-Za-z]$/.test(value)) return 'left';
    return '';
  }

  /* "Match List-I with List-II. List-I A …" repeats the header; the reader
     needs the sentence, the repeated "List-I" is noise. Headers are peeled off
     the end one at a time, never past the point where the sentence breaks. */
  function tidyStem(prefix) {
    const fragment = /[\s,;:|\-–—]*(?:List|Column)\s*-?\s*(?:II|2|I|1)\b\s*(?:\([^)]{0,40}\))?\s*[-–—:|]*\s*$/i;
    let text = String(prefix || '').trim();
    for (let step = 0; step < 3; step += 1) {
      if (!fragment.test(text)) break;
      const next = text.replace(fragment, '').trim().replace(/[\s,;:|\-–—]+$/, '').trim();
      if (next.length < 12 || /\b(?:with|match|and|the|of)\s*$/i.test(next)) break;
      text = next;
    }
    return text;
  }

  /* The closing instruction only counts after the last listed item: "Match the
     following and select the correct answer: (a) … (d) …" keeps its own words. */
  function closingTail(src, from) {
    const marks = [...src.matchAll(MARKER)];
    const lastMark = marks.length ? marks[marks.length - 1].index : -1;
    const re = new RegExp(TAIL.source, 'gi');
    let match;
    while ((match = re.exec(src))) {
      if (match.index >= from && match.index > lastMark) return match;
      if (re.lastIndex <= match.index) re.lastIndex = match.index + 1;
    }
    return null;
  }

  function columnsFrom(items) {
    const left = [];
    const right = [];
    for (const item of items) {
      const side = sideOf(item.marker);
      if (side === 'left') left.push(item);
      else if (side === 'right') right.push(item);
    }
    return { left, right };
  }

  function headerLabel(raw) {
    const text = clean(raw).replace(/^(?:List|Column)\s*-?\s*(?:I{1,2}|[12])\b/i, '').trim();
    return text.replace(/^[-–—:|(]+/, '').replace(/\)$/, '').trim();
  }

  /* A header may carry a note in brackets — "List - I (Types of Stamens)" —
     but "List - II (a)" is a marker, not a note. */
  const HEADER = /(?:List|Column)\s*-?\s*(?:II|2|I|1)\b\s*(?:\(((?!(?:[IVX]{1,4}|[ivx]{1,4}|[A-Za-z]|\d{1,2})\))[^)]{0,80})\))?/gi;

  /* "Match List-I with List-II. List-I A. Family ... List-II I. Sapindales ..."
     The instruction line repeats the header words, so headers are stripped from
     the whole block before it is split into items; the last pair of headers is
     what the two columns are called. */
  function matchColumns(text) {
    const src = clean(text);
    const looksLikeMatch = /\bmatch/i.test(src) || /(?:List|Column)\s*-?\s*(?:II|2|I|1)\b/i.test(src);
    if (!looksLikeMatch) return null;

    /* The instruction line can also sit above the columns ("... and select the
       correct option using the codes given below:"), so only look for the
       closing instruction after the last header. */
    const allHits = [...src.matchAll(HEADER)];
    const searchFrom = allHits.length ? allHits[allHits.length - 1].index : 0;
    const tailHit = closingTail(src, searchFrom);
    const body = tailHit ? src.slice(0, tailHit.index).trim() : src;
    const tail = tailHit ? src.slice(tailHit.index).trim() : '';

    const hits = [...body.matchAll(HEADER)];
    /* The instruction sentence repeats the words "List-I with List-II", so the
       real column block starts at the *last* left-hand header. */
    const leftHits = hits.filter(hit => /(?:List|Column)\s*-?\s*(?:I|1)\b/i.test(hit[0]) && !/(?:II|2)\b/i.test(hit[0]));
    const stemEnd = leftHits.length ? leftHits[leftHits.length - 1].index : (hits.length ? hits[0].index : 0);
    const stem = body.slice(0, stemEnd).trim();
    /* Column notes ("Column I (Types of Stamens)") are worth keeping, but the
       instruction sentence is not a note. */
    const firstItem = (() => {
      const marks = [...body.matchAll(MARKER)];
      const hit = marks.find(mark => mark.index >= stemEnd);
      return hit ? hit.index : 0;
    })();
    const fullStem = firstItem > stemEnd ? tidyStem(body.slice(0, firstItem).trim()) : '';
    /* "Match the Column - I with Column - II :" reads better than "Match the". */
    const stemText = fullStem && fullStem.length > stem.length ? fullStem : stem;
    const blockHits = hits.filter(hit => hit.index >= stemEnd);
    const noteFor = hit => {
      if (!hit) return '';
      const note = headerLabel(hit[0]);
      return note && note.length <= 45 && !/\b(?:select|choose|given below|codes|option)\b/i.test(note) ? note : '';
    };
    const leftTitle = blockHits.length > 1 ? noteFor(blockHits[blockHits.length - 2]) : '';
    const rightTitle = blockHits.length ? noteFor(blockHits[blockHits.length - 1]) : '';

    /* Remove every header phrase below the instruction line: "List - I",
       "Column II (Example)", ... so only the listed items remain. */
    const stripped = body.slice(stemEnd).replace(HEADER, ' | ').replace(/(?:\|\s*){2,}/g, ' | ').trim();

    if (hits.length >= 2) {
      const leftHit = hits[hits.length - 2];
      const rightHit = hits[hits.length - 1];
      const leftBlock = body.slice(leftHit.index + leftHit[0].length, rightHit.index);
      const rightBlock = body.slice(rightHit.index + rightHit[0].length);
      const left = splitItems(leftBlock.replace(/^[\s|:–—-]+/, '')).filter(item => !item.lead);
      const right = splitItems(rightBlock.replace(/^[\s|:–—-]+/, '')).filter(item => !item.lead);
      if (balanced(left, right)) {
        return { left, right, leftTitle, rightTitle, stem: stemText || 'Match the columns.', tail };
      }
    }

    const listed = splitItems(stripped);
    const { left, right } = columnsFrom(listed);
    if (balanced(left, right)) {
      /* Without List/Column headers the instruction is whatever precedes the
         first item ("Match the following with respect to meiosis:"). */
      const lead = listed.find(item => item.lead && item.text.length > 8);
      return { left, right, leftTitle, rightTitle, stem: stemText || (lead ? lead.text : '') || 'Match the columns.', tail };
    }
    return null;
  }

  /* Papers often list five right-hand items against four left-hand ones; a row
     with an empty left cell still reads correctly, a lost column does not. */
  function balanced(left, right) {
    if (left.length < 2) return false;
    if (left.length === right.length) return true;
    const gap = right.length - left.length;
    return gap > 0 && gap <= 2 && left.length >= 3;
  }

  /* Assertion / Reason and Statement I / Statement II blocks. */
  function lastHit(pattern, text) {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    let found = null;
    let match;
    while ((match = re.exec(text))) {
      found = match;
      if (re.lastIndex <= match.index) re.lastIndex = match.index + 1;
    }
    return found;
  }

  /* The wording "labelled as Assertion A and Reason R" comes before the real
     labels, so the last occurrence of each label wins. */
  function labelledPair(text, labels) {
    const src = clean(text);
    const hits = labels.map(label => ({ label, match: lastHit(label.pattern, src) }));
    if (hits.some(hit => !hit.match)) return null;
    hits.sort((a, b) => a.match.index - b.match.index);
    const items = hits.map((hit, index) => {
      const start = hit.match.index + hit.match[0].length;
      const stop = index + 1 < hits.length ? hits[index + 1].match.index : src.length;
      let body = src.slice(start, stop).trim();
      if (index === hits.length - 1) {
        const tailHit = TAIL.exec(body);
        if (tailHit) body = body.slice(0, tailHit.index).trim();
      }
      return { label: hit.label.name, text: body.replace(/^[-–—:.]\s*/, '').trim() };
    });
    if (items.some(item => !item.text)) return null;
    return { stem: src.slice(0, hits[0].match.index).trim(), items };
  }

  /* A label only counts when a separator follows it: "Assertion A : ATP is used
     …" is the label, "labelled as Assertion A and the other …" is the wording. */
  const ASSERTION_LABELS = [
    { name: 'Assertion (A)', pattern: /Assertion\s*-\s*\(?A\)?\s*[:.–—-]|Assertion\s*\(?A\)?\s*[:.–—-]/i },
    { name: 'Reason (R)', pattern: /Reason\s*-\s*\(?R\)?\s*[:.–—-]|Reason\s*\(?R\)?\s*[:.–—-]/i }
  ];
  const STATEMENT_LABELS = [
    { name: 'Statement I', pattern: /Statement\s*-?\s*(?:I|1)\b\s*[:.–—-]/i },
    { name: 'Statement II', pattern: /Statement\s*-?\s*(?:II|2)\b\s*[:.–—-]/i }
  ];

  function parse(text) {
    const src = clean(text);
    if (!src) return { kind: 'plain', stem: '', columns: null, items: [], tail: '', text: '' };

    const assertion = labelledPair(src, ASSERTION_LABELS);
    if (assertion) return { kind: 'assertion', stem: assertion.stem, columns: null, items: assertion.items, tail: tailAfter(src), text: src };

    const statements = labelledPair(src, STATEMENT_LABELS);
    if (statements) return { kind: 'statements', stem: statements.stem, columns: null, items: statements.items, tail: tailAfter(src), text: src };

    const match = matchColumns(src);
    if (match) {
      return {
        kind: 'match',
        stem: match.stem,
        columns: { leftTitle: match.leftTitle, rightTitle: match.rightTitle, left: match.left, right: match.right },
        items: [],
        tail: match.tail,
        text: src
      };
    }

    const list = listBlocks(src);
    if (list) return { kind: 'list', stem: list.stem, columns: null, items: list.items, tail: '', text: src };

    return { kind: 'plain', stem: '', columns: null, items: [], tail: '', text: src };
  }

  /* "Read the following statements: (a) ... (b) ... (c) ..." — a lettered set
     with no second column is a list, not a paragraph. */
  function listBlocks(src) {
    const all = splitItems(src);
    const items = all.filter(item => !item.lead && item.marker);
    if (items.length < 3) return null;
    const sides = new Set(items.map(item => sideOf(item.marker)));
    if (sides.size !== 1) return null;
    if (items.some(item => item.text.length < 12)) return null;
    const first = all[0];
    if (first && !first.lead) return null;
    return { stem: first && first.lead ? first.text : '', items };
  }

  /* The instruction line that follows the tables ("Choose the correct option"). */
  function tailAfter(text) {
    const hit = /(?:Choose|Select|Which of the (?:following|options)|In the light of|Mark the correct)[\s\S]*$/i.exec(text);
    return hit ? hit[0].trim() : '';
  }

  const markerHtml = marker => (marker ? '<b class="nm-qmark">' + esc(marker) + '.</b> ' : '');

  function columnsHtml(columns) {
    if (!columns) return '';
    const rows = columns.left.map((item, index) => {
      const right = columns.right[index] || { marker: '', text: '' };
      return '<div class="nm-qrow"><span>' + markerHtml(item.marker) + esc(item.text) + '</span><span>' + markerHtml(right.marker) + esc(right.text) + '</span></div>';
    }).join('');
    const head = '<div class="nm-qhead"><span>Column I' + (columns.leftTitle ? ' <i>' + esc(columns.leftTitle) + '</i>' : '') + '</span><span>Column II' + (columns.rightTitle ? ' <i>' + esc(columns.rightTitle) + '</i>' : '') + '</span></div>';
    return '<div class="nm-qtable" role="table" aria-label="Match the columns">' + head + rows + '</div>';
  }

  function html(text) {
    const parsed = parse(text);
    if (parsed.kind === 'match') {
      return (parsed.stem ? '<p class="nm-stem">' + esc(parsed.stem) + '</p>' : '') +
        columnsHtml(parsed.columns) +
        (parsed.tail ? '<p class="nm-tail">' + esc(parsed.tail) + '</p>' : '');
    }
    if (parsed.kind === 'list') {
      const rows = parsed.items.map(item => '<div class="nm-qitem">' + markerHtml(item.marker) + esc(item.text) + '</div>').join('');
      return (parsed.stem ? '<p class="nm-stem">' + esc(parsed.stem) + '</p>' : '') + '<div class="nm-qlist">' + rows + '</div>';
    }
    if (parsed.kind === 'assertion' || parsed.kind === 'statements') {
      const boxes = parsed.items.map(item => '<div class="nm-qbox"><strong>' + esc(item.label) + '</strong><p>' + esc(item.text) + '</p></div>').join('');
      return (parsed.stem ? '<p class="nm-stem">' + esc(parsed.stem) + '</p>' : '') + boxes +
        (parsed.tail ? '<p class="nm-tail">' + esc(parsed.tail) + '</p>' : '');
    }
    return '<p class="nm-stem">' + esc(parsed.text) + '</p>';
  }

  window.QuestionFormat = { parse, html, classify: text => parse(text).kind };
})();
