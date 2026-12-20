import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { access, chmod, mkdir, readFile, rename, writeFile } from 'fs/promises';
import { resolve, join, sep } from 'path';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { CareerDeck } from './career-ppt';
import { MuseDesign, validateMuseDesign } from './slidemuse-design';
import { CareerReport } from './codex-report.provider';

@Injectable()
export class ReportStorage {
  readonly root: string;
  private python: string;
  private renderer: string;
  constructor(private config: ConfigService) {
    this.root = resolve(this.config.get('REPORT_STORAGE_ROOT') || join(process.cwd(), 'private-reports'));
    const publicRoot = resolve(process.cwd(), 'uploads');
    if (this.root === publicRoot || this.root.startsWith(publicRoot + sep)) throw new Error('Report storage must be private');
    this.python = this.config.get('REPORT_PYTHON') || 'python3';
    this.renderer = join(process.cwd(), 'scripts', 'render-career-report.py');
  }
  versionDir(id: string) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new BadRequestException('无效报告编号');
    return join(this.root, 'versions', id);
  }
  attachmentPath(id: string) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new BadRequestException('无效附件编号');
    return join(this.root, 'attachments', `${id}.jpg`);
  }
  async ready() {
    try { await access(this.renderer); await this.run(['--check']); return true; } catch { return false; }
  }
  private run(args: string[], timeout = 45000, renderer = this.renderer): Promise<string> {
    return new Promise((resolvePromise, reject) => {
      const child = spawn(this.python, [renderer, ...args], { windowsHide: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '', error = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('RENDER_TIMEOUT')); }, timeout);
      child.stdout.on('data', d => { if (output.length < 20000) output += d.toString(); });
      child.stderr.on('data', d => { if (error.length < 1000) error += d.toString(); });
      child.on('error', () => { clearTimeout(timer); reject(new Error('RENDER_UNAVAILABLE')); });
      child.on('close', code => { clearTimeout(timer); code === 0 ? resolvePromise(output) : reject(new Error('RENDER_FAILED')); });
    });
  }
  async saveAttachment(id: string, buffer: Buffer) {
    const path = this.attachmentPath(id);
    await mkdir(join(this.root, 'attachments'), { recursive: true, mode: 0o700 });
    const temporary = path + '.source';
    await writeFile(temporary, buffer, { mode: 0o600 });
    await this.run(['--image', temporary, path]);
  }
  async render(id: string, report: CareerReport, cover?: Buffer, illustrations: Buffer[] = []) {
    const dir = this.versionDir(id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const figureCount = report.illustrations?.length || 0;
    if (figureCount > 3 || illustrations.length !== figureCount || illustrations.some(buffer => !buffer?.length)) throw new Error('ILLUSTRATION_MISSING');
    for (let index = 0; index < figureCount; index++) {
      const source = join(dir, `illustration-${index + 1}.source`);
      await writeFile(source, illustrations[index], { mode: 0o600 });
      await this.run(['--image', source, join(dir, `illustration-${index + 1}.jpg`)]);
    }
    if (report.design?.cover || report.design?.template) {
      if (!cover?.length) throw new Error('COVER_MISSING');
      const source = join(dir, 'cover.source');
      await writeFile(source, cover, { mode: 0o600 });
      await this.run(['--image', source, join(dir, 'cover-background.jpg')]);
    }
    const temporary = join(dir, 'content.json.tmp');
    await writeFile(temporary, JSON.stringify(report), { mode: 0o600 });
    await rename(temporary, join(dir, 'content.json'));
    const result = JSON.parse(await this.run(['--render', dir], 90000));
    for (const name of ['report.pdf', 'report.docx']) { await access(join(dir, name)); await chmod(join(dir, name), 0o600); }
    if (!Number.isInteger(result.pages) || result.pages < 1 || result.pages > 20) throw new Error('REPORT_PAGE_COUNT');
    return result.pages as number;
  }
  async renderDeck(id: string, deck: CareerDeck, art?: Buffer, detail?: Buffer) {
    const dir = this.versionDir(id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (art) {
      const src = join(dir, 'hero.source');
      await writeFile(src, art, { mode: 0o600 });
      await this.run(['--image', src, join(dir, 'hero.jpg')]);
    }
    if (detail) {
      const src = join(dir, 'detail.source');
      await writeFile(src, detail, { mode: 0o600 });
      await this.run(['--image', src, join(dir, 'detail.jpg')]);
    }
    await writeFile(join(dir, 'content.json'), JSON.stringify({ ...deck, hasArt: !!art, hasDetail: !!detail }), { mode: 0o600 });
    const result = JSON.parse(await this.run([dir, ...deck.photoIds.map(x => this.attachmentPath(x))], 120000,
      join(process.cwd(), 'scripts', 'render-career-ppt.py')));
    if (result.pages !== deck.slides.length + 1) throw new Error('REPORT_PAGE_COUNT');
    // Explicit opt-in for a locally installed SlideMuse exporter. Keys stay with
    // the existing provider; this bridge only sees trusted files in this version.
    const slideMuseMode = this.config.get<string>('PPT_SLIDEMUSE_MODE') || 'off';
    if (!['off', 'audit', 'export'].includes(slideMuseMode)) throw new Error('REPORT_EXPORT_CONFIG');
    if (slideMuseMode !== 'off') {
      const root = this.config.get<string>('PPT_SLIDEMUSE_ROOT');
      const office = this.config.get<string>('PPT_SLIDEMUSE_OFFICE');
      if (!root || slideMuseMode === 'export' && !office) throw new Error('REPORT_EXPORT_CONFIG');
      await this.run([dir, '--root', root, ...(office ? ['--office', office] : []),
        ...(slideMuseMode === 'export' ? ['--activate'] : [])], 240000,
        join(process.cwd(), 'scripts', 'slidemuse-export.py'));
      if (slideMuseMode === 'export') {
        // Regenerate previews from the rebuilt paid PDF so paid and preview files agree.
        await this.run(['--previews', dir], 45000,
          join(process.cwd(), 'scripts', 'slidemuse-previews.py'));
      }
    }
    for (const file of ['report.pdf','report.pptx',...deck.slides.map((_, i) => 'preview-' + (i + 1) + '.png'), 'preview-' + result.pages + '.png']) await chmod(join(dir, file), 0o600);
    return result.pages as number;
  }

  museEnabled() { return this.config.get('PPT_SLIDEMUSE_GENERATION') === 'true'; }
  async museReady() {
    const root = this.config.get<string>('PPT_SLIDEMUSE_ROOT');
    const office = this.config.get<string>('PPT_SLIDEMUSE_OFFICE');
    if (!root || !office) throw new Error('REPORT_EXPORT_CONFIG');
    await access(join(root, 'scripts', 'build_editable_ppt.py'));
    await access(office);
  }
  async museJson(id: string, name: 'draft' | 'design' | 'receipt', value?: unknown): Promise<any> {
    const dir = join(this.versionDir(id), 'slidemuse-ai');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, name + '.json');
    if (value === undefined) { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return undefined; } }
    await writeFile(path + '.tmp', JSON.stringify(value), { mode: 0o600 });
    await rename(path + '.tmp', path);
  }
  async renderMuseDeck(id: string, deck: CareerDeck, design: MuseDesign,
    generate: (index: number) => Promise<{ buffer: Buffer; model: string | null; requestedModel: string; requestId: string | null; prompt: string }>,
    progress: (done: number, total: number) => Promise<void>, priorId?: string) {
    await this.museReady();
    validateMuseDesign(design, deck);
    const dir = this.versionDir(id), work = join(dir, 'slidemuse-ai');
    await mkdir(work, { recursive: true, mode: 0o700 });
    await writeFile(join(dir, 'content.json'), JSON.stringify(deck), { mode: 0o600 });
    await writeFile(join(work, 'plan.json'), JSON.stringify(design), { mode: 0o600 });
    let next = 0, done = 0, failure: unknown;
    const started = Date.now();
    const digest = (x: Buffer | string) => createHash('sha256').update(x).digest('hex');
    const worker = async () => {
      while (!failure && next < design.pages.length) {
        const index = next++, key = digest(JSON.stringify([design.style, design.pages[index], deck.author]));
        const file = 'page-' + (index + 1);
        try {
          let cached = false;
          for (const candidate of [work, ...(priorId ? [join(this.versionDir(priorId), 'slidemuse-ai')] : [])]) {
            try {
              const receipt = JSON.parse(await readFile(join(candidate, file + '.json'), 'utf8'));
              const bytes = await readFile(join(candidate, file + '.source'));
              if (receipt.inputHash !== key || receipt.sourceHash !== digest(bytes) || receipt.origin !== 'image-api') continue;
              if (candidate !== work) {
                await writeFile(join(work, file + '.source'), bytes, { mode: 0o600 });
                await writeFile(join(work, file + '.json'), JSON.stringify({ ...receipt, reusedFrom: priorId }), { mode: 0o600 });
              }
              cached = true; break;
            } catch { /* Missing or corrupt cache is regenerated, never delivered. */ }
          }
          if (!cached) {
            if (Date.now() - started > 20 * 60 * 1000) throw new Error('IMAGE_JOB_TIMEOUT');
            const result = await generate(index);
            if (!result.buffer?.length) throw new Error('IMAGE_EMPTY');
            await writeFile(join(work, file + '.prompt.txt'), result.prompt, { mode: 0o600 });
            await writeFile(join(work, file + '.source.tmp'), result.buffer, { mode: 0o600 });
            await rename(join(work, file + '.source.tmp'), join(work, file + '.source'));
            await writeFile(join(work, file + '.json'), JSON.stringify({ origin: 'image-api', inputHash: key,
              sourceHash: digest(result.buffer), promptHash: digest(result.prompt), model: result.model,
              requestedModel: result.requestedModel, requestId: result.requestId, createdAt: new Date().toISOString() }), { mode: 0o600 });
          }
          await progress(++done, design.pages.length);
        } catch (error) { failure = error; }
      }
    };
    // At most two paid image calls, including in-flight calls on failure.
    await Promise.all([worker(), worker()]);
    if (failure) throw failure;
    const root = this.config.get<string>('PPT_SLIDEMUSE_ROOT'), office = this.config.get<string>('PPT_SLIDEMUSE_OFFICE');
    const result = JSON.parse(await this.run([dir, '--root', root, '--office', office,
      ...deck.photoIds.map(x => this.attachmentPath(x))], 240000, join(process.cwd(), 'scripts', 'render-slidemuse-ppt.py')));
    if (result.pages !== design.pages.length) throw new Error('REPORT_PAGE_COUNT');
    return result.pages as number;
  }
  async content(id: string): Promise<CareerReport> { return JSON.parse(await readFile(join(this.versionDir(id), 'content.json'), 'utf8')); }
}
