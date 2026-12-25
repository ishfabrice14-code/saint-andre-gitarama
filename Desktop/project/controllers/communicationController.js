const Communication = require('../models/Communication');
const { setFlash } = require('../middleware/auth');

// ---- Messages ----
async function messages(req, res, next) {
  try {
    const user = req.session.user;
    const box = req.query.box || 'inbox';
    const search = String(req.query.search || '').trim();
    const [rows, recipients, children] = await Promise.all([
      Communication.listMessages(user.id, { box, search }),
      Communication.getAllowedRecipients(user),
      user.role === 'parent' ? Communication.getChildrenOfParent(user.id) : [],
    ]);
    res.render('communication/messages', { title: 'Messages', activeNav: 'messages', rows, box, search, recipients, children });
  } catch (err) { next(err); }
}

async function sendMessage(req, res, next) {
  try {
    const user = req.session.user;
    const allowed = await Communication.getAllowedRecipients(user);
    if (!allowed.some((u) => String(u.id) === String(req.body.recipient_id))) {
      setFlash(req, 'error', 'You are not authorized to message this recipient.');
      return res.redirect('/messages');
    }
    await Communication.sendMessage({
      senderId: user.id, recipientId: req.body.recipient_id,
      studentId: req.body.student_id || null, subject: req.body.subject, body: req.body.body,
    });
    setFlash(req, 'success', 'Message sent.');
    res.redirect('/messages?box=sent');
  } catch (err) { next(err); }
}

async function markMessageRead(req, res, next) {
  try {
    await Communication.markMessageRead(req.session.user.id, req.params.id);
    res.redirect('/messages');
  } catch (err) { next(err); }
}

// ---- Announcements ----
async function announcements(req, res, next) {
  try {
    const rows = await Communication.listAnnouncements(req.session.user);
    const canPost = ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant'].includes(req.session.user.role);
    const classes = await require('../models/ClassModel').listClasses();
    res.render('communication/announcements', { title: 'Announcements', activeNav: 'announcements', rows, canPost, classes });
  } catch (err) { next(err); }
}

async function createAnnouncement(req, res, next) {
  try {
    const out = await Communication.createAnnouncement({
      title: req.body.title, body: req.body.body, audience: req.body.audience || 'all',
      classId: req.body.class_id || null, pinned: req.body.pinned === '1', publishedBy: req.session.user.id,
    });
    setFlash(req, 'success', `Announcement published. ${out.sent} notification(s) sent.`);
    res.redirect('/announcements');
  } catch (err) { next(err); }
}

async function deleteAnnouncement(req, res, next) {
  try {
    await Communication.deleteAnnouncement(req.params.id);
    setFlash(req, 'success', 'Announcement removed.');
    res.redirect('/announcements');
  } catch (err) { next(err); }
}

module.exports = {
  messages, sendMessage, markMessageRead,
  announcements, createAnnouncement, deleteAnnouncement,
};
