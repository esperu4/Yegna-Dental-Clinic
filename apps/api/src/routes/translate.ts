/**
 * POST /translate: an Amharic suggestion for a procedure or holiday name the Doctor typed in
 * English, via Workers AI, or null; always editable. Doctor only: Staff never type there, and it
 * caps who spends the Workers AI allowance. Patient text is never sent.
 */
import { Hono } from 'hono';
import { translateRequest } from '@yegna/shared';
import { type AppEnv, fail, parseBody } from '../lib/http.ts';
import { requireDevice, requireDoctor } from '../lib/session.ts';

export const translateRoutes = new Hono<AppEnv>();

translateRoutes.post('/translate', requireDevice, requireDoctor, async (c) => {
  const body = await parseBody(c, translateRequest);
  if (!body) return fail(c, 400, 'bad_request');
  if (!c.env.AI) return c.json({ text: null });
  try {
    const out = (await c.env.AI.run('@cf/meta/m2m100-1.2b', {
      text: body.text,
      source_lang: 'en',
      target_lang: 'am',
    })) as { translated_text?: string };
    return c.json({ text: out.translated_text?.trim() || null });
  } catch (err) {
    console.error('translate_failed', err instanceof Error ? err.name : 'unknown');
    return c.json({ text: null });
  }
});
