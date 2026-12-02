(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const token = $('token'), connect = $('connect'), voice = $('voice'), text = $('text'), generate = $('generate');
  const cfg = window.STUDIO_CONFIG || {};
  const max = Number.isSafeInteger(cfg.maxChars) && cfg.maxChars > 0 ? Math.min(cfg.maxChars, 2500) : 2500;
  const plural = new Intl.PluralRules('ru');
  const words = {one:'символ',few:'символа',many:'символов',other:'символов'};
  function backend() {
    if (typeof cfg.apiBase !== 'string' || !cfg.apiBase.trim()) return null;
    try {
      const u = new URL(cfg.apiBase, location.href);
      if (u.username || u.password || u.search || u.hash) return null;
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname))) return null;
      return u.href.replace(/\/+$/, '');
    } catch { return null; }
  }
  const base = backend(); let authorized = false, busy = '', authToken = '', prevURL, prevFile;
  function message(id, msg, state = '') { const el = $(id); el.textContent = msg; el.dataset.status = state; }
  const resetVoices = (label) => voice.replaceChildren(new Option(label, ''));
  function sync() {
    const n = text.value.length; // Same UTF-16 length limit as the speech endpoint.
    $('chars').textContent = `${n.toLocaleString('ru-RU')} ${words[plural.select(n)]}`;
    $('limit').textContent = `Лимит: ${max.toLocaleString('ru-RU')}`;
    $('count').classList.toggle('excess', n > max); text.setAttribute('aria-invalid', String(n > max));
    token.disabled = !base || !!busy; connect.disabled = !base || !token.value.trim() || !!busy;
    voice.disabled = !authorized || !!busy; generate.disabled = !authorized || !voice.value || !!busy || !text.value.trim() || n > max;
    generate.lastElementChild.textContent = busy === 'speech' ? 'Генерирую…' : 'Создать озвучку';
  }
  async function req(path, key, options = {}) {
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), path === 'speech' ? 180000 : 30000);
    try {
      const response = await fetch(`${base}/${path}`, { ...options, headers: { ...(options.headers || {}), 'X-Studio-Token': key }, signal: ac.signal, mode:'cors', cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error' });
      if (!response.ok) {
        const notes = {401:'Код доступа отклонён.',403:'Нет доступа к студии или голосу.',413:`Слишком длинный текст. Раздели его на блоки.`,429:'Достигнут лимит запросов или кредитов.'};
        let reason = notes[response.status] || `Ошибка сервера (${response.status}).`;
        let info; try { info = await response.json(); } catch { /* not JSON */ }
        if (typeof info?.error === 'string' && info.error.trim() && !info.error.includes(key)) reason += ` ${info.error.slice(0,200)}`;
        throw new Error(reason);
      }
      if (path === 'voices') return await response.json();
      if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'audio/mpeg') throw new Error('Вместо MP3 пришёл другой формат.');
      const blob = await response.blob(); if (!blob.size) throw new Error('Сервер вернул пустой MP3.'); return blob;
    } finally { clearTimeout(timer); }
  }
  function detail(e) { if (e?.name === 'AbortError') return 'Сервер не ответил вовремя.'; if (e instanceof TypeError) return 'Нет связи с сервером.'; return e?.message || 'Неизвестная ошибка.'; }
  token.addEventListener('input', () => { authorized = false; authToken = ''; resetVoices('Сначала подключи студию'); message('connection','Код хранится только до закрытия страницы.'); sync(); });
  token.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !connect.disabled) connect.click(); });
  connect.addEventListener('click', async () => {
    if (connect.disabled) return;
    authorized = false; authToken = ''; const candidate = token.value.trim(); busy = 'voices'; resetVoices('Загружаю список…'); sync(); message('connection','Проверяю доступ и загружаю голоса…');
    try {
      const result = await req('voices', candidate);
      const rank = s => /^savtsov pro 2$/i.test(s.trim()) ? 2 : /^savtsov pro$/i.test(s.trim()) ? 1 : 0;
      const list = (Array.isArray(result?.voices) ? result.voices : []).filter(v => typeof v?.name === 'string' && typeof v?.id === 'string' && v.id.trim() && rank(v.name)).sort((a,b) => rank(b.name)-rank(a.name));
      if (!list.length) throw new Error('В этом аккаунте не найдены Savtsov Pro или Savtsov Pro 2.');
      voice.replaceChildren(...list.map(v=>new Option(v.name, v.id))); authToken = candidate; authorized = true; message('connection','Подключено. Доступные голоса загружены.', 'success');
    } catch (e) { resetVoices('Нет доступных голосов'); message('connection', detail(e), 'error'); }
    finally {busy = ''; sync();}
  });
  text.addEventListener('input', sync); voice.addEventListener('change', sync);
  generate.addEventListener('click', async () => {
    if (generate.disabled) return;
    const source = text.value, id = voice.value, label = voice.selectedOptions[0].textContent;
    busy = 'speech'; sync(); message('status',`Генерирую дорожку: ${label}. Не закрывай страницу.`);
    try {
      const blob = await req('speech', authToken, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({text:source,voiceId:id})});
      const old = prevURL; prevURL = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
      const filename = `${label.toLowerCase().replace(/\s+/g,'-')}_${stamp}.mp3`;
      $('audio').src = prevURL; $('download').href = prevURL; $('download').download = filename;
      $('output').hidden = false; if (old) URL.revokeObjectURL(old);
      prevFile = typeof File === 'function' ? new File([blob],filename,{type:'audio/mpeg'}) : null;
      let canShare = false; try {canShare = !!(prevFile && navigator.canShare?.({files:[prevFile]}));} catch { /* Download remains available. */ }
      $('share').hidden = !canShare; message('status',`Дорожка готова · ${label}`, 'success');
    } catch (e) { message('status',`${detail(e)} Новая дорожка не получена. Автоматического повтора нет.`, 'error'); }
    finally { busy = ''; sync(); }
  });
  $('share').addEventListener('click', async () => { if (!prevFile) return; try {await navigator.share({files:[prevFile],title:'Озвучка для монтажа'});} catch (e) {if (e.name !== 'AbortError') message('status','Не получилось открыть меню. Скачай MP3 и прикрепи вручную.', 'error');} });
  if (!base) message('connection','Сервер озвучки пока не подключён. Не вводи код: генерация недоступна.', 'error');
  sync();
})();
