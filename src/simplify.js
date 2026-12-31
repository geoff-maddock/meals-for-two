// Cuts an imported recipe down to the app's short form: plain ingredient lines, a handful of brief steps,
// a meal and some tags. It only removes and joins words, so it can't invent an instruction.
import { parseIngredient } from './ingredients.js';

const MAX_STEPS = 6;
const LONG_STEP = 330;

const NOTE = /\([^()]*\b(?:note|tip|see|recipe|link|page|about|optional but|if you|I |we )\b[^()]*\)/gi;

export function simpleIngredients(lines) {
  return lines
    .map((line) => line.replace(/,?\s*\$\d+(?:\.\d+)?\*{0,3}/g, '').replace(NOTE, ' ').replace(NOTE, ' ')
      .replace(/\(\s*\(/g, '(').replace(/\)\s*\)/g, ')').replace(/\(\s*,\s*/g, '(').replace(/\s*\/\/\s*/g, ', ')
      .replace(/,?\s*\(((?:[a-z][a-z-]*(?:,\s*|\s+)?){1,6})\)/g, (_, words) => `, ${words.trim()}`) // "1 onion (diced)" becomes "1 onion, diced"
      .replace(/[*†]+/g, ' ').replace(/\(\s*\)/g, ' ').replace(/^([^(]*)\)/, '$1').replace(/\s+/g, ' ').replace(/\s+([,.;)])/g, '$1').replace(/,\s*,/g, ',').replace(/,$/, '').trim())
    .filter((line) => line && !/^[^\d]*:$/.test(line)); // section headings such as "For the sauce:"
}

const sentences = (text) => text.split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9½¼¾⅓⅔])/).map((s) => s.trim()).filter(Boolean);
// Chat and asides. A sentence with a food-safety temperature is always kept.
const ASIDE = /^(?:(?:pro )?tips?\b|notes?\b|enjoy|serve and enjoy|you can (?:use this now|also)|feel free|this (?:is|will|helps|step|allows|recipe|prevents|ensures)|the (?:timing|easiest|key|trick|idea)|it(?:’|'| wi)ll (?:probably|look|seem)|it will|that(?:’|')s it|don(?:’|')t (?:worry|be)|i (?:like|love|use|usually|prefer|find|always)|we (?:like|love|use|usually|prefer|find)|my |our |if you(?:’|')(?:re|d)|if desired|for (?:more|extra) |leftovers|see |check out)/i;
const STORAGE = /\b(?:keeps? (?:well|for|in)|keep it in|store (?:it|in|any|the|left)|will keep|leftovers|freezes? (?:well|for up)|up to (?:a|\d+|one|two|three) (?:weeks?|months?|days?))\b/i;
// Times, temperatures and signs that food is cooked are never cut.
const VITAL = /\d\s*(?:°|º|degrees|[FC]\b)|\d\s*(?:-|–|to)?\s*\d*\s*(?:sec|min|hour|hr)|\b(?:cooked|pink|raw|internal|thermometer|piping|juices|safe)\b/i;
const cuttable = (clause) => !VITAL.test(clause) && !/\d|,|\b(?:then|and|until|add|stir|remove)\b/i.test(clause.replace(/^,/, ''));
const LABEL = /^(?:make|prepare|start|cook|assemble|finish|build|prep|bake|serve|simmer it|brown)\b[^.,;:\d]{0,45}[.:]$/i; // "Make the sauce." with the real work after it

function trimSentence(sentence) {
  const text = sentence
    .replace(/\s*\(notes? \d+\)/gi, '').replace(/\s*\((?![^)]*\d)[^)]*\)/g, '') // asides in brackets, unless they hold a number
    .replace(/^(?:meanwhile|then|next|now|finally|lastly|first|after that),?\s+(?=[a-z])/i, '')
    .replace(/\s*[–—]\s+(?!\d)[^.–—]*(?=\.$)/, (clause) => (cuttable(clause) ? '' : clause))
    .replace(/,?\s+(?:making sure|being careful|taking care|so that|so they|which (?:will|helps|makes|is)|as (?:this|it|they)|because|just like|rather than)\b[^.;]*(?=[.;])/i, (clause) => (cuttable(clause) ? '' : clause))
    .replace(/\b(?:very |really |fairly |simply )/gi, '')
    .replace(/\s+/g, ' ').trim();
  return text && text[0].toUpperCase() + text.slice(1);
}

export function simpleSteps(steps) {
  const storage = [];
  let short = steps.map((step) => {
    const all = sentences(step.replace(/^(?:step \d+|make|prepare|cook|assemble|finish|build|prep|bake|serve)\b[^.:\d]{0,40}:\s+(?=[A-Z])/i, ''));
    const kept = all.filter((s, i) => {
            if (STORAGE.test(s) && !/\b(?:bake|simmer|cook|roast|marinate|chill|rest)\b/i.test(s)) { storage.push(s); return false; }
      if (VITAL.test(s)) return true;
      return !ASIDE.test(s) && !(LABEL.test(s) && i < all.length - 1);
    });
    return kept.map(trimSentence).filter(Boolean).join(' ');
  }).filter(Boolean);
  if (!short.length) short = steps.filter(Boolean);
  // Join the shortest neighbours until it's a handful of steps, but never build a wall of text.
  while (short.length > MAX_STEPS) {
    let at = 0;
    for (let i = 1; i < short.length - 1; i++) if (short[i].length + short[i + 1].length < short[at].length + short[at + 1].length) at = i;
    if (short.length <= MAX_STEPS + 4 && short[at].length + short[at + 1].length > LONG_STEP) break;
    short.splice(at, 2, `${short[at]} ${short[at + 1]}`);
  }
  return { steps: short, storage: storage.slice(0, 2).join(' ') };
}

const ANIMAL = { 'smoked salmon': 'fish', salmon: 'fish', 'white fish': 'fish', tuna: 'fish', sardine: 'fish', anchovy: 'fish', shrimp: 'shellfish', 'chicken breast': 'chicken', 'chicken thigh': 'chicken', 'ground turkey': 'turkey', 'ground beef': 'beef', pork: 'pork', bacon: 'pork', sausage: 'sausage' };
const NOT_VEGAN = new Set(['egg', 'milk', 'greek yogurt', 'butter', 'ghee', 'feta', 'goat cheese', 'parmesan', 'cheddar', 'mozzarella', 'cream cheese', 'ricotta', 'cottage cheese', 'halloumi', 'cream', 'sour cream', 'honey', 'mayonnaise', 'pesto']);
const TITLE_TAGS = ['soup', 'stew', 'curry', 'salad', 'tacos', 'pasta', 'noodles', 'stir-fry', 'chili', 'bowl', 'sauce'];

export function guessTags({ title, ingredients, steps, minutes }) {
  const items = ingredients.map(parseIngredient), foods = items.map((i) => i.food?.name);
  const tags = new Set(foods.map((f) => ANIMAL[f]).filter(Boolean));
  const text = ingredients.join(' ').toLowerCase();
  if ((items.find((i) => i.food?.name === 'egg')?.quantity ?? 0) >= 3) tags.add('eggs');
  // Only call something meat-free when every line was understood.
  const meaty = [...tags].some((t) => t !== 'eggs') || /\b(?:chicken|beef|bone|fish|lamb|duck|ham|gelatin|lard|clam|crab|meat|worcestershire)\b/.test(text) || /(?<!vegetable |veggie |vegetarian |vegan )\b(?:stock|broth|bouillon)\b/.test(text);
  if (!meaty && ingredients.length && foods.every(Boolean)) tags.add(foods.some((f) => NOT_VEGAN.has(f)) ? 'vegetarian' : 'vegan');
  const words = title.toLowerCase().replace(/chilli/g, 'chili');
  for (const t of TITLE_TAGS) if (words.includes(t.replace(/s$/, ''))) tags.add(t);
  if (/sheet[ -]pan/i.test(`${title} ${steps.join(' ')}`)) tags.add('sheet-pan');
  if (minutes && minutes <= 25) tags.add('quick');
  return [...tags];
}

export function guessSlots({ title, category = '' }) {
  const text = `${title} ${category}`.toLowerCase();
  if (/breakfast|brunch|pancake|oatmeal|overnight oats|granola|waffle|frittata|scramble|smoothie|muffin/.test(text)) return ['breakfast'];
  if (/\b(?:dessert|cookies?|cakes?|brownies?|pie|snacks?|appetizers?|starter|dip|drinks?|cocktail|dressing|sauce|condiment)\b/.test(text) && !/dinner|main|entr[ée]e/.test(text)) return ['snack'];
  if (/salad|soup|sandwich|wraps?\b|toast|bowl/.test(text)) return ['lunch', 'dinner'];
  return ['dinner'];
}

/** The whole draft in the short form. */
export function simplify(draft) {
  const ingredients = simpleIngredients(draft.ingredients);
  const { steps, storage } = simpleSteps(draft.steps);
  const title = draft.title.replace(/\s*\|.*$/, '').replace(/^(?:the )?best(?: ever)? /i, '').replace(/\s+recipe$/i, '').replace(/\s*\((?![^)]*\d)[^)]*\)\s*$/, '').trim() || draft.title;
  const tidy = { ...draft, title: title[0].toUpperCase() + title.slice(1), ingredients, steps, notes: storage };
  const { category, ...rest } = tidy;
  return { ...rest, slots: guessSlots(tidy), tags: guessTags(tidy) };
}
