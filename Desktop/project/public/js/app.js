// SAINT ANDRÉ GITARAMA — Shared UI & real-time notification helpers
document.addEventListener('DOMContentLoaded', () => {
  // Mobile sidebar toggle
  const toggle = document.getElementById('sidebarToggle');
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  if (toggle && sidebar) {
    toggle.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      overlay?.classList.toggle('show');
    });
    overlay?.addEventListener('click', () => {
      sidebar.classList.remove('open');
      overlay.classList.remove('show');
    });
  }

  // Auto-dismiss alerts
  document.querySelectorAll('[data-auto-dismiss]').forEach((el) => {
    setTimeout(() => {
      el.classList.add('fade');
      setTimeout(() => el.remove(), 300);
    }, 4500);
  });

  // Real-time in-app notifications
  if (typeof io === 'function') {
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('notification:new', (n) => {
      const badge = document.getElementById('unreadBadge');
      if (badge) badge.textContent = String(Number(badge.textContent || 0) + 1);
      showToast(n.title, n.body, '/notifications');
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('SAINT ANDRÉ GITARAMA — ' + n.title, { body: n.body });
      }
    });
    window.SAG_SOCKET = socket;
  }
});

function showToast(title, body, link) {
  let host = document.getElementById('sagToastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'sagToastHost';
    host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;max-width:360px;display:flex;flex-direction:column;gap:10px';
    document.body.appendChild(host);
  }
  const box = document.createElement('div');
  box.className = 'card shadow-lg border-0';
  box.style.cssText = 'border-left:4px solid #C9A227!important;padding:12px 16px;animation:sagSlide .25s ease';
  box.innerHTML = '<div class="d-flex justify-content-between align-items-start gap-2">' +
    '<div><strong style="color:#0B1F3A;font-size:13px">' + escapeHtml(title) + '</strong>' +
    '<div class="small text-muted mt-1" style="line-height:1.4">' + escapeHtml(body) + '</div>' +
    (link ? '<a href="' + link + '" class="small fw-semibold mt-2 d-inline-block" style="color:#C9A227">View details →</a>' : '') +
    '</div><button type="button" class="btn-close btn-close-sm" aria-label="Close"></button></div>';
  box.querySelector('.btn-close').addEventListener('click', () => box.remove());
  host.appendChild(box);
  setTimeout(() => box.remove(), 9000);
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

window.SAG = {
  csrf() {
    return document.querySelector('meta[name="csrf-token"]')?.content || '';
  },
  async api(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.csrf(), ...(options.headers || {}) },
      ...options,
    };
    if (opts.body && typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Request failed');
    return data;
  },
  money(value) {
    return Number(value || 0).toLocaleString('en-RW', { maximumFractionDigits: 0 }) + ' RWF';
  },
};
