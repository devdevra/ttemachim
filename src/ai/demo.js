// 체험 모드. 외부 AI 없이 규칙만으로 비서 흐름(조회 -> 제안 -> 승인 대기)을 보여 줍니다.
// 실제 모델과 같은 complete() 형식과 같은 도구를 쓰므로, 화면과 승인 규칙을 키 없이 확인할 수 있습니다.
const KST = 9 * 3600e3;
const pad = n => String(n).padStart(2, '0');
const kstDate = ms => { const d = new Date(ms + KST); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const WEEK = '일월화수목금토';

/** 다음 주 월~금의 'YYYY-MM-DD' (오늘이 월요일이어도 다음 주) */
export function nextWeekDays(today) {
  const t = Date.parse(`${today}T00:00:00Z`);
  const dow = new Date(t).getUTCDay();
  const monday = t + ((8 - dow) % 7 || 7) * 864e5;
  return [0, 1, 2, 3, 4].map(i => kstDate(monday + i * 864e5 - KST));
}

export function parseMeetingRequest(text) {
  if (!/(미팅|회의|약속|만남|면담|일정).*(잡|정해|넣|추가|만들)|잡아\s*줘/.test(text)) return null;
  const dur = /(\d{2,3})\s*분/.exec(text);
  const hours = /(\d)\s*시간/.exec(text);
  const durationMinutes = dur ? +dur[1] : hours ? +hours[1] * 60 : 50;
  const who = /([가-힣A-Za-z]+(?:\s?[가-힣]+)?님|[가-힣]{2,4}\s?(?:대표|이사|팀장|부장|과장|실장|교수)님?)/.exec(text);
  const counterpart = who ? who[1].replace(/\s+/g, ' ').trim() : null;
  return { durationMinutes, counterpart, title: counterpart ? `${counterpart} 미팅` : '미팅' };
}

const lastUserText = messages => [...messages].reverse().find(m => m.role === 'user')?.text ?? '';
const lastTurn = messages => { const i = messages.map(m => m.role).lastIndexOf('user'); return messages.slice(i + 1); };

export function createDemoProvider({ slots = ['10:00', '14:00', '16:00'] } = {}) {
  let n = 0;
  const call = (name, input) => ({ id: `demo_${++n}`, name, input });
  return {
    id: 'demo',
    model: '체험 모드',
    async complete({ system, context, messages }) {
      const today = /오늘은 (\d{4}-\d{2}-\d{2})/.exec(`${system ?? ''}\n${context ?? ''}`)?.[1];
      const text = lastUserText(messages);
      const turn = lastTurn(messages);
      const results = turn.filter(m => m.role === 'tool').flatMap(m => m.results);
      const calls = turn.filter(m => m.role === 'assistant').flatMap(m => m.toolCalls ?? []);
      const out = (t, toolCalls = []) => ({ text: t, toolCalls, stop: toolCalls.length ? 'tool_use' : 'end', providerContent: null, usage: null });
      const req = parseMeetingRequest(text);

      if (req && today) {
        const days = nextWeekDays(today);
        if (!calls.length) {
          return out('', [
            call('list_events', { from: `${days[0]}T00:00:00+09:00`, to: `${days[4]}T23:59:00+09:00` }),
            ...days.map(date => call('get_day_pillars', { date }))
          ]);
        }
        const proposed = results.find((r, i) => calls[i]?.name === 'propose_event' && !r.isError);
        if (proposed) {
          const o = proposed.output.options ?? [];
          return out(o.length ? `다음 주 빈 시간 중에서 ${o.length}개를 골랐어요. 카드에서 하나를 누르면 캘린더에 들어갑니다.` : '다음 주에는 비어 있는 시간이 없어요.');
        }
        if (!calls.some(c => c.name === 'propose_event')) {
          const events = results.find((r, i) => calls[i]?.name === 'list_events')?.output.events ?? [];
          const pillars = Object.fromEntries(results.filter((r, i) => calls[i]?.name === 'get_day_pillars' && !r.isError).map(r => [r.output.date, r.output.day]));
          const busy = events.map(e => [Date.parse(e.start), Date.parse(e.end)]);
          const options = [];
          for (const time of slots) {
            for (const date of days) {
              if (options.length >= 3 || options.some(o => o.start.startsWith(date))) continue;
              const s = Date.parse(`${date}T${time}:00+09:00`), e = s + req.durationMinutes * 60000;
              const sameDay = events.filter(ev => kstDate(Date.parse(ev.start)) === date).length;
              if (busy.some(([a, b]) => s < b && a < e)) continue;
              const wd = WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()];
              options.push({ start: `${date}T${time}:00+09:00`, reason: `${wd}요일 · 일진 ${pillars[date] ?? '-'} · ${sameDay ? `그날 다른 일정 ${sameDay}개` : '그날 다른 일정 없음'}` });
            }
          }
          if (!options.length) return out('다음 주 오전 10시, 오후 2시, 오후 4시가 모두 차 있어요. 원하는 날짜를 말씀해 주시면 다시 볼게요.');
          return out('', [call('propose_event', { title: req.title, durationMinutes: req.durationMinutes, options })]);
        }
        return out('후보를 올리지 못했어요. 다시 한 번 말씀해 주세요.');
      }

      if (/(이번|다음)\s*주.*일정|일정\s*정리/.test(text) && today) {
        // 이번 주(월~일) 또는 다음 주. 목록은 답 아래 카드로 보이니 글에는 요약만.
        const t = Date.parse(`${today}T00:00:00+09:00`), dow = new Date(`${today}T00:00:00Z`).getUTCDay();
        const mon = t - ((dow + 6) % 7) * 864e5 + (/다음\s*주/.test(text) ? 7 * 864e5 : 0);
        if (!calls.length) return out('', [call('list_events', { from: new Date(mon).toISOString(), to: new Date(mon + 7 * 864e5).toISOString() })]);
        const ev = results.find((r, i) => calls[i]?.name === 'list_events')?.output.events ?? [];
        return out(ev.length ? `이번 주 일정은 **${ev.length}건**이에요. 날짜별로 아래에 정리했어요.` : '이 주에는 등록된 일정이 없어요. 미팅을 잡아 볼까요?');
      }

      if (/브리핑|오늘\s*(어때|일정|운세|흐름)/.test(text) && today) {
        if (!calls.length) return out('', [call('get_day_pillars', { date: today }), call('get_daily_briefing', { date: today })]);
        const p = results.find((r, i) => calls[i]?.name === 'get_day_pillars')?.output;
        const b = results.find((r, i) => calls[i]?.name === 'get_daily_briefing')?.output;
        const n = b?.cards?.length ?? 0;
        return out(`${n ? `오늘 일정 ${n}개에 맞춘 브리핑을 아래에 정리했어요.` : '오늘은 등록된 일정이 없어요.'} 참고로 오늘 일진은 **${p?.day ?? '-'}**이에요.`);
      }

      return out('체험 모드에서는 "다음 주에 김 대표님이랑 미팅 잡아 줘"나 "오늘 브리핑"처럼 말해 볼 수 있어요. 설정에서 내 AI를 연결하면 자유롭게 대화할 수 있습니다.');
    }
  };
}
