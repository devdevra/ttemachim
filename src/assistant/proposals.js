// 제안 -> 승인 -> 적용. 비서(모델)는 제안만 만들 수 있고, 캘린더는 사용자가 승인했을 때만 바뀝니다.
let seq = 0;
const newId = p => `${p}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

export function createSchedule({ events = [], proposals = [], now = () => new Date() } = {}) {
  const state = { events: [...events], proposals: [...proposals] };
  const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
  // 하루 종일·'한가함' 일정(busy:false)은 겹침으로 치지 않습니다.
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
    /** 사용자 승인. 화면의 버튼에서만 부릅니다. 모델 도구로 노출하지 않습니다. */
    approve(id, optionIndex) {
      const p = state.proposals.find(x => x.id === id);
      if (!p) throw new RangeError('제안을 찾을 수 없습니다.');
      if (p.status !== 'pending') throw new Error('이미 처리된 제안입니다.');
      const o = p.options[optionIndex];
      if (!o) throw new RangeError('선택한 시간이 없습니다.');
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
        state.events.push({ id: old?.id ?? newId('ext'), title: x.title, start: x.start, end: x.end, extId: x.extId, allDay: !!x.allDay, busy: x.busy !== false, source: { feed: feedId, name: sourceName },
          ...(old?.kind ? { kind: old.kind } : {}), ...(old?.dress ? { dress: old.dress } : {}), ...(old?.personId ? { personId: old.personId } : {}) });
      }
      return events.length;
    },
    removeImported(feedId) { const n = state.events.length; state.events = state.events.filter(e => e.source?.feed !== feedId); return n - state.events.length; },
    pending: () => structuredClone(state.proposals.filter(p => p.status === 'pending')),
    get(id) { const e = state.events.find(x => x.id === id); return e ? structuredClone(e) : null; },
    /** 자리 성격·격식 저장. 사용자가 화면에서 고른 값만 받습니다. null이면 추정으로 되돌림 */
    /** 지운 상대를 일정과 후보에서 풉니다. */
    unlinkPerson(personId) { for (const x of [...state.events, ...state.proposals]) if (x.personId === personId) delete x.personId; },
    setMeta(id, { kind, dress, personId }, allowed) {
      const e = state.events.find(x => x.id === id);
      if (!e) throw new RangeError('일정을 찾을 수 없습니다.');
      for (const [k, v, ok] of [['kind', kind, allowed.kinds], ['dress', dress, allowed.dresses], ['personId', personId, allowed.people ?? []]]) {
        if (v === undefined) continue;
        if (v === null) delete e[k];
        else if (ok.includes(v)) e[k] = v;
        else throw new TypeError(`${k} 값이 올바르지 않습니다.`);
      }
      return structuredClone(e);
    }
  };
}
