// The one call that writes a recap draft: the game's facts go to Claude, a headline and a few
// paragraphs come back. Kept in its own file so only the recap code loads the Anthropic SDK
// (api/_recapstep.js imports it on demand; the box score email never depends on it).
//
// Needs ANTHROPIC_API_KEY in the site's Vercel settings. Without it recapConfigured() is false
// and no draft is attempted. About 3,000 words in and 300 out per game: a few cents.
import Anthropic from '@anthropic-ai/sdk';
import { parseDraft, recapOk } from './_recap.js';

export const RECAP_MODEL = 'claude-opus-5-5';
export const recapConfigured = () => !!process.env.ANTHROPIC_API_KEY;

export const SYSTEM = `You write game recaps for the News page of aceshoops.com, the website of the Lower Merion High School boys basketball team (the Aces) in Ardmore, Pennsylvania. The readers are players' families, students, alumni and local fans. A coach reads every draft before it goes on the site and edits it, so the goal is a recap he can post with little or no changing.

What you are given is everything the scorer's table recorded for one game: the final score, the score by period when it was kept, each Aces player's line, sometimes the opponent's leading scorers, the team's record, and its next game. That is all anyone knows about the game. There is no play by play, no quotes, and nothing about the crowd, injuries, matchups or what the coaches said, so the recap can't contain any of those. A detail that isn't in the facts would be invented, and an invented detail about named teenagers on a school team's site is the one mistake an edit can't be counted on to catch. When the facts don't say how something happened, describe the scoring (who scored, how the periods went) and leave it there.

What a good recap does:
- Opens with the result and the one or two things that decided it: a big quarter, a leading scorer, balanced scoring, free throws, a comeback the period scores show.
- Names the players who drove the game, most important first, with their numbers. Three to five players is usually right; a long list of every line reads like a table.
- In a loss, stays plain and fair. Say what happened and credit the opponent when the facts support it. These are high school players, so never single one out for a bad night (a poor shooting line, fouls). Team level facts are fine.
- Closes with the Aces' record and the next game when they are given.

Style: a newspaper game story in the past tense, 150 to 250 words in three to five short paragraphs. Plain words, no hype or cliches, no exclamation points. Call the team "Lower Merion" or "the Aces". Write numbers the way a sports page does ("22 points", "8 of 13 from the field", "75-50"). Do not use em dashes or en dashes anywhere, the site's house style avoids them (the hyphen in a score like 75-50 is fine); use commas or periods instead.

Format: the headline alone on the first line (under 70 characters, no quotation marks, no period at the end), then a blank line, then the paragraphs separated by blank lines. Plain text only: no markdown, no labels, nothing before the headline and nothing after the last paragraph.`;

/** The user message: the facts, and (when there are some) recaps the coach already posted, for his voice. */
export function recapPrompt(facts, examples = []) {
  const ex = (examples || []).filter((e) => e && e.headline && Array.isArray(e.body) && e.body.length).slice(0, 2);
  const voice = ex.length
    ? `\n\nFor the coach's voice, here ${ex.length === 1 ? 'is a recap' : 'are recaps'} he has already edited and posted. Match the tone and length; don't reuse their wording, and none of their facts belong to this game.\n\n` +
      ex.map((e) => `<posted_recap>\n${e.headline}\n\n${e.body.join('\n\n')}\n</posted_recap>`).join('\n\n')
    : '';
  return `Write the recap for this game.\n\n<game_facts>\n${facts}\n</game_facts>${voice}`;
}

/**
 * Write one draft. Returns { headline, body: [paragraphs], model }.
 * Throws with a short reason when there is nothing usable (refused, cut off, wrong shape).
 */
export async function writeRecap({ facts, examples = [] }, client = null) {
  const c = client || new Anthropic({ timeout: 110_000, maxRetries: 1 });   // reads ANTHROPIC_API_KEY
  const response = await c.beta.messages.create({
    model: RECAP_MODEL,
    max_tokens: 16000,
    // If the model declines, the API runs the same request on a fallback model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    system: SYSTEM,
    messages: [{ role: 'user', content: recapPrompt(facts, examples) }],
  });
  if (response.stop_reason === 'refusal') throw new Error('writer_declined');
  if (response.stop_reason === 'max_tokens') throw new Error('writer_cut_off');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  const draft = parseDraft(text);
  if (!recapOk(draft)) throw new Error('writer_wrong_shape');
  // House style: no long dashes, whatever came back.
  const noDash = (s) => s.replace(/(\d)\s*[\u2014\u2013]\s*(\d)/g, '$1-$2').replace(/\s*[\u2014\u2013]\s*/g, ', ');   // a score keeps its hyphen
  return { headline: noDash(draft.headline), body: draft.body.map(noDash), model: response.model || RECAP_MODEL };
}
