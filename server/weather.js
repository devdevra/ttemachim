// 날씨: 기상청 단기예보를 운영자 인증키로 받아 격자별로 저장해 두고 함께 씁니다.
// 저장 키
//   user:<id>:weather   { nx, ny, label }  사용자가 고른 지역(5km 격자 번호와 이름만)
//   weather:<nx>:<ny>   { base, hours }    격자별 최신 예보(3일 뒤 자동 삭제)
// 인증키(KMA_SERVICE_KEY)가 없으면 기능 전체가 꺼집니다. 날씨는 AI와 캘린더 내보내기에 보내지 않습니다.
import { REGIONS, regionGrid, validGrid, baseTimeFor, parseItems, dayWeather, atWeather } from '../src/content/weather.js';

const ENDPOINT = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst';
const CACHE_TTL = 3 * 86400;

export class WeatherError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

export function createWeather({ store, users, key, endpoint = ENDPOINT, fetch: fetchImpl = fetch, now = () => Date.now(), timeoutMs = 4000 }) {
  const enabled = !!key;
  const read = uid => users.read(uid, 'weather');

  /** 격자의 시간별 예보. 실패하면 저장해 둔 것(있으면)이나 null */
  async function hoursFor(nx, ny) {
    const { baseDate, baseTime } = baseTimeFor(now());
    const base = baseDate + baseTime, ck = `weather:${nx}:${ny}`;
    const cached = await store.get(ck);
    if (cached?.base === base) return cached.hours;
    try {
      const q = new URLSearchParams({ pageNo: '1', numOfRows: '1000', dataType: 'JSON', base_date: baseDate, base_time: baseTime, nx: String(nx), ny: String(ny) });
      // 인증키는 이미 인코딩된 값과 아닌 값이 모두 발급되므로, 인코딩되지 않은 값으로 맞춘 뒤 한 번만 인코딩합니다.
      let raw = key; try { raw = decodeURIComponent(key); } catch {}
      const res = await fetchImpl(`${endpoint}?serviceKey=${encodeURIComponent(raw)}&${q}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const code = body?.response?.header?.resultCode;
      if (code !== '00') throw new Error(`resultCode ${code ?? '없음'}`);
      const hours = parseItems(body.response.body?.items?.item);
      if (!Object.keys(hours).length) throw new Error('빈 응답');
      await store.set(ck, { base, hours }, CACHE_TTL);
      return hours;
    } catch (e) {
      console.warn('[weather]', e?.message ?? e);
      return cached?.hours ?? null;
    }
  }

  return {
    enabled,
    async status(uid) {
      if (!enabled) return { enabled: false };
      const r = await read(uid);
      return { enabled: true, region: r ? { label: r.label, id: r.id ?? null } : null, regions: REGIONS.map(x => ({ id: x.id, label: x.label })) };
    },
    /** 지역 정하기: { region: 'seoul' } 또는 기기에서 바꾼 격자 { nx, ny } */
    async setRegion(uid, input) {
      if (!enabled) throw new WeatherError('날씨 기능이 꺼져 있어요.', 404);
      let rec;
      if (typeof input?.region === 'string') { const g = regionGrid(input.region); if (!g) throw new WeatherError('지역을 다시 골라 주세요.'); rec = { ...g, id: input.region }; }
      else { const nx = Number(input?.nx), ny = Number(input?.ny); if (!validGrid(nx, ny)) throw new WeatherError('우리나라 안의 위치만 쓸 수 있어요.'); rec = { nx, ny, label: '내 위치' }; }
      await users.write(uid, 'weather', rec);
      return this.status(uid);
    },
    async clear(uid) { await users.write(uid, 'weather', null); return this.status(uid); },
    /** 그날 요약. 지역이 없거나 예보가 없으면 null */
    async day(uid, date) {
      if (!enabled) return null;
      const r = await read(uid); if (!r) return null;
      return dayWeather(await hoursFor(r.nx, r.ny), date, r.label);
    },
    /** 일정 시각 무렵 */
    async at(uid, iso) {
      if (!enabled) return null;
      const r = await read(uid); if (!r) return null;
      return atWeather(await hoursFor(r.nx, r.ny), iso, r.label);
    }
  };
}
