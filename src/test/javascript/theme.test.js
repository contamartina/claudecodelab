const fs = require('fs');
const path = require('path');
const { loadApp, APP_PATH } = require('./setup/loadApp');

const CSS_PATH = path.join(path.dirname(APP_PATH), 'style.css');
const THEME_KEY = 'ops-dashboard.theme';
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function theme() {
  return document.documentElement.getAttribute('data-theme');
}

function toggle() {
  return document.getElementById('theme-toggle');
}

/** Every `selector { declarations }` rule in a flat stylesheet, comments removed. */
function cssRules(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))) !== null) {
    const declarations = match[2]
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const i = d.indexOf(':');
        return { property: d.slice(0, i).trim(), value: d.slice(i + 1).trim() };
      });
    rules.push({ selector: match[1].trim(), declarations });
  }
  return rules;
}

function variablesOf(rule) {
  return rule.declarations.filter((d) => d.property.startsWith('--')).map((d) => d.property).sort();
}

/** Source text without comments, so a comment may mention what the code must not do. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

beforeEach(() => {
  localStorage.clear();
});

describe('AC-1: theme toggle in the header', () => {
  test('there is a #theme-toggle button inside the header', async () => {
    await loadApp();
    const button = toggle();
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(document.getElementById('app-header').contains(button)).toBe(true);
  });

  test('clicking switches between dark and light and back', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    toggle().click();
    expect(theme()).toBe('light');
    toggle().click();
    expect(theme()).toBe('dark');
  });

  test('the label names the theme you get when you click', async () => {
    await loadApp();
    expect(toggle().textContent).toMatch(/light/i);
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
    toggle().click();
    expect(toggle().textContent).toMatch(/dark/i);
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('the toggle works even when the API is unreachable', async () => {
    await loadApp({ failing: ['/api/health'] });
    toggle().click();
    expect(theme()).toBe('light');
  });
});

describe('AC-2: data-theme on <html> and CSS variables', () => {
  test('the theme is set as data-theme on the <html> element on load', async () => {
    await loadApp();
    expect(['light', 'dark']).toContain(theme());
  });

  test('app.js contains no colour values', () => {
    const js = fs.readFileSync(APP_PATH, 'utf8');
    expect(js).not.toMatch(COLOUR_LITERAL);
  });

  test('style.css defines the same variables for the light and the dark theme', () => {
    const rules = cssRules(fs.readFileSync(CSS_PATH, 'utf8'));
    const light = rules.find((r) => r.selector.includes('[data-theme="light"]'));
    const dark = rules.find((r) => r.selector.includes('[data-theme="dark"]'));
    expect(light).toBeDefined();
    expect(dark).toBeDefined();
    expect(variablesOf(light).length).toBeGreaterThan(0);
    expect(variablesOf(dark)).toEqual(variablesOf(light));
  });

  test('outside the theme blocks, no rule in style.css hardcodes a colour', () => {
    const rules = cssRules(fs.readFileSync(CSS_PATH, 'utf8'));
    const offenders = rules
      .filter((r) => !r.selector.includes('[data-theme='))
      .flatMap((r) => r.declarations
        .filter((d) => COLOUR_LITERAL.test(d.value))
        .map((d) => `${r.selector} { ${d.property}: ${d.value} }`));
    expect(offenders).toEqual([]);
  });

  test('both charts take their bar and text colours from variables', () => {
    const rules = cssRules(fs.readFileSync(CSS_PATH, 'utf8'));
    for (const selector of ['.chart-svg .bar', '.chart-svg .bar.warn', '.chart-svg .bar-label', '.chart-svg .bar-value']) {
      const rule = rules.find((r) => r.selector === selector);
      expect(rule).toBeDefined();
      const fill = rule.declarations.find((d) => d.property === 'fill');
      expect(fill && fill.value).toMatch(/^var\(--/);
    }
  });
});

describe('AC-3: the choice is persisted', () => {
  test('clicking stores the chosen theme in localStorage', async () => {
    await loadApp();
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('a stored light theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'light');
    await loadApp();
    expect(theme()).toBe('light');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('a stored dark theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'dark');
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('an unknown stored value falls back to dark', async () => {
    localStorage.setItem(THEME_KEY, 'sepia');
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('a blocked localStorage falls back to dark and the toggle still works', async () => {
    const blocked = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('blocked'); }
    };
    await loadApp({ storage: blocked });
    expect(theme()).toBe('dark');
    toggle().click();
    expect(theme()).toBe('light');
  });
});

describe('AC-4: dark by default, the OS setting is ignored', () => {
  afterEach(() => {
    delete window.matchMedia;
  });

  test('with nothing stored the dashboard starts dark and offers the light theme', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    expect(toggle().textContent).toMatch(/light/i);
  });

  test('an OS that prefers light still gets the dark theme', async () => {
    window.matchMedia = (query) => ({
      matches: /prefers-color-scheme:\s*light/.test(query),
      media: query,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {}
    });
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('neither app.js nor style.css reads the OS colour scheme', () => {
    const js = stripComments(fs.readFileSync(APP_PATH, 'utf8'));
    const css = stripComments(fs.readFileSync(CSS_PATH, 'utf8'));
    expect(js).not.toMatch(/prefers-color-scheme|matchMedia/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });
});
