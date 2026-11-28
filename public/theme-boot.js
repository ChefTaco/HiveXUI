// Sets the color theme before the first paint, so a light theme does not flash dark while the app
// loads. A classic script from 'self', since the CSP allows no inline script. Same rules as
// src/lib/theme.ts: a stored 'light' or 'dark' wins, otherwise the operating system decides.
(function () {
  var stored = null;
  try {
    stored = localStorage.getItem('hivexui-theme');
  } catch (error) {
    // Storage blocked: follow the operating system.
  }
  var light = stored === 'light' || (stored !== 'dark' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
})();
