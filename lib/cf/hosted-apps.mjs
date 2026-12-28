// SVR and TEXTIN installers that this site hosts itself (R2 bucket "getworkdone-downloads", served at /files/...).
// Their pages come from the old Worker, which has its own admin (/admin/downloads, /admin/textin). As soon as that
// admin holds the same version or a newer one, its file is used again, and its download counts with it.
const GOOGLE = '62268510807-scem6benbk9ge1prk335knqd38488hsn.apps.googleusercontent.com';
export const HOSTED = {
  svr: {
    name: 'SVR', version: '2.9.2', page: 'svrdownload', googleClientId: GOOGLE,
    files: [{ label: 'Download for Windows', url: '/files/svr/SVR-webcam-V2.9.2.exe', os: 'win', version: '2.9.2', size: '164 MB' }],
    installHelp: 'If Windows shows a warning, click More info, then Run anyway.',
  },
  textin: {
    name: 'TEXTIN', version: '', page: 'textindownload', googleClientId: GOOGLE,
    files: [
      { label: 'Download 1.0.3 for Windows', url: '/files/textin/TEXTIN-Setup-1.0.3.exe', os: 'win', version: '1.0.3', size: '1.2 GB' },
      { label: 'Download 1.0.5 for Mac', url: '/files/textin/TEXTIN-1.0.5.dmg', os: 'mac', version: '1.0.5', size: '1.1 GB' },
    ],
    installHelp: 'Windows warning: click More info, then Run anyway. Mac, first time: System Settings, Privacy & Security, Open Anyway.',
  },
};

const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
const SVR_VERSION = / · v(\d+(?:\.\d+)+)(?=<)/;
const SOON = '<span class="v"><span class="l-en">Coming soon</span><span class="l-th">เร็ว ๆ นี้</span></span>';

// html: the app's page from the old Worker, which says what its admin holds. Unreadable: use the files here.
export function useHosted(app, html) {
  if (app === 'textin') return !html || html.includes(SOON);
  const v = (SVR_VERSION.exec(html || '') || [])[1];
  return !v || newer(HOSTED.svr.version, v);
}

// The page then names the versions people really get.
export function showHosted(app, html) {
  if (app === 'svr') return html.replace(SVR_VERSION, ` · v${HOSTED.svr.version}`);
  const [win, mac] = HOSTED.textin.files;
  return html.split(/(?=<article )/).map((card) => card.replace(SOON, `<span class="v">v${(/<h3>Mac/.test(card) ? mac : win).version}</span>`)).join('');
}
