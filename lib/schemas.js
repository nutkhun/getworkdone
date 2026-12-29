// Section types the site can render, and the fields the admin edits for each.
// Field kinds: text, textarea, url, image, number, bool, select, strings, list, group
// Runs in Node and in the browser (admin).
(function (root) {
'use strict';

const button = {
  key: 'buttons', label: 'Buttons', kind: 'list', itemLabel: 'label',
  fields: [
    { key: 'label', label: 'Label', kind: 'text' },
    { key: 'href', label: 'Link', kind: 'url' },
    { key: 'style', label: 'Style', kind: 'select', options: ['primary', 'secondary'] },
  ],
};
const intro = [
  { key: 'number', label: 'Section number (e.g. 01)', kind: 'text' },
  { key: 'eyebrow', label: 'Eyebrow (small label)', kind: 'text' },
  { key: 'heading', label: 'Heading', kind: 'text' },
  { key: 'highlight', label: 'Words in the heading drawn in the blue gradient (optional)', kind: 'text' },
  { key: 'body', label: 'Intro text', kind: 'textarea' },
];

const SECTION_TYPES = {
  hero: {
    label: 'Hero',
    description: 'Big headline at the top of a page.',
    fields: [
      { key: 'eyebrow', label: 'Small label in the glowing pill', kind: 'text' },
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'highlight', label: 'Words in the heading drawn in the blue gradient (e.g. done.)', kind: 'text' },
      { key: 'body', label: 'Text', kind: 'textarea' },
      button,
      { key: 'tagline', label: 'Tagline under buttons', kind: 'textarea' },
      { key: 'image', label: 'Image (optional)', kind: 'image' },
      { key: 'size', label: 'Size', kind: 'select', options: ['normal', 'large'] },
      { key: 'motion', label: 'Scroll animation (logo = particles form the G logo)', kind: 'select', options: ['none', 'logo'] },
      { key: 'align', label: 'Alignment', kind: 'select', options: ['center', 'left'] },
    ],
  },
  cards: {
    label: 'Cards grid',
    description: 'Heading plus a grid of cards (problems, services, features).',
    fields: [
      ...intro,
      { key: 'columns', label: 'Columns', kind: 'select', options: [2, 3, 4] },
      {
        key: 'items', label: 'Cards', kind: 'list', itemLabel: 'title',
        fields: [
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'body', label: 'Text', kind: 'textarea' },
          { key: 'image', label: 'Image (optional)', kind: 'image' },
          { key: 'href', label: 'Link (optional)', kind: 'url' },
        ],
      },
      button,
    ],
  },
  steps: {
    label: 'Numbered steps',
    description: 'A process shown as numbered steps.',
    fields: [
      ...intro,
      {
        key: 'items', label: 'Steps', kind: 'list', itemLabel: 'title',
        fields: [
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'body', label: 'Text', kind: 'textarea' },
        ],
      },
    ],
  },
  tabs: {
    label: 'Interactive tabs (demo)',
    description: 'Tabs that each show a step-by-step flow and some numbers.',
    fields: [
      ...intro,
      {
        key: 'tabs', label: 'Tabs', kind: 'list', itemLabel: 'label',
        fields: [
          { key: 'label', label: 'Tab label', kind: 'text' },
          { key: 'title', label: 'Flow title', kind: 'text' },
          {
            key: 'steps', label: 'Flow steps', kind: 'list', itemLabel: 'title',
            fields: [
              { key: 'title', label: 'Step', kind: 'text' },
              { key: 'body', label: 'Caption', kind: 'textarea' },
            ],
          },
          {
            key: 'stats', label: 'Numbers', kind: 'list', itemLabel: 'label',
            fields: [
              { key: 'label', label: 'Label', kind: 'text' },
              { key: 'value', label: 'Value', kind: 'text' },
            ],
          },
        ],
      },
    ],
  },
  comparison: {
    label: 'Comparison (A vs B)',
    description: 'Two side-by-side panels, e.g. off-the-rack vs tailor-made.',
    fields: [
      ...intro,
      { key: 'left', label: 'Left panel', kind: 'group', fields: [
        { key: 'title', label: 'Title', kind: 'text' },
        { key: 'subtitle', label: 'Subtitle', kind: 'text' },
      ] },
      { key: 'right', label: 'Right panel (highlighted)', kind: 'group', fields: [
        { key: 'title', label: 'Title', kind: 'text' },
        { key: 'subtitle', label: 'Subtitle', kind: 'text' },
      ] },
      { key: 'closing', label: 'Closing line', kind: 'textarea' },
    ],
  },
  stats: {
    label: 'Stats row',
    description: 'A row of big numbers with labels.',
    fields: [
      {
        key: 'items', label: 'Stats', kind: 'list', itemLabel: 'label',
        fields: [
          { key: 'value', label: 'Value', kind: 'text' },
          { key: 'label', label: 'Label', kind: 'text' },
        ],
      },
    ],
  },
  chips: {
    label: 'Tag row',
    description: 'A row of short labels.',
    fields: [
      { key: 'heading', label: 'Heading (optional)', kind: 'text' },
      { key: 'items', label: 'Tags', kind: 'strings' },
    ],
  },
  list: {
    label: 'Checklist',
    description: 'Heading with a bulleted list of points.',
    fields: [
      { key: 'eyebrow', label: 'Eyebrow', kind: 'text' },
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'items', label: 'Points', kind: 'strings' },
    ],
  },
  text: {
    label: 'Text block',
    description: 'Heading and paragraphs, with an optional image.',
    fields: [
      { key: 'eyebrow', label: 'Eyebrow', kind: 'text' },
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'body', label: 'Text (blank line = new paragraph)', kind: 'textarea', rows: 8 },
      { key: 'image', label: 'Image (optional)', kind: 'image' },
    ],
  },
  filterGrid: {
    label: 'Filterable grid',
    description: 'Cards with category filter buttons (e.g. Systems).',
    fields: [
      { key: 'heading', label: 'Heading (optional)', kind: 'text' },
      { key: 'allLabel', label: '"All" filter label', kind: 'text' },
      { key: 'linkLabel', label: 'Card link text', kind: 'text' },
      {
        key: 'items', label: 'Cards', kind: 'list', itemLabel: 'title',
        fields: [
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'text' },
          { key: 'body', label: 'Text', kind: 'textarea' },
          { key: 'href', label: 'Link', kind: 'url' },
        ],
      },
    ],
  },
  gallery: {
    label: 'Project gallery',
    description: 'Projects with image, tag and description.',
    fields: [
      { key: 'heading', label: 'Heading (optional)', kind: 'text' },
      {
        key: 'items', label: 'Projects', kind: 'list', itemLabel: 'title',
        fields: [
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'tag', label: 'Tag', kind: 'text' },
          { key: 'body', label: 'Description', kind: 'textarea' },
          { key: 'image', label: 'Image', kind: 'image' },
          { key: 'href', label: 'Link (optional)', kind: 'url' },
        ],
      },
    ],
  },
  downloads: {
    label: 'Downloads',
    description: 'Apps or files to download, each with its logo, platforms and a button.',
    fields: [
      ...intro,
      {
        key: 'items', label: 'Downloads', kind: 'list', itemLabel: 'name',
        fields: [
          { key: 'icon', label: 'Logo', kind: 'image' },
          { key: 'name', label: 'Name', kind: 'text' },
          { key: 'body', label: 'Description', kind: 'textarea', rows: 2 },
          { key: 'platforms', label: 'Platforms (e.g. Windows 10 & 11)', kind: 'strings' },
          { key: 'buttonLabel', label: 'Button label', kind: 'text' },
          { key: 'href', label: 'Download link', kind: 'url' },
          { key: 'badge', label: 'Badge (optional, e.g. Free, New, Coming soon)', kind: 'text' },
        ],
      },
      { key: 'note', label: 'Note under the list', kind: 'textarea', rows: 2 },
    ],
  },
  pillars: {
    label: 'What we do (illustrated cards)',
    description: 'Big cards, each with a drawn illustration and a few short points.',
    fields: [
      ...intro,
      {
        key: 'items', label: 'Cards', kind: 'list', itemLabel: 'title',
        fields: [
          { key: 'visual', label: 'Illustration', kind: 'select', options: ['frontend', 'backend', 'data', 'automation', 'apps'] },
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'body', label: 'Text', kind: 'textarea' },
          { key: 'points', label: 'Short points', kind: 'strings' },
          {
            key: 'apps', label: 'Apps (only for the "apps" illustration)', kind: 'list', itemLabel: 'name',
            fields: [
              { key: 'logo', label: 'Logo', kind: 'image' },
              { key: 'name', label: 'Name', kind: 'text' },
              { key: 'href', label: 'Link', kind: 'url' },
            ],
          },
        ],
      },
      button,
    ],
  },
  services: {
    label: 'Online services showcase',
    description: 'One full-width band per service, drawn in that service\u2019s own colors, fonts and logo.',
    fields: [
      ...intro,
      {
        key: 'items', label: 'Services', kind: 'list', itemLabel: 'name',
        fields: [
          { key: 'logo', label: 'Logo', kind: 'image' },
          { key: 'name', label: 'Name', kind: 'text' },
          { key: 'kicker', label: 'Short label under the name', kind: 'text' },
          { key: 'tagline', label: 'Headline', kind: 'text' },
          { key: 'body', label: 'Text', kind: 'textarea' },
          { key: 'features', label: 'Highlights', kind: 'strings' },
          { key: 'url', label: 'Link to the service', kind: 'url' },
          { key: 'buttonLabel', label: 'Button label', kind: 'text' },
          { key: 'image', label: 'Screenshot (optional; otherwise a drawn app window)', kind: 'image' },
          { key: 'mock', label: 'Drawn app window style', kind: 'select', options: ['editor', 'prompt', 'poster', 'live', 'podcast', 'brand'] },
          { key: 'mockText', label: 'Text inside the drawn window (prompt style only)', kind: 'text' },
          { key: 'theme', label: 'This service\u2019s look', kind: 'group', fields: [
            { key: 'mode', label: 'Light or dark', kind: 'select', options: ['dark', 'light'] },
            { key: 'background', label: 'Background', kind: 'color' },
            { key: 'surface', label: 'Panels', kind: 'color' },
            { key: 'text', label: 'Text', kind: 'color' },
            { key: 'muted', label: 'Secondary text', kind: 'color' },
            { key: 'accent', label: 'Accent (button)', kind: 'color' },
            { key: 'accentText', label: 'Text on accent', kind: 'color' },
            { key: 'accent2', label: 'Second accent', kind: 'color' },
            { key: 'border', label: 'Lines', kind: 'color' },
            { key: 'fontHeading', label: 'Heading font (Google Fonts name)', kind: 'text' },
            { key: 'fontBody', label: 'Body font (Google Fonts name)', kind: 'text' },
          ] },
        ],
      },
    ],
  },
  appDownload: {
    label: 'App download (Google sign-in)',
    description: 'A download page for one app. Visitors sign in with Google (Gmail) before the download buttons appear.',
    fields: [
      { key: 'appId', label: 'App ID (letters only, e.g. webcam)', kind: 'text' },
      { key: 'icon', label: 'Logo', kind: 'image' },
      { key: 'name', label: 'App name', kind: 'text' },
      { key: 'heading', label: 'Headline', kind: 'text' },
      { key: 'highlight', label: 'Words in the headline drawn in the blue gradient', kind: 'text' },
      { key: 'body', label: 'Text', kind: 'textarea' },
      { key: 'features', label: 'Highlights', kind: 'strings' },
      { key: 'badge', label: 'Badge (e.g. Free)', kind: 'text' },
      { key: 'version', label: 'Version', kind: 'text' },
      { key: 'platforms', label: 'Platforms', kind: 'strings' },
      {
        key: 'files', label: 'Download files (shown only after sign-in; leave empty until the installer is ready)', kind: 'list', itemLabel: 'label',
        fields: [
          { key: 'label', label: 'Button label (e.g. Download for Windows)', kind: 'text' },
          { key: 'url', label: 'File link', kind: 'url' },
          { key: 'os', label: 'Starts by itself on (win, mac or android)', kind: 'select', options: ['', 'win', 'mac', 'android'] },
          { key: 'size', label: 'Size (e.g. 191 MB)', kind: 'text' },
        ],
      },
      { key: 'installHelp', label: 'Installing help, shown with the files and in the email', kind: 'textarea', rows: 2 },
      { key: 'comingSoon', label: 'Message when there is no file yet', kind: 'textarea', rows: 2 },
      { key: 'gateTitle', label: 'Sign-in box title', kind: 'text' },
      { key: 'gateText', label: 'Sign-in box text', kind: 'textarea', rows: 2 },
      { key: 'googleClientId', label: 'Google sign-in client ID', kind: 'text' },
    ],
  },
  cta: {
    label: 'Call to action',
    description: 'Closing band with heading and buttons.',
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'highlight', label: 'Words in the heading drawn in the blue gradient (optional)', kind: 'text' },
      { key: 'body', label: 'Text', kind: 'textarea' },
      button,
      { key: 'note', label: 'Small note', kind: 'textarea' },
      { key: 'size', label: 'Heading size', kind: 'select', options: ['normal', 'large'] },
    ],
  },
  contact: {
    label: 'Contact form',
    description: 'Contact details and an enquiry form; messages appear in the admin Inbox.',
    fields: [
      { key: 'eyebrow', label: 'Eyebrow', kind: 'text' },
      { key: 'heading', label: 'Heading', kind: 'text' },
      { key: 'body', label: 'Text', kind: 'textarea' },
      { key: 'email', label: 'Email shown', kind: 'text' },
      { key: 'phone', label: 'Phone shown', kind: 'text' },
      { key: 'formEnabled', label: 'Show the form', kind: 'bool' },
      { key: 'submitLabel', label: 'Submit button text', kind: 'text' },
      { key: 'successMessage', label: 'Message after sending', kind: 'textarea' },
    ],
  },
  html: {
    label: 'Custom HTML',
    description: 'Raw HTML for anything the other blocks do not cover.',
    fields: [{ key: 'html', label: 'HTML', kind: 'textarea', rows: 12, code: true }],
  },
};

// Build an empty data object for a new section of the given type.
function emptyFor(fields) {
  const out = {};
  for (const f of fields) {
    if (f.kind === 'list' || f.kind === 'strings') out[f.key] = [];
    else if (f.kind === 'group') out[f.key] = emptyFor(f.fields);
    else if (f.kind === 'bool') out[f.key] = true;
    else if (f.kind === 'select') out[f.key] = f.options[0];
    else out[f.key] = '';
  }
  return out;
}

const api = { SECTION_TYPES, emptyFor };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.GWDSchemas = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
