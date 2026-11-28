// Runs before first paint (loaded from <head>) so a saved theme choice does not flash.
// Keep the storage key in sync with THEME_KEY in theme.ts.
try {
  var saved = localStorage.getItem('ff-theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.setAttribute('data-theme', saved);
} catch (e) {
  /* storage unavailable: fall back to the OS preference */
}
