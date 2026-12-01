// 날씨 한 줄. 기상청 단기예보(공공데이터포털 15084084)의 시간별 값으로 정해 둔 기준에 따라 문장을 만듭니다. AI는 쓰지 않습니다.
// 근거와 설명: 3단계 설계 문서 "날씨". 코드표와 발표 시각은 기상청 활용 가이드 원문과 실제 응답으로 대조해야 합니다(설계 문서 "아직 확인 못 한 것").

/** 17개 시·도청이 있는 곳의 대략적인 위·경도. 5km 격자로 바꿔 씁니다. */
export const REGIONS = [
  ['seoul', '서울', 37.5665, 126.978], ['busan', '부산', 35.1796, 129.0756], ['daegu', '대구', 35.8714, 128.6014], ['incheon', '인천', 37.4563, 126.7052],
  ['gwangju', '광주', 35.1595, 126.8526], ['daejeon', '대전', 36.3504, 127.3845], ['ulsan', '울산', 35.5384, 129.3114], ['sejong', '세종', 36.48, 127.289],
  ['gyeonggi', '경기(수원)', 37.2636, 127.0286], ['gangwon', '강원(춘천)', 37.8813, 127.7298], ['chungbuk', '충북(청주)', 36.6424, 127.489], ['chungnam', '충남(홍성)', 36.6588, 126.6728],
  ['jeonbuk', '전북(전주)', 35.8242, 127.148], ['jeonnam', '전남(무안)', 34.8161, 126.4629], ['gyeongbuk', '경북(안동)', 36.576, 128.5056], ['gyeongnam', '경남(창원)', 35.2279, 128.6811], ['jeju', '제주', 33.4996, 126.5312]
].map(([id, label, lat, lon]) => ({ id, label, lat, lon }));

/** 기상청 동네예보 격자(람베르트 정각원추, 5km). 기상청이 공개한 변환식. */
export function toGrid(lat, lon) {
  const RE = 6371.00877 / 5, D = Math.PI / 180;
  const s1 = 30 * D, s2 = 60 * D, olon = 126 * D, olat = 38 * D;
  const sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(Math.tan(Math.PI / 4 + s2 / 2) / Math.tan(Math.PI / 4 + s1 / 2));
  const sf = Math.tan(Math.PI / 4 + s1 / 2) ** sn * Math.cos(s1) / sn;
  const ro = RE * sf / Math.tan(Math.PI / 4 + olat / 2) ** sn;
  const ra = RE * sf / Math.tan(Math.PI / 4 + lat * D / 2) ** sn;
  let th = lon * D - olon;
  if (th > Math.PI) th -= 2 * Math.PI; if (th < -Math.PI) th += 2 * Math.PI;
  th *= sn;
  return { nx: Math.floor(ra * Math.sin(th) + 43 + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + 136 + 0.5) };
}
export const validGrid = (nx, ny) => Number.isInteger(nx) && Number.isInteger(ny) && nx >= 1 && nx <= 149 && ny >= 1 && ny <= 253;
export const regionGrid = id => { const r = REGIONS.find(x => x.id === id); return r ? { ...toGrid(r.lat, r.lon), label: r.label } : null; };

const KST = 9 * 3600e3;
const BASE_HOURS = [2, 5, 8, 11, 14, 17, 20, 23];
/** 지금 쓸 수 있는 가장 최근 단기예보 발표 시각(발표 뒤 15분 여유). */
export function baseTimeFor(nowMs) {
  const t = new Date(nowMs + KST - 15 * 60e3);
  let h = t.getUTCHours();
  const day = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  let bh = [...BASE_HOURS].reverse().find(x => x <= h);
  if (bh === undefined) { bh = 23; day.setUTCDate(day.getUTCDate() - 1); }
  return { baseDate: day.toISOString().slice(0, 10).replace(/-/g, ''), baseTime: `${String(bh).padStart(2, '0')}00` };
}

/** 응답 항목 -> { 'YYYY-MM-DDTHH': { tmp, pop, pty, sky } } */
export function parseItems(items) {
  const hours = {};
  for (const it of Array.isArray(items) ? items : []) {
    const d = String(it?.fcstDate ?? ''), t = String(it?.fcstTime ?? '');
    if (!/^\d{8}$/.test(d) || !/^\d{4}$/.test(t)) continue;
    const key = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}`;
    const v = Number(it.fcstValue);
    const cat = { TMP: 'tmp', POP: 'pop', PTY: 'pty', SKY: 'sky' }[it.category];
    if (!cat || !Number.isFinite(v)) continue;
    (hours[key] ??= {})[cat] = v;
  }
  return hours;
}

// 강수형태(PTY): 0 없음, 1 비, 2 비/눈, 3 눈, 4 소나기
const RAIN_WORD = pty => (pty === 3 ? '눈' : pty === 2 ? '비나 눈' : '비');
export const POP_SURE = 60, POP_MAYBE = 30;
const hourKo = h => (h === 0 ? '자정' : h === 12 ? '낮 12시' : h < 12 ? `오전 ${h}시` : `오후 ${h - 12}시`);
const tempKo = t => (t < 0 ? `영하 ${Math.abs(Math.round(t))}도` : `${Math.round(t)}도`);
/** 기온에 따른 옷 한마디. 5도 아래, 영하, 28도 이상에서만. */
export const clothesTip = t => (t == null ? null : t < 0 ? '영하권이라 코트와 목도리를 챙기세요.' : t < 5 ? '쌀쌀해요. 겉옷을 챙기세요.' : t >= 28 ? '더워요. 얇은 겉옷이면 충분해요.' : null);

/** 하루 요약(06~22시). 예보가 없으면 null */
export function dayWeather(hours, date, label) {
  const rows = [];
  for (let h = 6; h <= 22; h++) { const r = hours?.[`${date}T${String(h).padStart(2, '0')}`]; if (r) rows.push({ h, ...r }); }
  if (!rows.length) return null;
  const temps = rows.map(r => r.tmp).filter(Number.isFinite);
  const hi = temps.length ? Math.max(...temps) : null, lo = temps.length ? Math.min(...temps) : null;
  const wet = rows.filter(r => (r.pop ?? 0) >= POP_MAYBE);
  const peak = wet.reduce((a, r) => (!a || (r.pop ?? 0) > a.pop ? r : a), null);
  const first = wet.find(r => (r.pop ?? 0) >= POP_SURE) ?? wet[0] ?? null;
  const word = peak ? RAIN_WORD(peak.pty ?? rows.find(r => r.pty)?.pty ?? 1) : null;
  const umbrella = !!peak && peak.pop >= POP_SURE;
  const parts = [hi != null ? `${label} 낮 최고 ${tempKo(hi)}` : label];
  if (umbrella) parts.push(`${hourKo(first.h)}부터 ${word} 올 확률 ${peak.pop}%예요. 우산을 챙기세요.`);
  else if (peak) parts.push(`${hourKo(first.h)}쯤 ${word} 올 수 있어요(${peak.pop}%).`);
  else parts.push('비 소식은 없어요.');
  const line = hi != null && !peak ? `${parts[0]}, ${parts[1]}` : parts.join(hi != null ? ', ' : ' ');
  return { date, label, hi, lo, pop: peak?.pop ?? 0, umbrella, line, clothes: clothesTip(lo ?? hi), source: '기상청' };
}

/** 어떤 시각 무렵(그 시각의 정시)의 날씨. 예보가 없으면 null */
export function atWeather(hours, iso, label) {
  const k = new Date(Date.parse(iso) + KST).toISOString().slice(0, 13);
  const r = hours?.[k];
  if (!r) return null;
  const pop = r.pop ?? 0, word = RAIN_WORD(r.pty ?? 1);
  const umbrella = pop >= POP_SURE;
  const bits = [Number.isFinite(r.tmp) ? `미팅 시각 무렵 ${label} ${tempKo(r.tmp)}` : `미팅 시각 무렵 ${label}`];
  if (umbrella) bits.push(`${word} 올 확률 ${pop}%예요. 우산을 챙기고 이동 시간을 넉넉히 잡으세요.`);
  else if (pop >= POP_MAYBE) bits.push(`${word} 올 수 있어요(${pop}%).`);
  else bits.push('비 소식은 없어요.');
  return { label, tmp: r.tmp ?? null, pop, umbrella, line: bits.join(', '), clothes: clothesTip(r.tmp), source: '기상청' };
}
