import { FIELDS, MAX_TITLE, lengthOf, partTitles, type CaptionError, type CaptionLanguage, type Captions, type Facts, type Lang } from '../lib/captions';

interface Turnstile { render(el: HTMLElement, o: object): string; execute(id: string): void; reset(id: string): void }
declare global { interface Window { turnstile?: Turnstile } }
interface Hooks { language: () => CaptionLanguage; /** How many YouTube parts are chosen; more than one if the versions differ */ parts: () => number[]; update: () => void; problem: (text: string) => void; say: (text: string) => void }

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
// The test key only works with the test secret, so it is used only in development
const SITE_KEY: string = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || (import.meta.env.DEV ? '1x00000000000000000000AA' : '');
const MANUAL = 'You can still write your own text and export your files.';
const MESSAGES: Record<CaptionError | 'offline', string> = {
  bad_input: 'Something in the form is too long or empty. Shorten it and try again.',
  not_human: "We couldn't check that you're a person. Reload the page, or turn off your ad blocker here, then try again.",
  busy: `The free AI service is busy or out of turns. Try again in a minute. ${MANUAL}`,
  unavailable: `Writing captions isn't set up or isn't working right now. ${MANUAL}`,
  failed: 'The AI gave us an answer we couldn\'t trust. Try again, or add a little more detail.',
  offline: `We couldn't connect. Check your internet, then try again. ${MANUAL}`,
};
const NAMES: Record<Lang, string> = { es: 'Spanish', en: 'English' };

export class CaptionWriter {
  busy = false;
  private edited = false;
  private widget: string | null = null;
  private script: Promise<void> | null = null;
  private token: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null;
  private asked = () => {};
  constructor(private hooks: Hooks) {}
  get done() { return $('[data-results]').childElementCount > 0; }

  /** Loads the bot check only once someone reaches this step. */
  prepare() {
    this.drawParts();
    if (SITE_KEY) this.loadScript().catch(() => { /* Reported when they press the button */ });
  }
  clear() { $('[data-results]').replaceChildren(); this.edited = false; }

  async write() {
    if (this.busy) return;
    const facts = Object.fromEntries(FIELDS.map((f) => [f, $<HTMLInputElement>(`[data-fact=${f}]`).value.trim()])) as Facts;
    if (!FIELDS.some((f) => facts[f])) { this.hooks.problem('Fill in at least the artist or the song first.'); $('[data-fact=artist]').focus(); return; }
    if (this.edited && !confirm('Replace the text you edited?')) return;
    if (!SITE_KEY) return this.hooks.problem(MESSAGES.unavailable);
    this.busy = true; this.hooks.problem(''); this.hooks.update(); this.hooks.say('Writing captions');
    let error: keyof typeof MESSAGES | null = null;
    try {
      const token = await this.check().catch(() => null);
      if (!token) error = navigator.onLine ? 'not_human' : 'offline';
      else {
        const response = await fetch('/api/captions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ facts, language: this.hooks.language(), token }), signal: AbortSignal.timeout(55_000) });
        const body = await response.json().catch(() => null) as Captions & { error?: CaptionError } | null;
        if (response.ok && body) this.show(body);
        else error = body?.error && body.error in MESSAGES ? body.error : 'unavailable';
      }
    } catch { error = 'offline'; }
    this.busy = false; this.hooks.update();
    if (error) this.hooks.problem(MESSAGES[error]); else this.hooks.say('Your captions are ready');
  }

  private loadScript() {
    return this.script ??= new Promise<void>((resolve, reject) => {
      const s = Object.assign(document.createElement('script'), { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true });
      s.onload = () => resolve();
      s.onerror = () => { this.script = null; s.remove(); reject(new Error('Bot check blocked')); };
      document.head.append(s);
    });
  }
  /** Every request needs a fresh token, because each one works only once. */
  private async check(): Promise<string> {
    await this.loadScript();
    const api = window.turnstile!;
    const token = new Promise<string>((resolve, reject) => {
      this.token = { resolve, reject };
      const giveUp = () => reject(new Error('Bot check timed out'));
      let timer = setTimeout(giveUp, 60_000);
      // Ticking the box takes a person longer, so start the clock again
      this.asked = () => { clearTimeout(timer); timer = setTimeout(giveUp, 180_000); };
    });
    if (this.widget) api.reset(this.widget);
    else this.widget = api.render($('[data-human]'), {
      sitekey: SITE_KEY, execution: 'execute', appearance: 'interaction-only', theme: document.documentElement.dataset.theme ?? 'auto',
      callback: (t: string) => this.token?.resolve(t), 'error-callback': () => { this.token?.reject(new Error('Bot check failed')); return true; },
      // Sometimes people have to tick a box, which could be out of view
      'before-interactive-callback': () => {
        this.asked(); this.hooks.problem('Tick the box to show you\'re a person.'); this.hooks.say('Tick the box to show you\'re a person');
        $('[data-human]').scrollIntoView({ block: 'center' });
      },
      'after-interactive-callback': () => this.hooks.problem(''),
    });
    api.execute(this.widget);
    return token;
  }

  private show(captions: Captions) {
    const langs = (Object.keys(captions) as Lang[]).filter((l) => l in NAMES);
    $('[data-results]').replaceChildren(...langs.map((lang) => {
      const c = captions[lang]!, card = $<HTMLTemplateElement>('[data-caption-card]').content.firstElementChild!.cloneNode(true) as HTMLElement;
      const field = (name: string) => card.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-caption=${name}]`)!;
      card.dataset.lang = lang; card.setAttribute('aria-label', `${NAMES[lang]} captions`);
      card.querySelector('h3')!.textContent = NAMES[lang];
      field('title').value = c.title; field('description').value = c.description; field('hashtags').value = c.hashtags.join(' ');
      for (const name of ['title', 'description', 'hashtags']) field(name).lang = lang;
      const count = () => { const n = lengthOf(field('title').value); card.querySelector('[data-count]')!.textContent = `${n} of ${MAX_TITLE}`; };
      card.addEventListener('input', () => {
        // The title box wraps on small screens but is still one line of text
        if (/\n/.test(field('title').value)) field('title').value = field('title').value.replace(/\s*\n\s*/g, ' ');
        this.edited = true; count(); this.drawParts(); });
      card.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLButtonElement>('[data-copy]');
        if (!b) return;
        const what = b.dataset.copy!;
        void this.copy(b, what === 'all' ? [field('description').value, field('hashtags').value].map((t) => t.trim()).filter(Boolean).join('\n\n') : what === 'part' ? b.parentElement!.querySelector('span')!.textContent! : field(what).value);
      });
      count();
      return card;
    }));
    this.edited = false; this.drawParts();
    $('[data-results]').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  private drawParts() {
    for (const card of document.querySelectorAll<HTMLElement>('[data-results] > *')) {
      const lang = card.dataset.lang as Lang, title = card.querySelector<HTMLInputElement>('[data-caption=title]')!.value;
      const all = this.hooks.parts().flatMap((n) => partTitles(title, n, lang));
      card.querySelector<HTMLElement>('[data-parts]')!.hidden = !all.length;
      card.querySelector('[data-part-list]')!.replaceChildren(...all.map((t) => {
        const li = document.createElement('li'), text = Object.assign(document.createElement('span'), { textContent: t, lang });
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Copy' });
        b.dataset.copy = 'part'; b.setAttribute('aria-label', `Copy: ${t}`);
        li.append(text, b);
        return li;
      }));
    }
  }
  private async copy(button: HTMLButtonElement, text: string) {
    try { await navigator.clipboard.writeText(text); } catch { return this.hooks.problem("Your browser didn't let us copy. Select the text and copy it yourself."); }
    this.hooks.say('Copied');
    button.dataset.text ??= button.textContent!;
    button.textContent = 'Copied';
    setTimeout(() => (button.textContent = button.dataset.text!), 1600);
  }
}
