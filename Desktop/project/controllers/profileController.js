const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const User = require('../models/User');
const { setFlash, ROLE_LABELS } = require('../middleware/auth');
const { deletePhoto } = require('../middleware/upload');

async function getProfile(userId, role) {
  const [rows] = await query(
    `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.avatar, u.role,
            u.is_active, u.last_login_at, u.created_at,
            (SELECT photo FROM students WHERE user_id = u.id LIMIT 1) AS student_photo,
            (SELECT student_no FROM students WHERE user_id = u.id LIMIT 1) AS student_no,
            (SELECT photo FROM teachers WHERE user_id = u.id LIMIT 1) AS teacher_photo,
            (SELECT employee_no FROM teachers WHERE user_id = u.id LIMIT 1) AS employee_no,
            (SELECT id FROM parents WHERE user_id = u.id LIMIT 1) AS parent_id
     FROM users u WHERE u.id = ? LIMIT 1`,
    [userId]
  );
  const user = rows[0] || {};
  user.avatar_url = user.avatar || (role === 'student' ? user.student_photo : null)
    || (role === 'teacher' ? user.teacher_photo : null) || '';
  user.role_label = ROLE_LABELS[role] || role;
  return user;
}

async function show(req, res, next) {
  try {
    const profile = await getProfile(req.session.user.id, req.session.user.role);
    res.render('profile/index', { title: 'My Profile', activeNav: 'profile', profile });
  } catch (err) { next(err); }
}

async function update(req, res, next) {
  const payload = req.body || {};
  try {
    const fullName = String(payload.full_name || '').trim();
    const phone = String(payload.phone || '').trim() || null;
    const newPassword = String(payload.password || '');
    const currentPassword = String(payload.current_password || '');
    const photo = req.file ? req.file.filename : null;

    if (!fullName || fullName.length > 120) {
      if (photo) deletePhoto(photo);
      setFlash(req, 'error', 'Please provide a valid full name.');
      return res.redirect('/profile');
    }
    if (phone && phone.length > 30) {
      if (photo) deletePhoto(photo);
      setFlash(req, 'error', 'Phone number is too long.');
      return res.redirect('/profile');
    }

    const user = await User.findByIdWithPassword(req.session.user.id);
    if (!user) {
      if (photo) deletePhoto(photo);
      setFlash(req, 'error', 'Account not found.');
      return res.redirect('/profile');
    }
    if (newPassword) {
      if (newPassword.length < 8) {
        if (photo) deletePhoto(photo);
        setFlash(req, 'error', 'New password must be at least 8 characters.');
        return res.redirect('/profile');
      }
      const ok = await User.verifyPassword(currentPassword, user.password_hash);
      if (!ok) {
        if (photo) deletePhoto(photo);
        setFlash(req, 'error', 'Current password is incorrect.');
        return res.redirect('/profile');
      }
      const hash = await bcrypt.hash(newPassword, 12);
      await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
    }

    const avatarUpdate = photo ? ', avatar = ?' : '';
    const avatarParams = photo ? [fullName, phone, photo, user.id] : [fullName, phone, user.id];
    await query(`UPDATE users SET full_name = ?, phone = ?${avatarUpdate} WHERE id = ?`, avatarParams);

    if (photo) {
      const role = req.session.user.role;
      if (role === 'student') {
        await query('UPDATE students SET photo = ? WHERE user_id = ?', [photo, user.id]);
      } else if (role === 'teacher') {
        await query('UPDATE teachers SET photo = ? WHERE user_id = ?', [photo, user.id]);
      }
    }

    req.session.user.full_name = fullName;
    if (photo) req.session.user.avatar = photo;
    setFlash(req, 'success', photo
      ? 'Profile and photo updated successfully.'
      : 'Profile updated successfully.');
    return res.redirect('/profile');
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    return next(err);
  }
}

module.exports = { show, update };
