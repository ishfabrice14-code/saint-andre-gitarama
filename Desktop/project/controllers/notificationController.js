const Notification = require('../models/Notification');
const { setFlash } = require('../middleware/auth');

async function index(req, res, next) {
  try {
    const unreadOnly = req.query.unread === '1';
    const { rows, paging } = await Notification.listForUser(req.session.user.id, {
      page: req.query.page || 1, unreadOnly,
    });
    const [stats, recipients] = await Promise.all([
      ['super_admin', 'school_admin', 'admin', 'head_teacher'].includes(req.session.user.role)
        ? Notification.deliveryStats() : Promise.resolve([]),
      Notification.getRecipients(req.session.user.id),
    ]);
    res.render('notifications/index', { title: 'Notifications', activeNav: 'notifications', rows, paging, stats, unreadOnly, recipients });
  } catch (err) { next(err); }
}

async function markRead(req, res, next) {
  try {
    await Notification.markRead(req.session.user.id, req.params.id);
    if (req.path.startsWith('/api/')) return res.json({ success: true });
    res.redirect('/notifications');
  } catch (err) { next(err); }
}

async function markAllRead(req, res, next) {
  try {
    const count = await Notification.markAllRead(req.session.user.id);
    setFlash(req, 'success', `${count} notification(s) marked as read.`);
    if (req.path.startsWith('/api/')) return res.json({ success: true, count });
    res.redirect('/notifications');
  } catch (err) { next(err); }
}

async function compose(req, res, next) {
  try {
    const title = String(req.body.title || '').trim();
    const body = String(req.body.body || '').trim();
    if (!title || !body) {
      setFlash(req, 'error', 'Title and message are required.');
      return res.redirect('/notifications');
    }
    const rawRecipients = Array.isArray(req.body.recipient_ids) ? req.body.recipient_ids
      : (req.body.recipient_ids ? String(req.body.recipient_ids).split(',') : []);
    const roles = Array.isArray(req.body.roles) ? req.body.roles : (req.body.roles ? [req.body.roles] : []);
    const sent = await Notification.sendCustom({
      sender: req.session.user,
      recipientIds: rawRecipients,
      roles,
      title, body,
      eventType: req.body.event_type || 'school_notice',
    });
    setFlash(req, 'success', `Sent ${sent} notification(s).`);
    res.redirect('/notifications');
  } catch (err) { next(err); }
}

async function registerToken(req, res, next) {
  try {
    await Notification.registerFcmToken(req.session.user.id, req.body.token, req.body.device_type || 'web');
    res.json({ success: true, message: 'Push token registered.' });
  } catch (err) { next(err); }
}

async function apiUnread(req, res, next) {
  try {
    const { rows, paging } = await Notification.listForUser(req.session.user.id, { unreadOnly: true, pageSize: 20 });
    res.json({ success: true, data: rows, unread: paging.total });
  } catch (err) { next(err); }
}

module.exports = { index, markRead, markAllRead, compose, registerToken, apiUnread };
