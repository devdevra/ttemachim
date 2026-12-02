// 제안 -> 승인 -> 적용. 비서(모델)는 제안만 만들 수 있고, 캘린더는 사용자가 승인했을 때만 바뀝니다.
let seq = 0;
const newId = p => `${p}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

export const REPEATS = ['daily', 'weekly', 'biweekly', 'monthly'];
export const MAX_OCCURRENCES = 120;
export const MAX_TODOS = 10;
export const REMINDS = [0, 10, 30, 60, 120];
const KST = 9 * 3600e3, DAY = 864e5;
const text = (v, max, what) => {
  const t = String(v ?? '').trim();
  if (t.length > max) throw new TypeError(`${what}는 ${max}자까지 적을 수 있어요.`);
  return t;
};
/**
 * 반복 회차의 시작 시각들(ms). 한국 시간 기준으로 같은 시:분에 반복합니다(한국은 서머타임이 없어 +9시간 고정).
 * 매월 반복에서 그 날짜가 없는 달은 건너뜁니다(RFC 5545 3.3.10: 없는 날짜의 회차는 무시).
 * until은 'YYYY-MM-DD'(그날 포함), 시작에서 1년을 넘을 수 없습니다.
 */
export function occurrences(startMs, repeat) {
  if (!repeat) return [startMs];
  const { freq, until } = repeat;
  if (!REPEATS.includes(freq)) throw new TypeError('반복은 매일·매주·2주마다·매월 중에서 골라 주세요.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until ?? '')) throw new TypeError('반복이 끝나는 날을 골라 주세요.');
  const end = Date.parse(`${until}T23:59:59+09:00`);
  if (Number.isNaN(end) || end < startMs) throw new TypeError('끝나는 날은 시작하는 날보다 뒤여야 해요.');
  const w = new Date(startMs + KST); // 한국 벽시계 시각을 UTC 칸에 담아 계산
  const limit = Date.UTC(w.getUTCFullYear() + 1, w.getUTCMonth(), w.getUTCDate(), 23, 59, 59) - KST;
  if (end > limit) throw new TypeError('반복은 1년 뒤까지만 만들 수 있어요.');
  const out = [];
  if (freq === 'monthly') {
    const dom = w.getUTCDate();
    for (let i = 0; i <= 12; i++) {
      const y = w.getUTCFullYear(), m = w.getUTCMonth() + i;
      const d = new Date(Date.UTC(y, m, dom, w.getUTCHours(), w.getUTCMinutes()));
      if (d.getUTCDate() !== dom) continue; // 31일이 없는 달
      const t = d.getTime() - KST;
      if (t > end) break;
      out.push(t);
    }
  } else {
    const step = (freq === 'daily' ? 1 : freq === 'weekly' ? 7 : 14) * DAY;
    for (let t = startMs; t <= end; t += step) out.push(t);
  }
  if (out.length > MAX_OCCURRENCES) throw new TypeError(`한 번에 ${MAX_OCCURRENCES}개까지 만들 수 있어요. 끝나는 날을 당겨 주세요.`);
  return out;
}

export function createSchedule({ events = [], proposals = [], now = () => new Date() } = {}) {
  const state = { events: [...events], proposals: [...proposals] };
  const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
  // 하루 종일·'한가함' 일정(busy:false)은 겹침으로 치지 않습니다.
  const minutesOf = e => Math.max(5, Math.round((Date.parse(e.end ?? e.start) - Date.parse(e.start)) / 60000));
  /** 때마침에서 만든 일정만 고칠 수 있어요 */
  const editable = id => {
    const e = state.events.find(x => x.id === id);
    if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
    if (e.source) throw Object.assign(new RangeError(`${e.source.name}에서 가져온 일정이라 그 캘린더에서 바꿔 주세요.`), { code: 'imported' });
    return e;
  };
  const conflictsFor = (start, end) => state.events.filter(e => e.busy !== false && overlaps(Date.parse(start), Date.parse(end), Date.parse(e.start), Date.parse(e.end)));

  return {
    snapshot: () => structuredClone(state),
    listEvents(from, to) {
      return state.events.filter(e => overlaps(Date.parse(from), Date.parse(to), Date.parse(e.start), Date.parse(e.end))).sort((a, b) => a.start.localeCompare(b.start));
    },
    /** 모델이 부르는 유일한 쓰기 동작. 캘린더는 바뀌지 않습니다. */
    propose({ title, durationMinutes, options, counterpart = null, personId = null }) {
      if (!title || !(durationMinutes > 0) || !Array.isArray(options) || options.length < 1 || options.length > 5) throw new TypeError('제안 형식이 올바르지 않습니다.');
      const opts = options.map(o => {
        const t = Date.parse(o.start);
        if (Number.isNaN(t)) throw new TypeError('시작 시각 형식이 올바르지 않습니다.');
        const start = new Date(t).toISOString(), end = new Date(t + durationMinutes * 60000).toISOString();
        return { start, end, reason: String(o.reason ?? ''), conflicts: conflictsFor(start, end).map(e => e.title) };
      });
      const p = { id: newId('prop'), status: 'pending', title, durationMinutes, counterpart, ...(personId ? { personId } : {}), options: opts, createdAt: now().toISOString() };
      state.proposals.push(p);
      return structuredClone(p);
    },
    /**
     * 이미 있는 일정을 옮기거나(move) 취소(cancel)하자는 제안. 모델은 이것만 할 수 있고, 바뀌는 건 사용자가 승인했을 때입니다.
     * 다른 캘린더에서 가져온 일정은 그 캘린더에서 바꿔야 해서 제안할 수 없습니다.
     */
    proposeChange({ eventId, action, options = [], reason = '' }) {
      const e = editable(eventId);
      if (action === 'cancel') {
        const p = { id: newId('prop'), status: 'pending', action: 'cancel', eventId: e.id, title: e.title, durationMinutes: minutesOf(e), counterpart: e.counterpart ?? null, options: [{ start: e.start, end: e.end, reason: String(reason ?? '').slice(0, 200), conflicts: [] }], createdAt: now().toISOString() };
        state.proposals.push(p);
        return structuredClone(p);
      }
      if (action !== 'move') throw new TypeError('action은 move나 cancel이어야 합니다.');
      if (!Array.isArray(options) || options.length < 1 || options.length > 5) throw new TypeError('옮길 시간 후보를 1~5개 주세요.');
      const len = minutesOf(e);
      const opts = options.map(o => {
        const t = Date.parse(o.start);
        if (Number.isNaN(t)) throw new TypeError('시작 시각 형식이 올바르지 않습니다.');
        const start = new Date(t).toISOString(), end = new Date(t + len * 60000).toISOString();
        return { start, end, reason: String(o.reason ?? ''), conflicts: conflictsFor(start, end).filter(x => x.id !== e.id).map(x => x.title) };
      });
      const p = { id: newId('prop'), status: 'pending', action: 'move', eventId: e.id, title: e.title, durationMinutes: len, counterpart: e.counterpart ?? null, options: opts, createdAt: now().toISOString() };
      state.proposals.push(p);
      return structuredClone(p);
    },
    /** 사용자가 화면의 '새 일정'에서 직접 넣음. 모델 도구로 노출하지 않습니다. 겹치는 일정 제목을 함께 돌려줍니다. */
    create({ title, start, durationMinutes = 60, counterpart = null, personId = null, location, memo, repeat = null }) {
      const tt = String(title ?? '').trim();
      if (!tt || tt.length > 100) throw new TypeError('제목을 1~100자로 주세요.');
      const t = Date.parse(start);
      if (Number.isNaN(t)) throw new TypeError('시작 시각 형식이 올바르지 않습니다.');
      const len = Number(durationMinutes);
      if (!(Number.isInteger(len) && len >= 5 && len <= 720)) throw new TypeError('길이는 5분에서 12시간 사이로 주세요.');
      const loc = text(location, 100, '장소'), note = text(memo, 500, '메모');
      const starts = occurrences(t, repeat);
      const seriesId = starts.length > 1 || repeat ? newId('ser') : null;
      const conflicts = conflictsFor(new Date(t).toISOString(), new Date(t + len * 60000).toISOString()).map(x => x.title);
      let conflictCount = 0;
      const made = starts.map(st => {
        const s = new Date(st).toISOString(), e = new Date(st + len * 60000).toISOString();
        if (conflictsFor(s, e).length) conflictCount += 1;
        return { id: newId('evt'), title: tt, start: s, end: e, counterpart, ...(personId ? { personId } : {}), ...(loc ? { location: loc } : {}), ...(note ? { memo: note } : {}),
          ...(seriesId ? { seriesId, repeat: { freq: repeat.freq, until: repeat.until } } : {}), createdBy: 'user' };
      });
      state.events.push(...made);
      return { event: structuredClone(made[0]), conflicts, count: made.length, conflictCount };
    },
    /** 사용자가 화면에서 직접 고침(제목·시작·길이). 가져온 일정은 못 고침 */
    update(id, { title, start, durationMinutes, location, memo, scope = 'one' }) {
      const e = editable(id);
      const t = start === undefined ? Date.parse(e.start) : Date.parse(start);
      if (Number.isNaN(t)) throw new TypeError('시작 시각 형식이 올바르지 않습니다.');
      const len = durationMinutes === undefined ? minutesOf(e) : Number(durationMinutes);
      if (!(Number.isInteger(len) && len >= 5 && len <= 720)) throw new TypeError('길이는 5분에서 12시간 사이로 주세요.');
      let tt;
      if (title !== undefined) { tt = String(title).trim(); if (!tt || tt.length > 100) throw new TypeError('제목을 1~100자로 주세요.'); }
      const loc = location === undefined ? undefined : text(location, 100, '장소');
      const note = memo === undefined ? undefined : text(memo, 500, '메모');
      const put = (x, st) => {
        if (tt !== undefined) x.title = tt;
        x.start = new Date(st).toISOString(); x.end = new Date(st + len * 60000).toISOString();
        if (loc !== undefined) { if (loc) x.location = loc; else delete x.location; }
        x.updatedAt = now().toISOString();
      };
      // '이후 모두': 같은 묶음의 이 회차부터 뒤. 날짜는 그대로 두고 시:분·길이·제목·장소만 맞춥니다. 메모는 회차마다 따로라 이 회차만.
      if (scope === 'following' && e.seriesId) {
        const tod = ((t + KST) % DAY + DAY) % DAY; // 한국 시각의 하루 중 위치
        const from = e.start;
        for (const x of state.events) if (x.seriesId === e.seriesId && x.start >= from) { const d0 = Math.floor((Date.parse(x.start) + KST) / DAY) * DAY - KST; put(x, d0 + tod); }
      } else put(e, t);
      if (note !== undefined) { if (note) e.memo = note; else delete e.memo; }
      return structuredClone(e);
    },
    /** 메모만 남기기. 가져온 일정에도 됩니다(메모는 때마침 안에만 있음). */
    setMemo(id, memo) { return this.setNotes(id, { memo }); },
    /** 미팅 안내 링크 정보(토큰 해시·암호화한 토큰·만료). null이면 지움. 사용자 화면에서만 */
    setShare(id, share) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      if (share) e.share = { h: share.h, box: share.box, expiresAt: share.expiresAt }; else delete e.share;
      return structuredClone(e);
    },
    /** 미팅 안내를 받은 사람의 반응(답변, 자기 캘린더에 저장, 사주 미팅 조언 참여)을 일정에 남겨요. */
    setGuest(id, patch) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      const g = { ...(e.guest ?? {}) };
      for (const k of ['to', 'answer', 'answeredAt', 'savedAt', 'savedVia', 'tasteAt']) if (patch[k] !== undefined) g[k] = typeof patch[k] === 'string' ? patch[k].slice(0, 300) : patch[k];
      e.guest = g;
      return structuredClone(e);
    },
    /** 일정에 만나는 사람 연결(미팅 안내에서 생일을 물을 때) */
    linkPerson(id, person) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      e.personId = person.id; e.counterpart = person.name;
      return structuredClone(e);
    },
    /**
     * 개인 기록: 메모, 준비 체크리스트, 미팅 후 메모, 일정별 알림. 준 것만 바꿉니다. 가져온 일정에도 됩니다.
     * remind: null(설정 따름) | 0(없음) | 10 | 30 | 60 | 120. scope 'following'이면 같은 묶음의 뒤 회차 알림도 맞춥니다.
     */
    setNotes(id, { memo, todos, after, afterSkip, remind, scope = 'one' } = {}) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      const put = (k, v) => { if (v === undefined) return; if (v === null || v === '' || v === false || (Array.isArray(v) && !v.length)) delete e[k]; else e[k] = v; };
      let list;
      if (todos !== undefined) {
        if (!Array.isArray(todos) || todos.length > MAX_TODOS) throw new TypeError(`준비할 것은 ${MAX_TODOS}개까지 넣을 수 있어요.`);
        const seen = new Set();
        list = todos.map(t => {
          const tx = text(t?.text, 60, '체크리스트');
          if (!tx) throw new TypeError('준비할 것을 한 글자 이상 적어 주세요.');
          let tid = typeof t?.id === 'string' && /^[\w-]{1,24}$/.test(t.id) && !seen.has(t.id) ? t.id : newId('td');
          seen.add(tid);
          return { id: tid, text: tx, ...(t?.done === true ? { done: true } : {}) };
        });
      }
      let rm;
      if (remind !== undefined) { rm = remind === null ? null : Number(remind); if (rm !== null && !REMINDS.includes(rm)) throw new TypeError('알림 시각이 올바르지 않습니다.'); }
      const m = memo === undefined ? undefined : text(memo, 500, '메모');
      const a = after === undefined ? undefined : text(after, 500, '미팅 후 메모');
      put('memo', m); put('todos', list); put('after', a);
      if (afterSkip !== undefined) put('afterSkip', afterSkip === true);
      if (rm !== undefined) {
        const targets = scope === 'following' && e.seriesId ? state.events.filter(x => x.seriesId === e.seriesId && x.start >= e.start) : [e];
        for (const x of targets) { if (rm === null) delete x.remind; else x.remind = rm; }
      }
      return structuredClone(e);
    },
    /** 한 사람과 만난 기록: 다가오는 미팅 하나와 지난 미팅 몇 개(직접 연결한 일정만) */
    personHistory(personId, { at = now().toISOString(), past = 5 } = {}) {
      const mine = state.events.filter(e => e.personId === personId && !e.allDay);
      const up = mine.filter(e => e.end >= at).sort((x, y) => x.start.localeCompare(y.start)).slice(0, 1);
      const done = mine.filter(e => e.end < at).sort((x, y) => y.start.localeCompare(x.start)).slice(0, past);
      const slim = e => ({ id: e.id, title: e.title, start: e.start, end: e.end, ...(e.after ? { after: e.after } : {}) });
      return { upcoming: up.map(slim), past: done.map(slim) };
    },
    /** 사용자가 화면에서 직접 지움. 이 일정에 걸린 옮기기·취소 제안도 닫음 */
    remove(id, scope = 'one') {
      const e = editable(id);
      const gone = scope === 'following' && e.seriesId ? state.events.filter(x => x.seriesId === e.seriesId && x.start >= e.start) : [e];
      const ids = new Set(gone.map(x => x.id));
      state.events = state.events.filter(x => !ids.has(x.id));
      for (const p of state.proposals) if (p.status === 'pending' && ids.has(p.eventId)) { p.status = 'declined'; p.decidedAt = now().toISOString(); }
      return Object.assign(structuredClone(e), gone.length > 1 ? { removed: structuredClone(gone) } : {});
    },
    /** 방금 지운 일정 되살리기(서버가 지울 때 저장한 것만 넘김) */
    restore(e) {
      if (state.events.some(x => x.id === e.id)) return structuredClone(state.events.find(x => x.id === e.id));
      const keep = ['id', 'title', 'start', 'end', 'counterpart', 'personId', 'kind', 'dress', 'fromProposal', 'createdBy', 'updatedAt', 'location', 'memo', 'seriesId', 'repeat', 'todos', 'after', 'afterSkip', 'remind'];
      const ev = Object.fromEntries(keep.filter(k => e[k] !== undefined).map(k => [k, e[k]]));
      state.events.push(ev);
      return structuredClone(ev);
    },
    /** 사용자 승인. 화면의 버튼에서만 부릅니다. 모델 도구로 노출하지 않습니다. */
    approve(id, optionIndex) {
      const p = state.proposals.find(x => x.id === id);
      if (!p) throw new RangeError('제안을 찾을 수 없습니다.');
      if (p.status !== 'pending') throw new Error('이미 처리된 제안입니다.');
      const o = p.options[optionIndex];
      if (!o) throw new RangeError('선택한 시간이 없습니다.');
      if (p.action === 'move' || p.action === 'cancel') {
        const e = state.events.find(x => x.id === p.eventId);
        if (!e) { p.status = 'declined'; p.decidedAt = now().toISOString(); throw new RangeError('그 일정이 이미 없어요.'); }
        if (p.action === 'cancel') state.events = state.events.filter(x => x.id !== e.id);
        else { e.start = o.start; e.end = o.end; e.updatedAt = now().toISOString(); }
        p.status = 'approved'; p.chosen = optionIndex; p.decidedAt = now().toISOString();
        return { ...structuredClone(e), ...(p.action === 'cancel' ? { cancelled: true } : {}) };
      }
      const event = { id: newId('evt'), title: p.title, start: o.start, end: o.end, counterpart: p.counterpart, ...(p.personId ? { personId: p.personId } : {}), fromProposal: p.id };
      state.events.push(event);
      p.status = 'approved'; p.chosen = optionIndex; p.decidedAt = now().toISOString();
      return structuredClone(event);
    },
    decline(id) {
      const p = state.proposals.find(x => x.id === id);
      if (!p) throw new RangeError('제안을 찾을 수 없습니다.');
      if (p.status !== 'pending') throw new Error('이미 처리된 제안입니다.');
      p.status = 'declined'; p.decidedAt = now().toISOString();
    },
    /**
     * 바깥 캘린더(feed)에서 가져온 일정을 통째로 바꿉니다. 사용자가 고른 자리 성격·격식·만나는 사람은 extId로 이어 붙입니다.
     * 가져온 일정은 { source: { feed, name } }가 붙고, 때마침에서 지울 수 없습니다.
     */
    replaceImported(feedId, sourceName, events) {
      const keep = new Map(state.events.filter(e => e.source?.feed === feedId).map(e => [e.extId, e]));
      state.events = state.events.filter(e => e.source?.feed !== feedId);
      for (const x of events) {
        const old = keep.get(x.extId);
        state.events.push({ id: old?.id ?? newId('ext'), title: x.title, start: x.start, end: x.end, extId: x.extId, allDay: !!x.allDay, busy: x.busy !== false, source: { feed: feedId, name: sourceName }, ...(x.location ? { location: String(x.location).slice(0, 100) } : {}), ...(old?.memo ? { memo: old.memo } : {}), ...(old?.todos ? { todos: old.todos } : {}), ...(old?.after ? { after: old.after } : {}), ...(old?.afterSkip ? { afterSkip: true } : {}), ...(old?.remind !== undefined ? { remind: old.remind } : {}),
          ...(old?.kind ? { kind: old.kind } : {}), ...(old?.dress ? { dress: old.dress } : {}), ...(old?.personId ? { personId: old.personId } : {}) });
      }
      return events.length;
    },
    removeImported(feedId) { const n = state.events.length; state.events = state.events.filter(e => e.source?.feed !== feedId); return n - state.events.length; },
    /** 제목·사람·장소에서 찾기(메모는 찾지 않음). 다가오는 일정 먼저, 지난 일정은 최근 순 */
    search(q, { from, to, at = now().toISOString(), max = 30 } = {}) {
      const k = String(q ?? '').trim().toLowerCase();
      if (!k) return [];
      const hit = state.events.filter(e => (!from || e.end >= from) && (!to || e.start < to) && [e.title, e.counterpart, e.location].some(v => String(v ?? '').toLowerCase().includes(k)));
      const up = hit.filter(e => e.end >= at).sort((a, b) => a.start.localeCompare(b.start));
      const past = hit.filter(e => e.end < at).sort((a, b) => b.start.localeCompare(a.start));
      return structuredClone([...up, ...past].slice(0, max));
    },
    pending: () => structuredClone(state.proposals.filter(p => p.status === 'pending')),
    get(id) { const e = state.events.find(x => x.id === id); return e ? structuredClone(e) : null; },
    /** 자리 성격·격식 저장. 사용자가 화면에서 고른 값만 받습니다. null이면 추정으로 되돌림 */
    /** 지운 상대를 일정과 후보에서 풉니다. */
    unlinkPerson(personId) { for (const x of [...state.events, ...state.proposals]) if (x.personId === personId) delete x.personId; },
    setMeta(id, { kind, dress, personId, pinned }, allowed) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      if (pinned !== undefined && pinned !== null && typeof pinned !== 'boolean') throw new TypeError('pinned 값이 올바르지 않습니다.');
      for (const [k, v, ok] of [['kind', kind, allowed.kinds], ['dress', dress, allowed.dresses], ['personId', personId, allowed.people ?? []]]) {
        if (v === undefined) continue;
        if (v === null) delete e[k];
        else if (ok.includes(v)) e[k] = v;
        else throw new TypeError(`${k} 값이 올바르지 않습니다.`);
      }
      // 오늘의 자리 고정: 하루(한국 날짜)에 하나만. 고정하면 같은 날 다른 고정은 풉니다.
      if (pinned === true) {
        const day = x => new Date(Date.parse(x.start) + 9 * 3600e3).toISOString().slice(0, 10);
        for (const x of state.events) if (x !== e && x.pinned && day(x) === day(e)) delete x.pinned;
        e.pinned = true;
      } else if (pinned === false || pinned === null) delete e.pinned;
      return structuredClone(e);
    }
  };
}
