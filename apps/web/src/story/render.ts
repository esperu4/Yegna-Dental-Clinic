/**
 * Turns the page templates (page.html, find.html) into HTML at build time, with the first state
 * already filled in, so every page reads fine before (and without) the script. What can change
 * later is marked for `scripts/story.ts`:
 *
 * - `[[key]]` is a fixed text, the same for the life of the page;
 * - `{{ path }}` is a live value from `view()`: the element gets `data-t` (which templates) and
 *   `data-i` (which list item), and the table of templates travels with the page as JSON;
 * - `<sc-for list="{{ list }}" as="x">` repeats its content; `data-if` shows or hides an element;
 *   `data-do` names the action a tap runs.
 */
import { type Values, fillIn, lookUp } from './view';

/** One thing to keep up to date: an attribute, the text, or whether the element shows. */
export type Template = [target: string, source: string];

const HOLE = /\{\{\s*([\w.@$]+)\s*\}\}/g;
const escapeHtml = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export class Renderer {
  readonly templates: Template[][] = [];
  private readonly ids = new Map<string, number>();
  private readonly values: Values;
  private readonly texts: Record<string, string>;

  constructor(values: Values, texts: Record<string, string>) {
    this.values = values;
    this.texts = texts;
  }

  render(source: string): string {
    const html = source.replace(/\s+/g, ' ').replace(/\[\[(\w+)\]\]/g, (_, key: string) => {
      const text = this.texts[key];
      if (text === undefined) throw new Error(`No text for [[${key}]]`);
      return escapeHtml(text);
    });
    let out = '';
    let at = 0;
    for (const m of html.matchAll(
      /<sc-for\s+list="\{\{\s*([\w.]+)\s*\}\}"\s+as="(\w+)"[^>]*>([\s\S]*?)<\/sc-for\s*>/g,
    )) {
      out += this.bind(html.slice(at, m.index), '');
      const [whole, list, alias, body] = m as unknown as [string, string, string, string];
      const own = body.replace(new RegExp(`\\{\\{\\s*${alias}\\.`, 'g'), '{{ @.');
      const items = lookUp(this.values, list) as unknown[];
      out += items.map((_, i) => this.bind(own, `${list}.${i}`)).join('');
      at = m.index + whole.length;
    }
    return out + this.bind(html.slice(at), '');
  }

  private mark(templates: Template[], item: string): string {
    const key = JSON.stringify(templates);
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.templates.push(templates) - 1;
      this.ids.set(key, id);
    }
    return ` data-t="${id}"${item && key.includes('@.') ? ` data-i="${item}"` : ''}`;
  }

  private bind(html: string, item: string): string {
    return html.replace(/<[^>]+>|[^<]+/g, (part) => {
      if (!part.includes('{{')) return part;
      if (!part.startsWith('<')) {
        const text = part.replace(HOLE, '{{$1}}');
        const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
        const value = escapeHtml(fillIn(middle!, this.values, item));
        return `${before}<span${this.mark([['text', middle!]], item)}>${value}</span>${after}`;
      }
      const live: Template[] = [];
      const tag = part.replace(/\s([\w-]+)="([^"]*\{\{[^"]*)"/g, (_, name: string, raw: string) => {
        const source = raw.replace(HOLE, '{{$1}}');
        const value = fillIn(source, this.values, item);
        if (name === 'data-do') return ` data-do="${escapeHtml(value)}"`;
        live.push([name === 'data-if' ? 'if' : name, source]);
        if (name === 'data-if') return value === 'true' ? '' : ' data-off';
        return value === '' && name === 'class' ? '' : ` ${name}="${escapeHtml(value)}"`;
      });
      return live.length ? tag.replace(/\/?>$/, (end) => this.mark(live, item) + end) : tag;
    });
  }
}
