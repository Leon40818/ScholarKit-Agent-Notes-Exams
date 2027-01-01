(function () {
  try {
    var raw = localStorage.getItem('scholarkit:prefs:v1');
    if (raw) {
      var p = JSON.parse(raw);
      if (p.theme === 'dark') document.documentElement.classList.add('dark');
      if (p.fontPreset === 'serif') document.documentElement.setAttribute('data-font', 'serif');
    }
    var rawApp = localStorage.getItem('scholarkit:appearance:v1');
    if (rawApp) {
      var app = JSON.parse(rawApp);
      var wMap = {
        narrow: ['960px', '720px', '920px', '900px', '720px'],
        standard: ['1160px', '820px', '1080px', '1080px', '880px'],
        wide: ['1380px', '960px', '1280px', '1300px', '1080px'],
        full: ['100%', '100%', '100%', '100%', 'min(100%, 1340px)'],
      };
      var w = wMap[app && app.contentWidth];
      if (w) {
        var root = document.documentElement;
        root.setAttribute('data-content-width', app.contentWidth);
        root.style.setProperty('--sk-page-max-width', w[0]);
        root.style.setProperty('--sk-reading-max-width', w[1]);
        root.style.setProperty('--sk-reading-split-max-width', w[2]);
        root.style.setProperty('--sk-flashcard-stage-max-width', w[3]);
        root.style.setProperty('--sk-flashcard-card-max-width', w[4]);
      }
    }
  } catch (e) {}
})();
