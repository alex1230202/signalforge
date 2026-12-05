/** Shared domain contracts and strict validation. Safe to import in a browser. */
export const APP_VERSION = '1.1.0';
export const ENGINE_VERSION = '1.0.0';
export const DEFAULT_CONFIG = Object.freeze({
  modulation: 'QPSK', channel: 'AWGN', bits: 200000, seed: 2026,
  snrStart: 0, snrEnd: 12, snrStep: 2, phase: 0,
});
export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; }
}
function object(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('需要 JSON 对象');
  const unknown = Object.keys(value).filter(k => !keys.includes(k));
  if (unknown.length) throw new ValidationError('未知字段: ' + unknown.join(', '));
  return value;
}
function number(value, name, min, max, integer = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new ValidationError(name + ' 必须是 ' + min + ' 至 ' + max + ' 之间的' + (integer ? '整数' : '数字'));
  }
  return value;
}
function text(value, name, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new ValidationError(name + ' 长度必须为 ' + (required ? 1 : 0) + ' 至 ' + max + ' 个字符');
  return required ? value.trim() : value;
}
export function validateConfig(value) {
  const v = object(value, Object.keys(DEFAULT_CONFIG));
  if (!['BPSK', 'QPSK', '16QAM'].includes(v.modulation)) throw new ValidationError('调制方式无效');
  if (!['AWGN', 'Rayleigh'].includes(v.channel)) throw new ValidationError('信道类型无效');
  const config = {
    modulation: v.modulation, channel: v.channel,
    bits: number(v.bits, '比特数', 10000, 2000000, true),
    seed: number(v.seed, '随机种子', 0, 4294967295, true),
    snrStart: number(v.snrStart, '起始 Eb/N₀', -4, 24),
    snrEnd: number(v.snrEnd, '结束 Eb/N₀', -4, 24),
    snrStep: number(v.snrStep, '扫描步长', 0.5, 8),
    phase: number(v.phase, '残余相位', -45, 45),
  };
  if (config.snrEnd < config.snrStart) throw new ValidationError('结束信噪比不能小于起始值');
  const n = snrValues(config).length;
  if (n > 33 || n * config.bits > 24000000) throw new ValidationError('最多 33 个扫描点，总计算量不超过 2400 万 bit');
  return config;
}
export const configSchema = { parse: validateConfig };
export const projectSchema = { parse(value) {
  const v = object(value, ['name', 'description']);
  return { name: text(v.name, '项目名称', 80, true), description: text(v.description ?? '', '项目说明', 1000).trim() };
} };
export const runSchema = { parse(value) {
  const v = object(value, ['name', 'projectId', 'config', 'notes']);
  return { name: text(v.name, '实验名称', 100, true), projectId: text(v.projectId, '项目编号', 80, true), config: validateConfig(v.config), notes: text(v.notes ?? '', '笔记', 5000) };
} };
export const patchRunSchema = { parse(value) {
  const v = object(value, ['name', 'notes', 'starred']), out = {};
  if (v.name !== undefined) out.name = text(v.name, '实验名称', 100, true);
  if (v.notes !== undefined) out.notes = text(v.notes, '笔记', 5000);
  if (v.starred !== undefined) { if (typeof v.starred !== 'boolean') throw new ValidationError('收藏字段必须为布尔值'); out.starred = v.starred; }
  return out;
} };
export function snrValues(config) {
  if (!Number.isFinite(config.snrStep) || config.snrStep <= 0 || !Number.isFinite(config.snrStart) || !Number.isFinite(config.snrEnd)) return [];
  const n = Math.floor((config.snrEnd - config.snrStart) / config.snrStep + 1e-8) + 1;
  return Array.from({ length: Math.max(0, Math.min(1000, n)) }, (_, i) => Math.round((config.snrStart + i * config.snrStep) * 1e8) / 1e8);
}
