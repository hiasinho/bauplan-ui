// Optional build-time or browser theme compiler. No DOM access or package dependencies.
(() => {
  const freeze = value => {
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) freeze(item);
      Object.freeze(value);
    }
    return value;
  };
  const schema = freeze({
    layer: 'bauplan_ui.tokens',
    defaults: {
      accent: '#ff5526',
      radius: 16,
      density: 'standard',
      surface: 'neutral',
      font: 'inter',
      shadow: 'soft'
    },
    tokens: {
      accent: { type: 'hex', pattern: '^#[0-9a-fA-F]{6}$', default: '#ff5526' },
      radius: { type: 'integer', min: 0, max: 30, unit: 'px', default: 16 },
      density: { type: 'enum', values: ['compact', 'standard', 'comfortable'], default: 'standard' },
      surface: { type: 'enum', values: ['neutral', 'cool', 'warm'], default: 'neutral' },
      font: { type: 'enum', values: ['inter', 'system', 'mono'], default: 'inter' },
      shadow: { type: 'enum', values: ['none', 'soft', 'raised'], default: 'soft' }
    },
    palette: {
      surfaces: {
        neutral: {
          light: ['#f7f7f5', '#ffffff', '#f3f3f1', '#ebebe8', '#e4e4e0', '#d5d6d1'],
          dark: ['#141513', '#1e1f1d', '#272825', '#31322f', '#363733', '#50514b']
        },
        cool: {
          light: ['#f2f5fa', '#ffffff', '#edf1f8', '#e3ecf8', '#dce2ed', '#cbd4e4'],
          dark: ['#101420', '#191f2c', '#242c3d', '#2d3649', '#30394c', '#49566c']
        },
        warm: {
          light: ['#f7f3eb', '#fffefa', '#f4f0e9', '#f2eadc', '#e8e1d5', '#d9cdbb'],
          dark: ['#191613', '#25211d', '#332e27', '#3f3830', '#433c34', '#605447']
        }
      },
      density: {
        compact: [3, 32, 16],
        standard: [4, 38, 22],
        comfortable: [5, 44, 26]
      },
      fonts: {
        inter: 'Inter,system-ui,sans-serif',
        system: 'system-ui,sans-serif',
        mono: 'ui-monospace,monospace'
      },
      shadow: {
        none: 'none',
        soft: '0 2px 4px #17170904,0 1px 2px #17170906',
        raised: '0 8px 26px #14141a12,0 2px 6px #14141a10'
      },
      on_accent: {
        light: '#ffffff',
        dark: '#161616'
      },
      thresholds: {
        accent: 5.1,
        signal: 3.01
      }
    }
  });
  const { layer, defaults, tokens, palette } = schema;
  const { surfaces, density, fonts, shadow, on_accent: onAccent, thresholds } = palette;
  const hexPattern = new RegExp(tokens.accent.pattern);
  const rgb = hex => hex.slice(1).match(/../g).map(x => parseInt(x, 16));
  const lum = hex => rgb(hex)
    .map(v => v / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  function contrast(a, b) {
    const x = lum(a) + 0.05;
    const y = lum(b) + 0.05;
    return Math.max(x / y, y / x);
  }
  function adjust(hex, bg, dark, threshold) {
    const base = rgb(hex);
    for (let i = 0; i <= 100; i++) {
      const c = '#' + base.map(v => Math.round(v + (dark ? 255 - v : -v) * i / 100).toString(16).padStart(2, '0')).join('');
      if (contrast(c, bg) >= threshold) return c;
    }
    return dark ? '#ffffff' : '#000000';
  }
  function compile(input = {}) {
    if (input === undefined) input = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw Error('Expected theme object');
    }
    for (const key of Object.keys(input)) {
      if (!Object.hasOwn(defaults, key)) throw Error(`Unknown token ${key}`);
    }
    const raw = { ...defaults, ...input };
    const choices = { surface: surfaces, font: fonts, density, shadow };
    for (const [key, values] of Object.entries(choices)) {
      if (typeof raw[key] !== 'string' || !Object.hasOwn(values, raw[key])) {
        throw Error(`Expected ${key}: ${Object.keys(values).join(', ')}`);
      }
    }
    if (typeof raw.accent !== 'string' || !hexPattern.test(raw.accent) ||
        !Number.isInteger(raw.radius) || raw.radius < tokens.radius.min || raw.radius > tokens.radius.max) {
      throw Error(`Use #rrggbb and integer radius ${tokens.radius.min}–${tokens.radius.max}`);
    }
    const s = {
      accent: raw.accent.toLowerCase(),
      radius: raw.radius === 0 ? 0 : raw.radius,
      density: raw.density,
      surface: raw.surface,
      font: raw.font,
      shadow: raw.shadow
    };
    const [unit, control, pad] = density[s.density];
    const [stdUnit, stdControl, stdPad] = density.standard;
    const shared = `  .bpu {\n    --radius:${s.radius}px; --font:${fonts[s.font]};\n    --unit:${unit}px; --control:${control}px; --pad:${pad}px;\n    --panel-shadow:${shadow[s.shadow]};${s.shadow === 'none' ? ' --lift:none;' : ''}\n  }`;
    const colors = [false, true].map(dark => {
      const mode = dark ? 'dark' : 'light';
      const [canvas, paper, subtle, hover, line, edge] = surfaces[s.surface][mode];
      const fg = onAccent[mode];
      const accent = adjust(s.accent, dark ? paper : fg, dark, thresholds.accent);
      const signal = adjust(s.accent, paper, dark, thresholds.signal);
      const darkLift = dark && s.shadow === 'none' ? '\n    --lift:none;' : '';
      return `  ${dark ? '.bpu[data-theme=dark],.bpu [data-theme=dark]' : '.bpu'} {\n    --canvas:${canvas}; --paper:${paper}; --subtle:${subtle}; --hover:${hover}; --line:${line}; --edge:${edge};\n    --signal:${signal}; --accent:${accent}; --focus:${accent}; --on-accent:${fg};${darkLift}\n  }`;
    });
    const standardDensity = `  .bpu[data-density=standard],.bpu [data-density=standard] { --unit:${stdUnit}px; --control:${stdControl}px; --pad:${stdPad}px; }`;
    return `/* BauplanUI ${JSON.stringify(s)} */\n@layer ${layer} {\n${shared}\n${colors.join('\n')}\n${standardDensity}\n}\n`;
  }
  const contract = freeze({ layer, defaults, tokens });
  const api = Object.freeze({ compile, defaults, contrast, contract });
  globalThis.BauplanUITheme = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})();
