import stylelint from 'stylelint';
import parse from 'postcss-value-parser';
import colors from 'color-name';
import tokens from './tokens.json' with {type: 'json'};

const ruleName = 'bauplan-ui/use-tokens';
const {report, ruleMessages, validateOptions} = stylelint.utils;
const messages = ruleMessages(ruleName, {
  literal: (value, prop, suggestion) => 'Replace "' + value + '" in ' + prop + ' with a design token such as var(--bpu-' + suggestion + ').',
  unknown: name => 'Unknown BauplanUI token "' + name + '". See bauplan-ui tokens.',
  private: (name, token) => 'Use var(' + token + ') instead of the theme input "' + name + '".',
  reserved: name => 'Do not set "' + name + '" in component CSS. Use a project-local variable or change the theme.'
});

// Resolve the old unprefixed theme inputs from the same manifest as the CSS.
const internal = new Map(Object.entries(tokens).flatMap(([name, {value}]) => {
  const match = /^var\((--[\w-]+)[,)]/.exec(value);
  return match ? [[match[1], name]] : [];
}));
const colorFn = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)$/i;
const colorProp = /^(?:.*color|background|fill|stroke|caret|text-decoration|text-emphasis|column-rule|outline|border(?:-(?:top|right|bottom|left|(?:block|inline)(?:-start|-end)?))?)$/;
const border = /^(?:outline|column-rule|border)(?:-(?:top|right|bottom|left|block|inline|start|end))*(?:-width)?$/;
const global = /^(?:inherit|initial|revert|revert-layer|unset|none|auto|currentcolor|transparent)$/i;
const size = /^([+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i;
const mathFn = /^(?:calc|clamp|min|max|round|mod|rem|abs|hypot|pow|sqrt|sign)$/;
const colorContext = /gradient$|^(?:color-mix|light-dark|contrast-color)$/;
const types = {
  font: 'font', 'font-family': 'font', 'font-weight': 'weight-strong',
  'font-size': 'size-body', 'line-height': 'leading-body', 'letter-spacing': 'tracking-normal'
};

function category(prop) {
  if (Object.hasOwn(types, prop)) return types[prop];
  if (/^(?:(?:padding|margin)(?:-|$)|(?:grid-)?(?:row-|column-)?gap$|border-spacing$)/.test(prop)) return 'space-sm';
  if (prop === 'outline-offset') return 'focus-offset';
  if (/^border(?:-[a-z]+)*-radius$/.test(prop)) return 'corner';
  if (/^(?:box|text)-shadow$/.test(prop)) return 'panel-shadow';
  if (border.test(prop)) return 'stroke';
  // Unlike lengths, time literals are unambiguous even in project variables.
  if (prop.startsWith('--') || /^(?:transition|animation)(?:-duration|-delay)?$/.test(prop)) return 'duration-fast';
}

// The parser separates multiplication only inside calc(). Split compact terms
// like 2*var(...) in min/max/clamp too, preserving each operand's source span.
function mathTerms(nodes) {
  return nodes.flatMap(node => {
    if (!['word', 'function'].includes(node.type) || node.value === '*' || !node.value.includes('*')) return node;
    let sourceIndex = node.sourceIndex;
    const parts = node.value.split('*');
    return parts.map((value, i) => {
      if (i === parts.length - 1) return {...node, value, sourceIndex};
      const sourceEndIndex = sourceIndex + value.length;
      const term = {type: 'word', value, sourceIndex, sourceEndIndex};
      sourceIndex = sourceEndIndex + 1;
      return term;
    });
  });
}

// Track the immediate value context, not the cascade or the computed type of
// project variables. Use an explicit stack for nested functions and fallbacks.
function inspect(prop, value, warn, descriptor = false) {
  const categoryHint = descriptor ? undefined : category(prop);
  const pending = [];
  function push(nodes, hint, paint, math) {
    // A font shorthand's optional line height follows the slash. Keep the
    // family suggestion for the rest of the list, including quoted names.
    const slash = prop === 'font' && hint === 'font' ? nodes.findIndex(n => n.type === 'div' && n.value === '/') : -1;
    const leading = slash < 0 ? null : nodes.find((n, i) => i > slash && n.type !== 'space' && n.type !== 'comment');
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      pending.push({node, hint: node === leading ? 'leading-body' : hint, paint, math});
    }
  }
  push(parse(value).nodes, categoryHint, !descriptor && (colorProp.test(prop) || prop === 'background-image' ||
    categoryHint === 'panel-shadow' || prop.startsWith('--')));
  while (pending.length) {
    const {node, hint, paint, math} = pending.pop();
    const word = node.value;
    if (node.type === 'function') {
      const fn = word.toLowerCase();
      const args = node.nodes;
      if (fn === 'url') continue;
      if (fn === 'var' || fn === 'attr' || fn === 'env') {
        if (fn === 'var') {
          const key = args.find(n => n.type === 'word');
          if (key?.value.startsWith('--bpu-') && !Object.hasOwn(tokens, key.value))
            warn(key, messages.unknown(key.value));
          if (internal.has(key?.value)) warn(key, messages.private(key.value, internal.get(key.value)));
        }
        const comma = args.findIndex(n => n.type === 'div' && n.value === ',');
        if (comma !== -1) push(args.slice(comma + 1), hint, paint, math);
      } else if (!descriptor && (colorFn.test(fn) || colorContext.test(fn))) {
        // Relative colors derive from their origin. Inspect that origin and
        // nested references, but don't treat channels or stops as lengths.
        const first = args.find(n => n.type !== 'space' && n.type !== 'comment');
        if (colorFn.test(fn) && first?.value.toLowerCase() !== 'from')
          warn(node, messages.literal(word + '(…)', prop, 'ink'));
        push(args, undefined, true);
      } else if (!descriptor && fn === 'drop-shadow') {
        push(args, 'panel-shadow', true);
      } else if (mathFn.test(fn) || (math && !fn)) {
        const terms = mathTerms(args);
        // A unitless multiplier can scale a token, but a token in the middle
        // of clamp() doesn't make its other two arguments token-based.
        let end = terms.length;
        for (let i = end - 1; i >= -1; i--) {
          if (i >= 0 && !(terms[i].type === 'div' && terms[i].value === ',')) continue;
          const branch = terms.slice(i + 1, end);
          const scaled = math === 'scaled' || branch.some(n => n.type === 'function');
          push(branch, hint, paint, scaled ? 'scaled' : 'constant');
          end = i;
        }
      } else {
        push(args, hint, paint, math);
      }
      continue;
    }
    if (node.type === 'string' && hint === 'font') {
      warn(node, messages.literal(word, prop, hint));
      continue;
    }
    if (node.type !== 'word' || global.test(word)) continue;
    if (paint && (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(word) || Object.hasOwn(colors, word.toLowerCase()))) {
      warn(node, messages.literal(word, prop, prop.startsWith('background') ? 'paper' : 'ink'));
      continue;
    }
    if (!hint) continue;
    const number = word.match(size);
    if (number) {
      const unit = number[2].toLowerCase();
      if (+number[1] === 0) continue;
      if (math && !unit && (math === 'scaled' || !['font', 'font-weight', 'line-height'].includes(prop))) continue;
      if (hint === 'corner' && unit === '%') continue;
      if (hint === 'duration-fast' && !['ms', 's'].includes(unit)) continue;
    } else if (math || !Object.hasOwn(types, prop)) {
      if (hint !== 'stroke' || !/^(?:thin|medium|thick)$/i.test(word)) continue;
    } else if (prop === 'font' && /^(?:italic|oblique|small-caps)$/i.test(word)) continue;
    let suggestion = hint;
    if (prop === 'font' && hint === 'font') {
      if (number) suggestion = number[2] ? 'size-body' : 'weight-strong';
      else if (/^(?:normal|bold|bolder|lighter)$/i.test(word)) suggestion = 'weight-strong';
    }
    warn(node, messages.literal(word, prop, suggestion));
  }
}

const rule = enabled => (root, result) => {
  if (!validateOptions(result, ruleName, {actual: enabled, possible: [true]})) return;
  root.walkDecls(decl => {
    const {prop, value} = decl;
    const warn = (message, index, endIndex) => report({ruleName, result, node: decl, message, index, endIndex});
    if (prop.startsWith('--bpu-') || internal.has(prop)) return warn(messages.reserved(prop), 0, prop.length);
    const offset = prop.length + (decl.raws.between ?? ':').length;
    // @font-face declares font descriptors rather than component styles;
    // var() tokens are invalid there, though reserved or bad token names still warn.
    const descriptor = decl.parent?.type === 'atrule' && decl.parent.name.toLowerCase() === 'font-face';
    inspect(prop.toLowerCase(), decl.raws.value?.raw ?? value, (node, message) =>
      warn(message, offset + node.sourceIndex, offset + node.sourceEndIndex), descriptor);
  });
};
rule.ruleName = ruleName;
rule.messages = messages;
export default stylelint.createPlugin(ruleName, rule);
