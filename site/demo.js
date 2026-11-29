// Live demo frame: scales the 1920×1080 app to fit, starts it on demand and resets it.
(function () {
  var screen = document.getElementById('screen');
  var frame = document.getElementById('app');
  var start = document.getElementById('start');
  var reset = document.getElementById('reset');
  var APP_URL = 'app/';

  function fit() {
    screen.style.setProperty('--scale', String(screen.clientWidth / 1920));
  }

  function launch() {
    start.hidden = true;
    frame.addEventListener('load', function onLoad() {
      frame.removeEventListener('load', onLoad);
      // Arrow keys belong to the app, not to page scrolling.
      frame.focus();
      if (frame.contentWindow) frame.contentWindow.focus();
    });
    frame.src = APP_URL;
  }

  // github.io origins are shared by every project site of the owner: only touch the app's own keys.
  function forgetDemo() {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && (key.indexOf('novaos.') === 0 || key.indexOf('deck.') === 0)) keys.push(key);
    }
    keys.forEach(function (key) {
      localStorage.removeItem(key);
    });
    return new Promise(function (resolve) {
      var request = indexedDB.deleteDatabase('novaos-library');
      request.onsuccess = request.onerror = request.onblocked = function () {
        resolve();
      };
    });
  }

  reset.addEventListener('click', function () {
    reset.disabled = true;
    // Unload the app first, or its open database connection blocks the delete.
    frame.src = 'about:blank';
    setTimeout(function () {
      forgetDemo().then(function () {
        reset.disabled = false;
        launch();
      });
    }, 150);
  });

  start.addEventListener('click', launch);
  window.addEventListener('resize', fit);
  if (window.ResizeObserver) new ResizeObserver(fit).observe(screen);
  fit();
})();
