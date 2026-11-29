(() => {
  'use strict';
  if (document.getElementById('pepaMusicPanel')) return;

  const style = document.createElement('style');
  style.textContent = `
    #pepaMusicPanel{margin:28px auto;padding:22px;max-width:980px;border-radius:22px;background:#17251f;color:#fff;box-shadow:0 12px 32px #10251b22}
    #pepaMusicPanel *{box-sizing:border-box}
    #pepaMusicPanel .pm-head{display:flex;gap:12px;align-items:center;margin-bottom:14px}
    #pepaMusicPanel .pm-avatar{width:48px;height:48px;display:grid;place-items:center;border-radius:16px;background:#1ed760;color:#10251b;font-size:25px}
    #pepaMusicPanel h2{margin:0;font-size:1.45rem}
    #pepaMusicPanel p{color:#d0ded5;margin:5px 0}
    #pepaMusicPanel .pm-controls{display:flex;gap:9px;flex-wrap:wrap;margin:14px 0}
    #pepaMusicPanel input{flex:1 1 220px;min-width:0;padding:13px;border:1px solid #62766a;border-radius:12px;background:#fff;color:#17251f;font:inherit}
    #pepaMusicPanel button,#pepaMusicPanel a.pm-link{border:0;border-radius:12px;padding:12px 16px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
    #pepaMusicPanel button{background:#1ed760;color:#10251b}
    #pepaMusicPanel button.pm-secondary{background:#31463a;color:white}
    #pepaMusicPanel .pm-suggestions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
    #pepaMusicPanel .pm-suggestions button{background:#31463a;color:white;font-size:.9rem}
    #pepaMusicPanel .pm-result{margin-top:14px;padding:14px;border-radius:14px;background:#24382d}
    #pepaMusicPanel .pm-link{background:#1ed760;color:#10251b;margin-top:8px}
    #pepaMusicPanel .pm-note{font-size:.85rem;color:#b8c9be}
    @media(max-width:560px){#pepaMusicPanel{margin:18px 12px;padding:17px}#pepaMusicPanel .pm-controls>*{width:100%}}
  `;
  document.head.appendChild(style);

  const panel = document.createElement('section');
  panel.id = 'pepaMusicPanel';
  panel.setAttribute('aria-labelledby','pepaMusicTitle');
  panel.innerHTML = `
    <div class="pm-head"><div class="pm-avatar" aria-hidden="true">♫</div><div><p class="eyebrow">ASISTENTE MUSICAL</p><h2 id="pepaMusicTitle">Pepa Música</h2><p>Pídeme música por texto o por voz y te llevaré a Spotify.</p></div></div>
    <div class="pm-controls"><input id="pmPrompt" type="text" autocomplete="off" placeholder="Ej. música alegre de los 80" aria-label="Qué música quieres escuchar"><button id="pmSearch" type="button">Buscar música</button><button id="pmVoice" class="pm-secondary" type="button">🎙️ Hablar con Pepa</button></div>
    <div class="pm-suggestions" aria-label="Ideas musicales">
      <button type="button" data-query="Éxitos de los años 80">Años 80</button><button type="button" data-query="Música alegre para cocinar">Para cocinar</button><button type="button" data-query="Música relajante">Relajante</button><button type="button" data-query="Pop español">Pop español</button><button type="button" data-query="Música romántica">Romántica</button>
    </div>
    <div id="pmStatus" class="pm-result" role="status" aria-live="polite">Dime qué te apetece escuchar. Pepa preparará una búsqueda en Spotify.</div>
    <p class="pm-note">Con Spotify Free puedes abrir búsquedas y listas en Spotify. La reproducción, los anuncios y los controles dependen de la propia aplicación de Spotify; Pepa no puede saltar ni pausar canciones desde aquí.</p>
  `;

  const main = document.querySelector('main');
  const homeMenu = main && main.querySelector('.home-menu');
  const hero = main && main.querySelector('.hero');
  if (homeMenu) homeMenu.insertAdjacentElement('afterend', panel);
  else if (hero) hero.insertAdjacentElement('afterend', panel);
  else if (main) main.prepend(panel);
  else document.body.appendChild(panel);

  const input = panel.querySelector('#pmPrompt');
  const status = panel.querySelector('#pmStatus');
  function searchMusic(raw) {
    const query = String(raw || '').trim();
    if (!query) {
      status.textContent = 'Escribe o dime qué tipo de música te apetece.';
      input.focus();
      return;
    }
    const url = 'https://open.spotify.com/search/' + encodeURIComponent(query);
    status.replaceChildren();
    const msg = document.createElement('p');
    msg.textContent = 'Pepa ha preparado esta búsqueda: ' + query;
    const link = document.createElement('a');
    link.className = 'pm-link';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Abrir búsqueda en Spotify ↗';
    status.append(msg, link);
  }

  panel.querySelector('#pmSearch').addEventListener('click', () => searchMusic(input.value));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') searchMusic(input.value);
  });
  panel.querySelectorAll('[data-query]').forEach(button => {
    button.addEventListener('click', () => {
      input.value = button.dataset.query;
      searchMusic(button.dataset.query);
    });
  });

  const voiceButton = panel.querySelector('#pmVoice');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    voiceButton.addEventListener('click', () => {
      status.textContent = 'Este navegador no ofrece reconocimiento de voz aquí. Puedes escribir tu petición en el campo de arriba.';
    });
    voiceButton.title = 'El reconocimiento de voz depende del navegador';
  } else {
    const recognition = new SpeechRecognition();
    recognition.lang = 'es-ES';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => { voiceButton.disabled = true; voiceButton.textContent = 'Escuchando…'; status.textContent = 'Te escucho. Dime qué música quieres.'; };
    recognition.onresult = event => {
      const phrase = event.results[0][0].transcript;
      input.value = phrase;
      searchMusic(phrase);
    };
    recognition.onerror = event => {
      status.textContent = event.error === 'not-allowed'
        ? 'No hay permiso para usar el micrófono. Puedes escribir tu petición.'
        : 'No he podido entenderte. Inténtalo otra vez o escribe tu petición.';
    };
    recognition.onend = () => { voiceButton.disabled = false; voiceButton.textContent = '🎙️ Hablar con Pepa'; };
    voiceButton.addEventListener('click', () => {
      try { recognition.start(); } catch (_) { status.textContent = 'El micrófono ya está activo. Termina de hablar para continuar.'; }
    });
  }
})();