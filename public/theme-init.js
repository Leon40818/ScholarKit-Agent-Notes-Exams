(function () {
  try {
    var raw = localStorage.getItem('scholarkit:prefs:v1');
    if (raw) {
      var p = JSON.parse(raw);
      if (p.theme === 'dark') document.documentElement.classList.add('dark');
      if (p.fontPreset === 'serif') document.documentElement.setAttribute('data-font', 'serif');
    }
  } catch (e) {}
})();
