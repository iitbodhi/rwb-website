/* RWB — app-page.js (rwb-app.html) */
/* The RWB App section: the right buttons for this phone, and the promo video (plays muted when on screen; tap for sound) */
(function appSection() {
    const ua = navigator.userAgent, android = /android/i.test(ua), ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && 'ontouchend' in document);
    const dl = document.getElementById('app-download'), io = document.getElementById('app-ios'), note = document.getElementById('app-download-note');
    if (dl && CONFIG.APK_URL) dl.href = CONFIG.APK_URL;
    if (android) { io?.remove(); if (note) note.textContent = 'Install RWB from Google Play, then sign in with the Google account from your RWB join form.'; }
    else if (ios) { dl?.remove();
        io?.addEventListener('click', e => { e.preventDefault();
            openDialog(`<div class="ios-steps ev-in"><h3>RWB App on iPhone</h3>
                <ol><li>Tap <b>Open the app</b> below (in <b>Safari</b>).</li><li>Tap the <b>Share</b> button at the bottom.</li>
                <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
                <p>The RWB icon appears on your home screen. Open it from there and sign in with Google.</p>
                <a class="btn" href="app/">Open the app</a></div>`); }); }
    
    const v = document.getElementById('app-video'), snd = document.getElementById('app-sound'); if (!v) return;
    const play = () => v.play().catch(() => {});
    if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { if (!v.dataset.started) { v.dataset.started = 1; v.preload = 'auto'; } play(); } else v.pause(); }), { threshold: .35 }).observe(v);
    snd?.addEventListener('click', () => {
        if (v.muted) { v.muted = false; snd.textContent = 'Mute'; if (!snd.dataset.once) { snd.dataset.once = 1; v.currentTime = 0; } play(); snd.classList.add('on');  }
        else { v.muted = true; snd.textContent = 'Turn sound on'; snd.classList.remove('on');  }
    });
    v.addEventListener('click', () => snd?.click());
})();
