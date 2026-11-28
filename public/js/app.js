// Small progressive enhancements. Every page works without this file.
(function () {
  'use strict';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  // Let the styled title card show through when a thumbnail can't load.
  $$('img[data-hide-on-error]').forEach(function (img) {
    var hide = function () { img.remove(); };
    if (img.complete && img.naturalWidth === 0) hide();
    else img.addEventListener('error', hide);
  });

  // Mobile navigation.
  var toggle = $('.nav-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var nav = $('#site-nav');
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  // Confirm destructive actions.
  $$('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      if (!window.confirm(form.dataset.confirm)) e.preventDefault();
    });
  });
  $$('button[data-confirm-button]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      if (!window.confirm(btn.dataset.confirmButton)) e.preventDefault();
    });
  });

  // Credits editor: add / remove rows, custom "Other" roles, member search.
  var rows = $('[data-credit-rows]');
  var template = $('#credit-row-template');
  if (rows && template) {
    var setupRow = function (row) {
      var roleSelect = $('[data-credit-role]', row);
      var custom = $('.credit-custom', row);
      roleSelect.addEventListener('change', function () {
        custom.hidden = roleSelect.value !== 'Other';
        if (!custom.hidden && !custom.value) custom.focus();
      });
      memberSearch(row);
    };
    $$('[data-credit-row]', rows).forEach(setupRow);

    $$('[data-add-credit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = template.content.firstElementChild.cloneNode(true);
        var isOther = btn.dataset.addCredit === 'Other';
        $('[data-credit-role]', row).value = btn.dataset.addCredit;
        rows.appendChild(row);
        setupRow(row);
        $('.credit-custom', row).hidden = !isOther;
        $(isOther ? '.credit-custom' : '[data-member-search]', row).focus();
      });
    });
    rows.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-remove-credit]');
      if (!btn) return;
      var row = btn.closest('[data-credit-row]');
      if ($$('[data-credit-row]', rows).length > 1) row.remove();
      else {
        $('[data-member-search]', row).value = '';
        $('[data-member-handle]', row).value = '';
        $('[data-member-tag]', row).textContent = '';
      }
    });
  }

  // Search FilmHouse members as you type, showing enough (name, @username, school, verified) to
  // pick the right person among similar names. Anything else becomes "Unregistered crew".
  function memberSearch(row) {
    var input = $('[data-member-search]', row);
    var handle = $('[data-member-handle]', row);
    var tag = $('[data-member-tag]', row);
    var list = document.createElement('ul');
    list.className = 'member-results';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    input.parentElement.appendChild(list);
    var results = [];
    var active = -1;
    var timer;
    var seq = 0;

    var setTag = function () {
      tag.textContent = handle.value ? '@' + handle.value : input.value.trim() ? 'Unregistered crew' : '';
      tag.classList.toggle('is-member', Boolean(handle.value));
    };
    var close = function () { list.hidden = true; active = -1; };
    var choose = function (i) {
      var m = results[i];
      if (m) {
        input.value = m.name;
        handle.value = m.username;
      } else {
        handle.value = '';
      }
      setTag();
      close();
    };
    var option = function (className, onPick) {
      var li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.className = className;
      li.addEventListener('mousedown', function (e) { e.preventDefault(); onPick(); });
      list.appendChild(li);
      return li;
    };
    var render = function (q) {
      list.textContent = '';
      results.forEach(function (m, i) {
        var li = option('member-option' + (i === active ? ' is-active' : ''), function () { choose(i); });
        var avatar = document.createElement('span');
        avatar.className = 'avatar avatar-xs';
        avatar.textContent = m.initials;
        var text = document.createElement('span');
        text.className = 'member-option-text';
        var name = document.createElement('strong');
        name.textContent = m.name;
        var meta = document.createElement('span');
        meta.className = 'small muted';
        meta.textContent = '@' + m.username + (m.school ? ' · ' + (m.affiliation ? m.affiliation + ', ' : '') + m.school : '');
        text.append(name, meta);
        li.append(avatar, text);
        if (m.verified) {
          var badge = document.createElement('span');
          badge.className = 'badge badge-verified';
          badge.textContent = 'Verified';
          li.append(badge);
        }
      });
      var plain = option('member-option member-option-plain' + (active === results.length ? ' is-active' : ''), function () { choose(-1); });
      plain.textContent = 'Add “' + q + '” as unregistered crew';
      list.hidden = false;
    };

    input.addEventListener('input', function () {
      handle.value = ''; // typing again unlinks the previous pick
      setTag();
      clearTimeout(timer);
      var q = input.value.trim().replace(/^@/, '');
      if (q.length < 2) return close();
      timer = setTimeout(function () {
        var mine = ++seq;
        fetch('/api/members?q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : { members: [] }; })
          .then(function (data) {
            if (mine !== seq) return;
            results = data.members || [];
            active = -1;
            render(q);
          })
          .catch(close);
      }, 180);
    });
    input.addEventListener('keydown', function (e) {
      if (list.hidden) return;
      var max = results.length; // the last option is "add as unregistered crew"
      var q = input.value.trim().replace(/^@/, '');
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(max, active + 1); render(q); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(q); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active === max ? -1 : active); }
      else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', function () { setTimeout(close, 150); });
  }

  // Runtime: fill it in from the video link unless the user typed one.
  var runtimeInput = $('[data-runtime]');
  var videoField = $('[data-video-preview]');
  if (runtimeInput && videoField) {
    var runtimeStatus = $('[data-runtime-status]');
    var touched = Boolean(runtimeInput.value);
    runtimeInput.addEventListener('input', function () { touched = true; });
    var fmt = function (sec) {
      sec = Math.round(sec);
      var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = String(sec % 60).padStart(2, '0');
      return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
    };
    var fill = function (sec, source) {
      if (!sec || touched) return;
      runtimeInput.value = fmt(sec);
      runtimeStatus.textContent = 'Detected from ' + source + ' — you can change it.';
    };
    var notFound = function () {
      if (!touched) runtimeStatus.textContent = "Couldn't read the length automatically — please type it (MM:SS).";
    };
    var lastUrl = '';
    var detect = function () {
      var url = videoField.value.trim();
      if (!url || url === lastUrl) return;
      lastUrl = url;
      if (!touched) runtimeStatus.textContent = 'Checking the video length…';
      fetch('/api/video-meta?url=' + encodeURIComponent(url), { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (meta) {
          if (!meta) return notFound();
          if (meta.duration) return fill(meta.duration, meta.provider === 'vimeo' ? 'Vimeo' : 'YouTube');
          if (meta.provider === 'youtube') {
            return youtubeDuration(meta.id).then(function (sec) { if (sec) fill(sec, 'YouTube'); else notFound(); });
          }
          notFound();
        })
        .catch(notFound);
    };
    videoField.addEventListener('change', detect);
    videoField.addEventListener('blur', detect);
  }

  // YouTube's official player API reports a video's length without an API key.
  var ytReady;
  function youtubeDuration(id) {
    ytReady = ytReady || new Promise(function (resolve, reject) {
      window.onYouTubeIframeAPIReady = function () { resolve(window.YT); };
      var s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = reject;
      document.head.appendChild(s);
      setTimeout(function () { reject(new Error('timeout')); }, 8000);
    });
    return ytReady.then(function (YT) {
      return new Promise(function (resolve) {
        var holder = document.createElement('div');
        holder.className = 'yt-probe';
        document.body.appendChild(holder);
        var player;
        var finished = false;
        var done = function (sec) {
          if (finished) return;
          finished = true;
          try { player.destroy(); } catch (e) { /* already gone */ }
          if (holder.parentNode) holder.parentNode.removeChild(holder);
          resolve(sec);
        };
        player = new YT.Player(holder, {
          videoId: id,
          width: 1,
          height: 1,
          playerVars: { controls: 0 },
          events: {
            onReady: function () { done(player.getDuration() || 0); },
            onError: function () { done(0); },
          },
        });
        setTimeout(function () { done(0); }, 8000);
      });
    }).catch(function () { return 0; });
  }

  // Optional fields that appear only when relevant (e.g. "Other" craft or institution).
  $$('[data-reveal]').forEach(function (box) {
    var target = document.getElementById(box.dataset.reveal);
    var sync = function () { target.hidden = !box.checked; };
    box.addEventListener('change', sync);
    sync();
  });
  $$('[data-reveal-target]').forEach(function (select) {
    var target = document.getElementById(select.dataset.revealTarget);
    var sync = function () { target.hidden = select.value !== select.dataset.revealValue; };
    select.addEventListener('change', sync);
    sync();
  });

  // Live preview of the embedded film while filling in the link.
  var videoInput = $('[data-video-preview]');
  if (videoInput) {
    var preview = $('.video-preview');
    var update = function () {
      var embed = toEmbed(videoInput.value);
      if (!embed) { preview.hidden = true; preview.innerHTML = ''; return; }
      if (preview.dataset.src === embed) return;
      preview.dataset.src = embed;
      preview.innerHTML = '';
      var iframe = document.createElement('iframe');
      iframe.src = embed;
      iframe.title = 'Preview';
      iframe.allow = 'fullscreen; picture-in-picture';
      preview.appendChild(iframe);
      preview.hidden = false;
    };
    videoInput.addEventListener('change', update);
    videoInput.addEventListener('blur', update);
    update();
  }

  function toEmbed(raw) {
    var url;
    try { url = new URL(raw.trim()); } catch (e) { return null; }
    var host = url.hostname.replace(/^www\.|^m\./, '');
    var parts = url.pathname.split('/').filter(Boolean);
    var yt = /^[A-Za-z0-9_-]{11}$/;
    var id = null;
    if (host === 'youtu.be') id = parts[0];
    else if (host === 'youtube.com') id = url.searchParams.get('v') || (['embed', 'shorts', 'live'].indexOf(parts[0]) >= 0 ? parts[1] : null);
    if (id && yt.test(id)) return 'https://www.youtube-nocookie.com/embed/' + id;
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      var vid = parts.slice().reverse().find(function (p) { return /^\d{5,12}$/.test(p); });
      if (vid) return 'https://player.vimeo.com/video/' + vid + '?dnt=1';
    }
    return null;
  }

  // Word meter for recommendations.
  $$('textarea[data-min-words]').forEach(function (area) {
    var min = Number(area.dataset.minWords);
    var meter = area.closest('form').querySelector('.word-meter');
    var bar = $('.word-meter-bar span', meter);
    var label = $('.word-meter-label', meter);
    var update = function () {
      var words = (area.value.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
      bar.style.width = Math.min(100, (words / min) * 100) + '%';
      meter.classList.toggle('is-ready', words >= min);
      label.textContent = words >= min
        ? words + ' words — ready to publish'
        : words + ' / ' + min + ' words · ' + (min - words) + ' to go';
    };
    area.addEventListener('input', update);
    update();
  });

  // Filter recommendations by craft.
  var recFilter = $('[data-rec-filter]');
  if (recFilter) {
    recFilter.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-role]');
      if (!btn) return;
      $$('button', recFilter).forEach(function (b) { b.classList.toggle('active', b === btn); });
      $$('.recommendation[data-role]').forEach(function (rec) {
        rec.hidden = btn.dataset.role !== '' && rec.dataset.role !== btn.dataset.role;
      });
    });
  }

  // Collapse long recommendations, unless one is linked directly.
  $$('.collapsible').forEach(function (el) {
    if (el.scrollHeight < 340 || location.hash === '#' + el.closest('[id]').id) return;
    el.classList.add('is-collapsed');
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'link-button read-more small';
    more.textContent = 'Read the full recommendation ↓';
    more.addEventListener('click', function () {
      el.classList.remove('is-collapsed');
      more.remove();
    });
    el.after(more);
  });

  // Preview the chosen set photo.
  $$('[data-image-preview]').forEach(function (input) {
    var img = input.parentElement.querySelector('.file-drop-preview');
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) { img.hidden = true; return; }
      img.src = URL.createObjectURL(file);
      img.hidden = false;
    });
  });

  // Bulletin board: the City list follows the chosen Country.
  var countrySelect = $('[data-country-select]');
  var citySelect = $('[data-city-select]');
  if (countrySelect && citySelect) {
    var syncCities = function () {
      var country = countrySelect.value;
      var usable = country && country !== 'remote';
      citySelect.disabled = !usable;
      $$('option[data-country]', citySelect).forEach(function (o) {
        o.hidden = o.dataset.country !== country;
        if (o.hidden && o.selected) citySelect.value = '';
      });
    };
    countrySelect.addEventListener('change', syncCities);
    syncCities();
  }

  // Direct messages: keep the thread at the latest message and poll for new ones.
  var thread = $('[data-thread]');
  if (thread) {
    var scrollDown = function () { thread.scrollTop = thread.scrollHeight; };
    scrollDown();
    var pollUrl = thread.dataset.pollUrl;
    var poll = function () {
      var all = thread.querySelectorAll('[data-message-id]');
      var after = all.length ? all[all.length - 1].dataset.messageId : 0;
      fetch(pollUrl + '?after=' + after, { headers: { Accept: 'text/html' } })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (html) {
          if (!html.trim()) return;
          var atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
          var holder = document.createElement('div');
          holder.innerHTML = html; // server-rendered and escaped by the same templates as the page
          while (holder.firstElementChild) thread.appendChild(holder.firstElementChild);
          if (atBottom) scrollDown();
        })
        .catch(function () { /* try again next tick */ });
    };
    if (pollUrl) setInterval(function () { if (!document.hidden) poll(); }, 10000);
    var box = $('[data-message-input]');
    if (box) {
      box.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) box.form.requestSubmit();
      });
    }
  }
})();
