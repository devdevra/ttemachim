// 한국 벽시계 시각 <-> UTC 변환. 표준시 변경(+8:30 시기)과 서머타임 이력은 실행 환경의 tz 데이터(Asia/Seoul)를 따릅니다.
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', hourCycle: 'h23', era: 'short',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
});

/** UTC epoch ms 시점의 서울 벽시계 값을 UTC로 읽은 epoch ms */
function wallMs(utcMs) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(new Date(utcMs))) p[type] = value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

/** UTC epoch ms 시점의 서울 UTC 오프셋(분) */
export function seoulOffsetMinutes(utcMs) {
  return Math.round((wallMs(utcMs) - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/**
 * 서울 벽시계(년, 월, 일, 시, 분) -> UTC epoch ms.
 * 서머타임 시작으로 존재하지 않는 시각은 뒤 오프셋으로, 끝나며 두 번 오는 시각은 앞선(서머타임) 쪽으로 해석합니다.
 */
export function seoulWallToUtc(y, mo, d, h = 0, mi = 0) {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let utc = wall - 9 * 3600e3;
  for (let i = 0; i < 3; i++) {
    const next = wall - seoulOffsetMinutes(utc) * 60000;
    if (next === utc) break;
    utc = next;
  }
  // 두 번 오는 시각: 한 시간 앞선 해석도 같은 벽시계가 되면 그쪽(먼저 오는 쪽)을 택합니다.
  const earlier = utc - 3600e3;
  if (wallMs(earlier) === wall) utc = earlier;
  return utc;
}
