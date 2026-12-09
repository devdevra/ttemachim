import test from 'node:test';
import assert from 'node:assert/strict';
import { holidaysOf, holidayName } from '../src/content/holidays.js';

// 기준: 한국천문연구원 2027년 달력 자료(astro.kasi.re.kr/kor/life/post/calendarData?year=2027, 자료 생성 2026-06-30)
test('2027년 공휴일이 한국천문연구원 표와 같다(대체공휴일 7개 포함 24일)', () => {
  const want = {
    '2027-01-01': '1월 1일',
    '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
    '2027-03-01': '3·1절',
    '2027-05-01': '노동절', '2027-05-03': '대체공휴일(노동절)', '2027-05-05': '어린이날', '2027-05-13': '부처님 오신 날',
    '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '대체공휴일(제헌절)',
    '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)', '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
    '2027-12-25': '기독탄신일', '2027-12-27': '대체공휴일(기독탄신일)'
  };
  assert.deepEqual(Object.fromEntries(holidaysOf(2027)), want);
  assert.equal(holidaysOf(2027).size, 24);
});

test('규정이 바뀐 2026-05-11 전 날짜는 답하지 않고, 평일은 null', () => {
  assert.equal(holidayName('2026-05-05'), null);
  assert.equal(holidayName('2026-12-25'), '기독탄신일');
  assert.equal(holidayName('2027-03-02'), null);
  assert.equal(holidayName('nope'), null);
});
