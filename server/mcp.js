// 때마침 MCP 서버(Streamable HTTP, 공식 SDK). Claude 앱 같은 MCP 클라이언트가 때마침 일정을 다룰 수 있게 합니다.
// 원칙은 앱과 같습니다: 일정 조회·일진 조회·후보 제안까지만 열고, 캘린더 추가(승인)는 때마침 화면에서만 합니다.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { runTool } from '../src/assistant/agent.js';
import { birthFromProfile } from '../src/content/meeting.js';

const json = obj => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], structuredContent: obj });
const fail = err => ({ content: [{ type: 'text', text: err.message }], isError: true });
const ISO = z.string().describe('ISO 8601 시각, 한국 시간대 포함. 예: 2026-12-01T14:00:00+09:00');

export function buildMcpServer({ schedule, today, persist, appUrl, profile = null, people = [], uid = 'local', gate = null }) {
  const server = new McpServer({ name: 'ttemachim', version: '0.1.0' }, {
    instructions: `때마침은 사주 흐름을 참고하는 일정 비서입니다. 시간을 제안하기 전에 list_events로 빈 시간을 확인하고, get_day_pillars 결과만 간지 근거로 쓰세요. propose_event는 후보를 올릴 뿐이고, 실제 추가는 사용자가 때마침 앱(${appUrl})에서 승인해야 일어납니다. 승인 전에는 일정이 잡혔다고 말하지 마세요. 운세는 참고용이며 결과를 장담하지 마세요.`
  });
  // gate가 문장을 돌려주면(무료 플랜, 너무 잦은 호출) 도구를 실행하지 않고 그 문장을 오류 결과로 돌려줍니다.
  const tool = (name, cfg, handler) => server.registerTool(name, cfg, async (...a) => {
    const block = gate ? await gate() : null;
    return block ? { content: [{ type: 'text', text: block }], isError: true } : handler(...a);
  });
  const call = (name, input) => runTool(schedule, { name, input }, { birth: birthFromProfile(profile), people, today: today(), uid });

  tool('today', {
    title: '오늘 날짜와 일진',
    description: '오늘(한국 날짜)과 그날의 연주·월주·일주를 돌려줍니다. 상대 날짜(다음 주 등)를 계산하기 전에 부르세요.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async () => { try { return json(call('get_day_pillars', { date: today() })); } catch (e) { return fail(e); } });

  tool('list_events', {
    title: '일정 보기',
    description: '주어진 기간의 때마침 캘린더 일정을 시작 시각 순으로 돌려줍니다.',
    inputSchema: { from: ISO, to: ISO },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ from, to }) => { try { return json(call('list_events', { from, to })); } catch (e) { return fail(e); } });

  tool('get_day_pillars', {
    title: '날짜의 일진',
    description: '한국 날짜(YYYY-MM-DD)의 연주·월주·일주를 돌려줍니다. 1900-02-05부터 2100-12-31까지.',
    inputSchema: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD') },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ date }) => { try { return json(call('get_day_pillars', { date })); } catch (e) { return fail(e); } });

  tool('get_tarot', {
    title: '타로',
    description: 'eventId가 없으면 오늘의 타로 한 장, 있으면 그 일정의 미팅 전 세 장(상황·조언·주의). 같은 날·같은 일정은 늘 같은 카드. 재미로 보는 참고입니다.',
    inputSchema: { eventId: z.string().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async input => { try { return json(call('get_tarot', input)); } catch (e) { return fail(e); } });

  tool('get_yearly_fortune', {
    title: '신년운세',
    description: '한 해 주제, 일·재물·사람·컨디션 네 줄, 절기 기준 12달 흐름, 미팅 잡기 좋은 달. year를 비우면 12월부터는 다음 해. 올해와 다음 해만.',
    inputSchema: { year: z.number().int().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async input => { try { return json(call('get_yearly_fortune', input)); } catch (e) { return fail(e); } });

  tool('convert_lunar', {
    title: '음력·양력 바꾸기',
    description: '한국 음력(한국천문연구원 기준)과 양력을 바꿉니다. date(양력 YYYY-MM-DD)를 주면 음력을, year·month·day(·leap)를 주면 양력을 돌려줍니다. 1900~2050년.',
    inputSchema: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), year: z.number().int().optional(), month: z.number().int().min(1).max(12).optional(), day: z.number().int().min(1).max(30).optional(), leap: z.boolean().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async input => { try { return json(call('convert_lunar', input)); } catch (e) { return fail(e); } });

  tool('get_meeting_advice', {
    title: '미팅 조언',
    description: '일정 하나의 미팅 카드(복장, 포인트 색, 대화 태도, 준비, 시간 주의)를 돌려줍니다. 일정 id를 주거나, 아직 없는 일정이면 title과 start를 주세요. 사용자가 때마침에 생년월일을 넣었으면 사주에 맞춘 색과 대화 팁이 붙습니다.',
    inputSchema: { eventId: z.string().optional(), title: z.string().max(100).optional(), start: ISO.optional(), kind: z.enum(['first', 'negotiation', 'presentation', 'internal', 'meal']).optional().describe('자리 성격: 첫 만남, 협상, 발표, 내부 회의, 식사') },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async input => { try { return json(call('get_meeting_advice', input)); } catch (e) { return fail(e); } });

  tool('get_daily_briefing', {
    title: '하루 브리핑',
    description: '한국 날짜(YYYY-MM-DD)의 하루 브리핑: 그날 입을 옷 한 벌, 일정별 한 줄 조언, 빠듯한 이동, 빈 시간.',
    inputSchema: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD') },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ date }) => { try { return json(call('get_daily_briefing', { date })); } catch (e) { return fail(e); } });

  tool('list_people', {
    title: '자주 만나는 사람',
    description: '사용자가 때마침에 등록해 둔 자주 만나는 사람(별칭과 id)을 돌려줍니다.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async () => { try { return json(call('list_people', {})); } catch (e) { return fail(e); } });

  tool('find_times_with', {
    title: '함께 만날 시간 찾기',
    description: '등록된 사람과 함께 만날 시간 후보(서로 다른 날 최대 3개)와 이유. 앞으로 10일 평일 9~18시, 사용자 일정과 겹치지 않는 시간만. 앞뒤 준비 여유와 점심시간으로 먼저 고르고, 같은 조건끼리만 사주로 가릅니다. 올리려면 propose_event에 personId와 함께 넘기세요.',
    inputSchema: { personId: z.string(), kind: z.enum(['first', 'negotiation', 'presentation', 'internal', 'meal']).optional(), durationMinutes: z.number().int().min(15).max(240).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async input => { try { return json(call('find_times_with', input)); } catch (e) { return fail(e); } });

  tool('propose_event', {
    title: '일정 후보 올리기',
    description: '일정 후보를 때마침 앱의 승인 카드로 올립니다. 캘린더는 바뀌지 않으며, 사용자가 앱에서 하나를 골라야 추가됩니다. 후보는 추천 순서로 1~5개.',
    inputSchema: {
      title: z.string().min(1).max(100),
      personId: z.string().optional().describe('등록된 사람과의 일정이면 list_people의 id'),
      durationMinutes: z.number().int().min(5).max(600),
      options: z.array(z.object({ start: ISO, reason: z.string().max(200).describe('이 시간을 고른 이유 한 줄') })).min(1).max(5)
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async input => {
    try {
      const r = call('propose_event', input);
      await persist();
      return json({ ...r, approveAt: appUrl, note: `승인 대기 중입니다. 사용자가 때마침 앱(${appUrl})의 대화 화면에서 시간을 골라야 캘린더에 들어갑니다.` });
    } catch (e) { return fail(e); }
  });

  tool('propose_move_event', {
    title: '일정 옮기기 제안',
    description: '이미 있는 일정을 다른 시간으로 옮기자는 승인 카드를 때마침 앱에 올립니다. 길이는 그대로이고, 사용자가 앱에서 고르기 전에는 바뀌지 않습니다. 다른 캘린더에서 가져온 일정은 옮길 수 없습니다.',
    inputSchema: {
      eventId: z.string().describe('list_events의 일정 id'),
      options: z.array(z.object({ start: ISO, reason: z.string().max(200) })).min(1).max(5)
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async input => {
    try { const r = call('propose_move_event', input); await persist(); return json({ ...r, approveAt: appUrl, note: `승인 대기 중입니다. 사용자가 때마침 앱(${appUrl})에서 골라야 옮겨집니다.` }); }
    catch (e) { return fail(e); }
  });

  tool('propose_cancel_event', {
    title: '일정 취소 제안',
    description: '이미 있는 일정을 취소하자는 승인 카드를 때마침 앱에 올립니다. 사용자가 앱에서 누르기 전에는 지워지지 않습니다. 다른 캘린더에서 가져온 일정은 취소할 수 없습니다.',
    inputSchema: { eventId: z.string(), reason: z.string().max(200).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async input => {
    try { const r = call('propose_cancel_event', input); await persist(); return json({ ...r, approveAt: appUrl, note: `승인 대기 중입니다. 사용자가 때마침 앱(${appUrl})에서 눌러야 취소됩니다.` }); }
    catch (e) { return fail(e); }
  });

  tool('list_pending_proposals', {
    title: '승인 대기 목록',
    description: '아직 사용자가 승인하지 않은 일정 후보를 돌려줍니다.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async () => json({ pending: schedule.pending() }));

  return server;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-session-id'
};

/**
 * /mcp 요청 처리. 요청마다 서버와 전송을 새로 만드는 무상태 방식입니다.
 * 접근 제어:
 *  1. authenticate가 있으면 Bearer 토큰을 요구하고, 토큰 주인의 저장 공간만 엽니다. 없거나 틀리면 401과 함께 보호 리소스 메타데이터 주소를 알려 줍니다(MCP 인증 규격).
 *  2. 없으면 내 컴퓨터 주소(Host)에서 온 요청만 받고 'local' 사용자로 엽니다.
 * @param {object} o
 * @param {(uid:string) => Promise<{schedule, persist}>} o.open 사용자 저장 공간 열기
 * @param {(bearer:string) => Promise<string|null>} [o.authenticate] 토큰 -> 사용자 아이디
 */
export function createMcpHandler({ open, today, appUrl, gate, authenticate, resolveKey, resourceMetadataUrl, scope = 'schedule', allowedHosts }) {
  /**
   * @param {string} [keyToken] 개인 MCP 주소(/mcp/k/<열쇠>)로 왔을 때의 열쇠
   */
  return async function handleMcp(req, res, keyToken) {
    const send = (code, msg, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...CORS, ...headers }); res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: msg }, id: null })); };
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    let uid;
    // 개인 MCP 주소(유료): 주소의 열쇠나 Bearer tmk_<열쇠>. 주소는 기록에 남기지 않아요.
    const key = keyToken !== undefined ? keyToken : bearer?.startsWith('tmk_') ? bearer.slice(4) : undefined;
    if (key !== undefined) {
      const r = resolveKey ? await resolveKey(key) : { uid: null };
      if (!r.uid) return keyToken !== undefined ? send(404, '없는 주소예요. 때마침 앱 설정 › 연동에서 주소를 다시 확인해 주세요.') : send(401, '열쇠가 맞지 않아요.', { 'www-authenticate': 'Bearer error="invalid_token"' });
      if (r.limited) return send(429, '1분에 60번까지 부를 수 있어요. 잠시 뒤에 다시 시도해 주세요.', { 'retry-after': '60' });
      if (r.blocked) return send(403, `유료 플랜이 끝나 개인 MCP 주소를 멈췄어요. 다시 구독하면 같은 주소로 이어져요: ${appUrl}/#settings`);
      uid = r.uid;
    } else if (authenticate) {
      uid = bearer ? await authenticate(bearer) : null;
      if (!uid) {
        const challenge = resourceMetadataUrl
          ? `Bearer resource_metadata="${resourceMetadataUrl}", scope="${scope}"${bearer ? ', error="invalid_token", error_description="The access token is missing, expired or revoked"' : ''}`
          : 'Bearer';
        return send(401, '인증이 필요합니다.', { 'www-authenticate': challenge });
      }
    } else if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
      return send(403, '내 컴퓨터에서만 접속할 수 있습니다. 외부에 열려면 로그인(OAuth)이나 TTEMACHIM_MCP_TOKEN을 설정하세요.');
    } else uid = 'local';
    if (req.method !== 'POST') return send(405, 'POST만 받습니다(무상태 모드).', { allow: 'POST' });
    const ctx = await open(uid);
    const server = buildMcpServer({ schedule: ctx.schedule, today, persist: () => ctx.persist(), appUrl, profile: ctx.profile, people: ctx.people, uid, gate: gate ? () => gate(uid) : null });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      ...(allowedHosts ? { allowedHosts, enableDnsRebindingProtection: true } : {})
    });
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) send(500, '서버 오류입니다.');
    }
  };
}
