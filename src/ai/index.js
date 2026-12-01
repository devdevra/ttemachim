// 모델 연결 진입점. 새 모델 종류는 여기 한 곳에 추가합니다.
// 공통 형식: complete({ system, messages, tools }) -> { text, toolCalls, stop, providerContent, usage }
//   messages: { role:'user', text } | { role:'assistant', text, toolCalls, providerContent } | { role:'tool', results:[{ id, output, isError }] }
//   tools:    { name, description, parameters(JSON Schema) }
import { createClaudeProvider } from './claude.js';
import { createOpenAICompatibleProvider, PRESETS } from './openai-compatible.js';
import { createDemoProvider } from './demo.js';
import { createOpenAIResponsesProvider } from './openai-responses.js';

export const PROVIDER_KINDS = Object.freeze(['demo', 'claude', 'openai', ...Object.keys(PRESETS)]);

export function createProvider(cfg) {
  if (cfg.kind === 'demo') return createDemoProvider(cfg);
  if (cfg.kind === 'claude') return createClaudeProvider(cfg);
  if (cfg.kind === 'openai') return createOpenAIResponsesProvider(cfg);
  if (cfg.kind in PRESETS) return createOpenAICompatibleProvider({ ...cfg, preset: cfg.kind });
  throw new TypeError(`알 수 없는 모델 종류: ${cfg.kind}`);
}

/** 화면에는 키 끝 4자리만 보여 줍니다. */
export const maskKey = key => (key && key.length >= 8 ? `····${key.slice(-4)}` : '····');
