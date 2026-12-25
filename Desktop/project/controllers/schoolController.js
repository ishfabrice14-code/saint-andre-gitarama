const fs = require('fs');
const path = require('path');
const School = require('../models/School');
const PdfService = require('../services/PdfService');
const { hasPermission, setFlash } = require('../middleware/auth');
const { IMAGE_DIR } = require('../middleware/schoolLogo');

const EDITABLE_ROLES = ['super_admin', 'school_admin', 'admin'];

const canEditSchool = (role) =>
  EDITABLE_ROLES.includes(role) || hasPermission(role, 'school.manage');

async function index(req, res, next) {
  try {
    const [facts, settings] = await Promise.all([School.getFacts(), School.getSettings()]);
    res.render('school/index', {
      title: 'School Information',
      activeNav: 'school',
      facts,
      settings,
      canEdit: canEditSchool(req.session.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function edit(req, res, next) {
  try {
    if (!canEditSchool(req.session.user.role)) {
      return res.status(403).render('error', {
        title: 'Forbidden', code: 403, message: 'You are not allowed to edit school information.',
      });
    }
    await School.updateSettings(req.body || {});
    setFlash(req, 'success', 'School information updated.');
    return res.redirect('/school');
  } catch (err) {
    next(err);
  }
}

async function uploadLogo(req, res, next) {
  try {
    if (!canEditSchool(req.session.user.role)) {
      return res.status(403).render('error', {
        title: 'Forbidden', code: 403, message: 'You are not allowed to change the school logo.',
      });
    }
    if (!req.file) {
      setFlash(req, 'error', 'Please choose a logo image first (PNG, JPG, WEBP or SVG, max 2 MB).');
      return res.redirect('/school');
    }
    const previous = (await School.getSettings()).logo;
    await School.updateLogo(req.file.filename);
    PdfService.setLogoFile(req.file.filename);
    if (previous && previous.startsWith('school-logo-') && previous !== req.file.filename) {
      const oldPath = path.join(IMAGE_DIR, path.basename(previous));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    setFlash(req, 'success', 'Official school logo updated across all pages and PDF documents.');
    return res.redirect('/school');
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    return next(err);
  }
}

module.exports = { index, edit, uploadLogo };
