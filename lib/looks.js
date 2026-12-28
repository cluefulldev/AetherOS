// How an Aether tab in Build looks, what it can do, and how its AI behaves. Only plain values, never CSS or code.
import { Bad, GONE, need } from './track.js';

export const LOOK = {
  a: '#1a1020', b: '#43243a', accent: '#f0b48f', mine: '#6a3d47', ink: '', // two background colours, highlights, the person's messages, text ('' picks a readable one)
  ground: 'colors', shade: 60, solid: 92, blur: 18, glow: true, font: 'system', size: 14, style: 'bubbles', wide: false, round: 16, hello: '',
  tools: { mic: true, attach: true, model: true, read: true, prompts: true, slash: true, steps: true }, say: false,
  prompts: [{ name: 'What is in here?', text: 'Look around in this folder and tell me in a few sentences what it is.', send: true }, { name: 'What next?', text: 'What should I do next here? Give me three short ideas.', send: true }],
  ai: { model: '', effort: '', personality: '' },
};
const FONTS = ['system', 'rounded', 'serif', 'mono'], STYLES = ['bubbles', 'plain', 'cards'], EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x, max) => x.trim().slice(0, max);

// Takes only known values. Anything else keeps its old value.
export function cleanLook(change, old = LOOK) {
  need(isMap(change), 'Bad request.');
  const color = (k) => /^#[0-9a-f]{6}$/i.test(change[k]) || (k === 'ink' && change[k] === '') ? change[k].toLowerCase() : old[k];
  const flag = (x, was) => typeof x === 'boolean' ? x : was, one = (k, list) => list.includes(change[k]) ? change[k] : old[k];
  const between = (k, low, high) => Number.isFinite(change[k]) ? Math.min(high, Math.max(low, change[k])) : old[k];
  const tools = isMap(change.tools) ? change.tools : {}, ai = isMap(change.ai) ? change.ai : {};
  return {
    a: color('a'), b: color('b'), accent: color('accent'), mine: color('mine'), ink: color('ink'),
    ground: GONE.includes(change.ground) ? LOOK.ground : typeof change.ground === 'string' && /^[\w-]{1,60}(\.jpg)?$/.test(change.ground) ? change.ground : old.ground,
    shade: between('shade', 0, 95), solid: between('solid', 10, 100), blur: between('blur', 0, 60), glow: flag(change.glow, old.glow), font: one('font', FONTS), size: between('size', 11, 22),
    style: one('style', STYLES), wide: flag(change.wide, old.wide), round: between('round', 0, 28), hello: typeof change.hello === 'string' ? text(change.hello, 120) : old.hello,
    tools: Object.fromEntries(Object.keys(LOOK.tools).map((k) => [k, flag(tools[k], old.tools[k])])), say: flag(change.say, old.say),
    prompts: Array.isArray(change.prompts) ? change.prompts.filter((p) => typeof p?.text === 'string' && p.text.trim()).slice(0, 12).map((p) => ({ name: text(String(p.name ?? ''), 40) || text(p.text, 30), text: text(p.text, 4000), send: p.send !== false })) : old.prompts,
    ai: {
      model: typeof ai.model === 'string' && /^[\w.:[\]/-]{0,80}$/.test(ai.model) && !ai.model.startsWith('-') ? ai.model : old.ai.model,
      effort: EFFORTS.includes(ai.effort) ? ai.effort : old.ai.effort, personality: typeof ai.personality === 'string' ? text(ai.personality, 3000) : old.ai.personality,
    },
  };
}

// The options Claude Code or Codex starts with. args: those of a skill, which keep their place.
export function aiArgs(kind, { model, effort, personality }, args = []) {
  if (kind === 'codex') {
    // Codex takes these instructions once, so the memory and the personality go in together.
    const key = 'developer_instructions=', had = args.findIndex((a) => a.startsWith(key));
    if (personality && had > 0) return aiArgs(kind, { model, effort }, args.with(had, key + JSON.stringify(`${JSON.parse(args[had].slice(key.length))}\n\n${personality}`)));
    return [...args, ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort === 'max' ? 'xhigh' : effort}"`] : []), ...(personality ? ['-c', key + JSON.stringify(personality)] : [])];
  }
  const at = args.indexOf('--append-system-prompt'), mine = [...args];
  if (personality) at < 0 ? mine.push('--append-system-prompt', personality) : mine[at + 1] = `${mine[at + 1]}\n\n${personality}`;
  return [...mine, ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
}

export const ASK = `You design the look of a chat window. You get its settings as JSON and a wish. Answer with one JSON object that holds only the settings to change, and nothing else.
a, b: the two background colours, blended from top to bottom. accent: buttons and highlights. mine: the person's message bubbles. ink: the text colour, or "" for one that is picked to be readable. All colours look like "#1a1020".
ground: "colors" for the two colours, or a picture: GROUNDS. shade: 0 to 95, how much of colour a covers the picture. solid: 10 to 100, lower lets the desktop behind shine through. blur: 0 to 60, for what shines through. glow: true or false, a soft light at the top.
font: "system", "rounded", "serif" or "mono". size: 11 to 22. style: "bubbles", "plain" or "cards". wide: true lets text use the whole width. round: 0 to 28, the corners. hello: the greeting in an empty chat, "" for the normal one.
tools: { mic, attach, model, read, prompts, slash, steps }, each true or false: dictation, attach files, choose the model, a button that reads answers aloud, quick prompts, a list of skills and files with / and @, and showing each step the AI takes. say: true reads every answer aloud.
prompts: the whole list of quick prompts, [{ "name", "text", "send" }], send false only fills in the text. ai: { "personality": how the AI should behave, "effort": "", "low", "medium", "high", "xhigh" or "max" }.
Text must stay easy to read on both background colours.`;
export function readLook(answer, old) {
  const from = answer.indexOf('{'), to = answer.lastIndexOf('}');
  let x;
  try { x = JSON.parse(answer.slice(from, to + 1)); } catch { throw new Bad('That did not work. Say it in other words.'); }
  return cleanLook(x, old);
}
