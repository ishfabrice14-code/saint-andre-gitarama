const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const registerController = require('../controllers/registerController');
const { redirectIfAuthenticated } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { uploadPhotoSafe } = require('../middleware/upload');

router.get('/login', redirectIfAuthenticated, authController.showLogin);
router.post('/login', authLimiter, redirectIfAuthenticated, authController.login);
router.post('/logout', authController.logout);

// Open public registration for students, parents and teachers
router.get('/register', redirectIfAuthenticated, registerController.showRegister);
router.post('/register', authLimiter, redirectIfAuthenticated, uploadPhotoSafe,
  registerController.validateRegistration, registerController.register);
router.get('/register/:role', redirectIfAuthenticated, registerController.showRegister);
router.post('/register/:role', authLimiter, redirectIfAuthenticated, uploadPhotoSafe,
  registerController.validateRegistration, registerController.register);

// Role-specific login forms
for (const role of ['student', 'parent', 'teacher']) {
  router.get(`/${role}/login`, redirectIfAuthenticated, registerController.showRoleLogin(role));
  router.post(`/${role}/login`, authLimiter, redirectIfAuthenticated, registerController.roleLogin(role));
}

router.get('/admin/login', redirectIfAuthenticated, registerController.showAdminLogin);
router.post('/admin/login', authLimiter, redirectIfAuthenticated, registerController.adminLogin);

module.exports = router;
