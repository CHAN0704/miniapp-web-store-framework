import { BadRequestException, Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { lookup } from 'dns/promises';
import { isIP } from 'net';
import { request } from 'https';
import { PrismaService } from '../../prisma/prisma.service';
import { ReportUpstreamsDto, ReportUpstreamSlotDto } from './report-upstream.dto';

export const REPORT_UPSTREAM_SETTING = 'report.upstreams.encrypted';
type SlotName = 'primary' | 'backup';
type Kind = 'guard' | 'text' | 'image';
type Slot = ReportUpstreamSlotDto & { apiKey: string };
type Settings = { autoFailover: boolean; failoverAfterSeconds: number; primary: Slot; backup: Slot };
class UpstreamFailure extends Error {
  constructor(readonly reason: string) { super('UPSTREAM_UNAVAILABLE'); }
}

// Only globally routable destinations are accepted, including every DNS answer.
export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || b === 2))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  // Restrict IPv6 to global unicast; deny documentation, Teredo, 6to4 and mapped addresses.
  const v = address.toLowerCase();
  return isIP(v) === 6 && /^[23]/.test(v) && !/^2001:(?:0*:|db8:|0*2:|0*10:|0*20:)/.test(v) && !v.startsWith('2002:');
}
export function normalizeUpstreamUrl(value: string): string {
  try {
    const u = new URL(value.trim());
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || (u.port && u.port !== '443')
      || !host.includes('.') || (isIP(host) && !publicAddress(host)) || /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host)
      || /(?:^|\.)metadata\./.test(host) || /%(?:2f|5c|2e)|\\/i.test(u.pathname)) throw new Error();
    const path = u.pathname.replace(/\/+$/, '');
    if (/\/(?:responses|chat\/completions|models|images\/generations)$/.test(path)) throw new Error();
    u.pathname = path || '/v1';
    return u.toString().replace(/\/$/, '');
  } catch { throw new BadRequestException('请填写公网 HTTPS API 地址，例如 https://你的服务商/v1；不要填写具体接口路径或内网地址'); }
}

@Injectable()
export class ReportUpstreamService implements OnModuleInit {
  private logger = new Logger(ReportUpstreamService.name);
  private settings: Settings;
  private broken = false;
  private cooldown = new Map<string, number>();
  private last: { slot: SlotName; at: string } | null = null;
  private tests = new Map<string, any>();
  private probing = false;
  private nextProbeAt = 0;
  private mutation: Promise<unknown> = Promise.resolve();
  constructor(private config: ConfigService, private prisma: PrismaService) { this.settings = this.fromEnvironment(); }

  async onModuleInit() {
    const row = await this.prisma.setting.findUnique({ where: { key: REPORT_UPSTREAM_SETTING } });
    if (!row) return;
    try { this.settings = this.decrypt(row.value); }
    catch { this.broken = true; this.logger.error('REPORT_UPSTREAM_CONFIG_UNREADABLE'); }
  }
  private fromEnvironment(): Settings {
    const blank: Slot = { enabled: false, baseUrl: '', apiKey: '', model: '', imageModel: 'gpt-image-2', timeoutSeconds: 120 };
    return { autoFailover: true, failoverAfterSeconds: 60, primary: { ...blank, enabled: true,
      baseUrl: this.config.get('CODEX_REPORT_API_BASE') || '', apiKey: this.config.get('CODEX_REPORT_API_KEY') || '',
      model: this.config.get('CODEX_REPORT_MODEL') || '', imageModel: this.config.get('REPORT_IMAGE_MODEL') || 'gpt-image-2',
    }, backup: { ...blank } };
  }
  private key() {
    const value = this.config.get<string>('REPORT_UPSTREAM_ENCRYPTION_KEY') || '';
    if (value.length < 32) throw new ServiceUnavailableException('服务器尚未配置上游密钥加密密钥');
    return createHash('sha256').update(value).digest();
  }
  private encrypt(value: Settings) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    cipher.setAAD(Buffer.from(REPORT_UPSTREAM_SETTING));
    const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
  }
  private decrypt(value: string): Settings {
    const box = JSON.parse(value); if (box.v !== 1) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(box.iv, 'base64'));
    decipher.setAAD(Buffer.from(REPORT_UPSTREAM_SETTING)); decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
    const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'));
    if (!data.primary || !data.backup || typeof data.autoFailover !== 'boolean') throw new Error();
    return { ...data, failoverAfterSeconds: data.failoverAfterSeconds || 60 };
  }
  private complete(s: Slot) { return s.enabled && !!s.baseUrl && !!s.apiKey && !!s.model; }
  readiness() { return !this.broken && this.config.get('REPORT_GENERATION_ENABLED') === 'true'
    && (this.complete(this.settings.primary) || (this.settings.autoFailover && this.complete(this.settings.backup))); }
  disclosure() {
    const slots = [this.settings.primary, ...(this.settings.autoFailover ? [this.settings.backup] : [])].filter(s => this.complete(s));
    const hosts = [...new Set(slots.map(s => { try { return new URL(s.baseUrl).hostname; } catch { return ''; } }).filter(Boolean))];
    return hosts.length ? `第三方 AI 接口服务（当前主备域名：${hosts.join('、')}；服务异常时可能自动切换）` : '已配置的第三方 AI 接口服务';
  }
  view() {
    const view = (s: Slot, name: SlotName) => ({ enabled: s.enabled, baseUrl: s.baseUrl, model: s.model,
      imageModel: s.imageModel, timeoutSeconds: s.timeoutSeconds, hasKey: !!s.apiKey, keyMask: s.apiKey ? '••••••••' : '',
      temporarilyUnavailable: (this.cooldown.get(this.fingerprint(s, name, 'text')) || 0) > Date.now(), lastTest: this.tests.get(name) || null });
    return { autoFailover: this.settings.autoFailover, failoverAfterSeconds: this.settings.failoverAfterSeconds, primary: view(this.settings.primary, 'primary'), backup: view(this.settings.backup, 'backup'),
      lastUsed: this.last, configurationError: this.broken, encryptionReady: (this.config.get<string>('REPORT_UPSTREAM_ENCRYPTION_KEY') || '').length >= 32 };
  }
  private merge(input: ReportUpstreamSlotDto, previous: Slot): Slot {
    if (!input || typeof input.enabled !== 'boolean') throw new BadRequestException('上游配置不完整');
    let baseUrl = input.baseUrl.trim();
    if (baseUrl) baseUrl = normalizeUpstreamUrl(baseUrl);
    const key = input.apiKey?.trim();
    if (key && /[\s\x00-\x1f\x7f]/.test(key)) throw new BadRequestException('API Key 包含无效字符');
    if (baseUrl !== previous.baseUrl.replace(/\/$/, '') && !key && previous.apiKey) throw new BadRequestException('更换地址时请重新填写对应 API Key，避免旧密钥发送给其他服务商');
    const s: Slot = { enabled: input.enabled, baseUrl, apiKey: key || previous.apiKey, model: input.model.trim(), imageModel: input.imageModel.trim(), timeoutSeconds: input.timeoutSeconds };
    if (!Number.isInteger(s.timeoutSeconds) || s.timeoutSeconds < 30 || s.timeoutSeconds > 300) throw new BadRequestException('超时时间应在 30 至 300 秒之间');
    if (s.enabled && (!s.baseUrl || !s.apiKey || !s.model || !s.imageModel)) throw new BadRequestException('启用上游时请完整填写地址、密钥及模型');
    return s;
  }
  private async publicDestination(baseUrl: string) {
    const u = new URL(normalizeUpstreamUrl(baseUrl));
    let timer: ReturnType<typeof setTimeout>;
    try {
      const answers = await Promise.race([lookup(u.hostname, { all: true }), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new UpstreamFailure('DNS_TIMEOUT')), 5000);
      })]);
      if (!answers.length || answers.some(x => !publicAddress(x.address))) throw new BadRequestException('上游地址解析到内网或保留地址，已阻止连接');
      return { url: u, address: answers.find(x => x.family === 4) || answers[0] };
    } finally { clearTimeout(timer); }
  }
  private async persist(actorId: string, next: Settings, event: string) {
    for (const name of ['primary', 'backup'] as SlotName[]) if (next[name].enabled &&
      (next[name].baseUrl !== this.settings[name].baseUrl || !this.settings[name].enabled)) await this.publicDestination(next[name].baseUrl);
    const encrypted = this.encrypt(next);
    await this.prisma.$transaction(async tx => {
      await tx.setting.upsert({ where: { key: REPORT_UPSTREAM_SETTING }, create: { key: REPORT_UPSTREAM_SETTING, value: encrypted }, update: { value: encrypted } });
      await tx.reportAudit.create({ data: { actorId, event, detail: '管理员调整 AI 主备上游设置；密钥不回传、不写入审计' } });
    });
    this.settings = next; this.broken = false; this.cooldown.clear(); this.tests.clear(); this.last = null;
    return this.view();
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutation.then(fn); this.mutation = run.catch(() => {}); return run;
  }
  save(actorId: string, input: ReportUpstreamsDto) {
    if (!Number.isInteger(input.failoverAfterSeconds) || input.failoverAfterSeconds < 15 || input.failoverAfterSeconds > 180) throw new BadRequestException('延迟切换阈值应为 15 至 180 秒');
    return this.serial(() => this.persist(actorId, { autoFailover: input.autoFailover, failoverAfterSeconds: input.failoverAfterSeconds,
      primary: this.merge(input.primary, this.settings.primary), backup: this.merge(input.backup, this.settings.backup) }, 'UPSTREAM_UPDATED'));
  }
  swap(actorId: string) {
    return this.serial(() => {
      if (!this.complete(this.settings.backup)) throw new BadRequestException('请先配置并启用备用上游');
      return this.persist(actorId, { ...this.settings, primary: this.settings.backup, backup: this.settings.primary }, 'UPSTREAM_SWITCHED');
    });
  }
  private fingerprint(s: Slot, slot: SlotName, kind: Kind) { return createHash('sha256').update(JSON.stringify([s.baseUrl, s.apiKey, s.model, s.imageModel, slot, kind === 'image' ? 'image' : 'text'])).digest('hex'); }
  private async transport(slot: Slot, path: string, body: any, timeoutMs: number, maxBytes: number): Promise<Response> {
    const { url, address } = await this.publicDestination(slot.baseUrl);
    return new Promise((resolve, reject) => {
      let settled = false;
      let connectionTimer: ReturnType<typeof setTimeout>;
      const done = (error?: any, response?: Response) => {
        if (settled) return; settled = true; clearTimeout(timer); clearTimeout(connectionTimer); error ? reject(error) : resolve(response);
      };
      // Pin this connection to the validated address, preserving hostname/SNI and certificate verification.
      const req = request(new URL(url.toString().replace(/\/$/, '') + path), { method: 'POST', agent: false,
        lookup: ((host: string, options: any, cb: any) => options.all ? cb(null, [address]) : cb(null, address.address, address.family)) as any,
        headers: { Authorization: `Bearer ${slot.apiKey}`, 'Content-Type': 'application/json' },
      }, res => {
        const chunks: Buffer[] = []; let bytes = 0;
        res.on('data', chunk => {
          bytes += chunk.length;
          if (bytes > maxBytes) { done(new UpstreamFailure('RESPONSE_TOO_LARGE')); res.destroy(); req.destroy(); }
          else chunks.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          if (res.statusCode >= 300 && res.statusCode < 400) return done(new UpstreamFailure('REDIRECT_BLOCKED'));
          done(null, new Response(Buffer.concat(chunks), { status: res.statusCode, headers: { 'Content-Type': String(res.headers['content-type'] || '') } }));
        });
        res.on('error', () => done(new UpstreamFailure('NETWORK_ERROR')));
        res.on('aborted', () => done(new UpstreamFailure('NETWORK_ERROR')));
      });
      const timer = setTimeout(() => { done(new UpstreamFailure('TIMEOUT')); req.destroy(); }, timeoutMs);
      req.on('error', () => done(new UpstreamFailure('NETWORK_ERROR')));
      connectionTimer = setTimeout(() => { done(new UpstreamFailure('CONNECT_TIMEOUT')); req.destroy(); }, Math.min(8000, timeoutMs));
      req.on('socket', socket => socket.once('secureConnect', () => clearTimeout(connectionTimer)));
      req.end(JSON.stringify(body));
    });
  }
  async send(kind: Kind, payload: any, maxTimeout: number): Promise<Response> {
    if (!this.readiness()) throw new ServiceUnavailableException('AI 上游尚未配置或配置无法读取');
    // Capture an immutable settings snapshot for this request; an in-flight request never mixes keys and URLs.
    const current = this.settings;
    let slots = (['primary', ...(current.autoFailover ? ['backup'] : [])] as SlotName[]).filter(n => this.complete(current[n]));
    const available = slots.filter(n => (this.cooldown.get(this.fingerprint(current[n], n, kind)) || 0) <= Date.now());
    if (available.length) slots = available;
    for (let i = 0; i < slots.length; i++) {
      const name = slots[i], slot = current[name], stamp = this.fingerprint(slot, name, kind);
      try {
        const hasFallback = i < slots.length - 1;
        const deck = ['career_deck', 'slidemuse_design'].includes(payload.text?.format?.name);
        const timeout = Math.min(maxTimeout, Math.max(slot.timeoutSeconds, deck || kind === 'image' ? 300 : 0) * 1000, hasFallback ? current.failoverAfterSeconds * 1000 : Infinity);
        const response = await this.transport(slot, kind === 'image' ? '/images/generations' : '/responses',
          { ...payload, model: kind === 'image' ? slot.imageModel : slot.model }, timeout, kind === 'image' ? 30 * 1024 * 1024 : 500000);
        if (!response.ok) {
          const raw = await response.clone().text();
          // A policy refusal ends the request; never try another provider to bypass it.
          if ([400, 403].includes(response.status) && /content[_ -]?(?:policy|filter)|safety|违规|敏感|内容.*(?:拒绝|拦截)/i.test(raw)) return response;
          if ([402, 403, 429].includes(response.status) && /insufficient (?:account )?balance|insufficient_quota|余额不足/i.test(raw)) throw new UpstreamFailure('AI_BALANCE');
          if ([401, 402, 403, 404, 408, 409, 429].includes(response.status) || response.status >= 500) throw new UpstreamFailure(`HTTP_${response.status}`);
          return response;
        }
        const json = await response.clone().json().catch(() => { throw new UpstreamFailure('INVALID_JSON'); });
        if (json.error || (json.status && json.status !== 'completed')) throw new UpstreamFailure('INCOMPLETE');
        const text = json.output_text || (json.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
        const refusal = (json.output || []).some(o => (o.content || []).some(c => c.type === 'refusal'));
        if (kind !== 'image' && !text && !refusal) throw new UpstreamFailure('EMPTY_OUTPUT');
        if (kind === 'image' && !json.data?.[0]?.b64_json) throw new UpstreamFailure('EMPTY_IMAGE');
        this.cooldown.delete(stamp); this.last = { slot: name, at: new Date().toISOString() };
        if (kind === 'image') response.headers.set('x-report-image-model', slot.imageModel);
        return response;
      } catch (error: any) {
        const reason = error instanceof UpstreamFailure ? error.reason : error instanceof BadRequestException ? 'DESTINATION_BLOCKED' : 'NETWORK_ERROR';
        this.cooldown.set(stamp, Date.now() + 60000);
        this.logger.warn(`REPORT_UPSTREAM_FAILED slot=${name} kind=${kind} code=${reason}`);
        if (i === slots.length - 1) throw new Error(reason === 'AI_BALANCE' ? reason : 'NETWORK_ERROR');
        // No customer input, upstream body, URL credentials or key in logs/audit.
        this.logger.warn(`REPORT_UPSTREAM_FAILOVER kind=${kind} to=${slots[i + 1]}`);
      }
    }
    throw new Error('NETWORK_ERROR');
  }
  async test(actorId: string, name: SlotName, input: ReportUpstreamSlotDto) {
    if (this.probing || Date.now() < this.nextProbeAt) throw new BadRequestException('请等待当前测试完成，稍后再试');
    const slot = this.merge(input, this.settings[name]);
    if (!slot.baseUrl || !slot.apiKey || !slot.model) throw new BadRequestException('请填写完整地址、密钥和模型');
    this.probing = true; this.nextProbeAt = Date.now() + 3000;
    const start = Date.now(); let result: any;
    try {
      const response = await this.transport(slot, '/responses', { model: slot.model, store: false, tools: [], max_output_tokens: 200,
        instructions: 'Return only the JSON object {"result":"OK"}.',
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'Connection test. No customer data.' }] }],
        text: { format: { type: 'json_schema', name: 'connection_test', strict: true, schema: { type: 'object', additionalProperties: false, required: ['result'], properties: { result: { type: 'string' } } } } },
      }, 20000, 500000);
      const json: any = await response.json().catch(() => ({}));
      const text = json.output_text || (json.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
      let parsed: any; try { parsed = JSON.parse(text); } catch {}
      const ok = response.ok && !json.error && (!json.status || json.status === 'completed') && parsed?.result === 'OK';
      result = { ok, latencyMs: Date.now() - start, checkedAt: new Date().toISOString(), message: ok ? '连接及模型 JSON 输出正常' : /insufficient (?:account )?balance|insufficient_quota|余额不足/i.test(String(json?.error?.message || '')) ? '上游余额不足，请充值或切换可用线路' : `接口测试未通过（HTTP ${response.status}），请检查地址、密钥、余额与 Responses 模型支持` };
    } catch { result = { ok: false, latencyMs: Date.now() - start, checkedAt: new Date().toISOString(), message: '连接失败或超时，请检查公网 HTTPS 地址与服务商状态' }; }
    finally { this.probing = false; }
    this.tests.set(name, result);
    await this.prisma.reportAudit.create({ data: { actorId, event: 'UPSTREAM_TESTED', detail: `${name} 连接测试 ${result.ok ? '成功' : '失败'}，${result.latencyMs}ms；使用测试文字，无客户资料` } });
    return result;
  }
}
