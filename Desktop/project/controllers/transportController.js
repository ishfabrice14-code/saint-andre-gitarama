const Transport = require('../models/Transport');
const Communication = require('../models/Communication');
const { setFlash } = require('../middleware/auth');

function isStaff(role) {
  return ['super_admin', 'school_admin', 'admin', 'transport_manager', 'head_teacher'].includes(role);
}

async function index(req, res, next) {
  try {
    const user = req.session.user;
    const staff = isStaff(user.role);
    const [buses, events, children, allParents] = await Promise.all([
      Transport.listBuses(user),
      staff ? Transport.listTransportEvents(req.query.bus_id || null) : [],
      user.role === 'parent' ? Communication.getChildrenOfParent(user.id) : [],
      staff ? require('../config/database').query("SELECT id, full_name FROM users WHERE role = 'parent' AND is_active = 1 ORDER BY full_name").then((r) => r[0]) : [],
    ]);
    res.render('transport/index', {
      title: 'Transport & GPS Tracking', activeNav: 'transport',
      buses, events, staff, children, allParents,
      school: Transport.SCHOOL_LOCATION,
    });
  } catch (err) { next(err); }
}

async function createBus(req, res, next) {
  try {
    await Transport.createBus(req.body);
    setFlash(req, 'success', `Bus ${req.body.plate_number.toUpperCase()} registered.`);
    res.redirect('/transport');
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY' ? 'A bus with this plate number already exists.' : err.message);
    res.redirect('/transport');
  }
}

async function updateLocation(req, res, next) {
  try {
    await Transport.updateBusLocation(req.params.id, req.body);
    if (req.path.startsWith('/api/')) return res.json({ success: true, message: 'GPS location recorded.' });
    setFlash(req, 'success', 'Bus GPS location updated.');
    res.redirect('/transport');
  } catch (err) {
    if (req.path.startsWith('/api/')) return res.status(400).json({ success: false, message: err.message });
    setFlash(req, 'error', err.message);
    res.redirect('/transport');
  }
}

async function createEvent(req, res, next) {
  try {
    await Transport.createTransportEvent({
      busId: req.params.id || req.body.bus_id,
      eventType: req.body.event_type,
      location: req.body.location || '',
      estimatedArrival: req.body.estimated_arrival || null,
      note: req.body.note || '',
      createdBy: req.session.user.id,
    });
    setFlash(req, 'success', 'Transport event logged and authorized parents notified.');
    res.redirect('/transport');
  } catch (err) {
    setFlash(req, 'error', err.message);
    res.redirect('/transport');
  }
}

async function grantAccess(req, res, next) {
  try {
    await Transport.grantParentAccess(req.body.bus_id, req.body.parent_user_id);
    setFlash(req, 'success', 'Verified parent granted bus tracking access.');
    res.redirect('/transport');
  } catch (err) { next(err); }
}

async function revokeAccess(req, res, next) {
  try {
    await Transport.revokeParentAccess(req.body.bus_id, req.body.parent_user_id);
    setFlash(req, 'success', 'Parent bus tracking access revoked.');
    res.redirect('/transport');
  } catch (err) { next(err); }
}

async function apiLocations(req, res, next) {
  try {
    const user = req.session.user;
    const busId = req.params.id;
    const buses = await Transport.listBuses(user);
    if (!buses.some((b) => String(b.id) === String(busId))) {
      return res.status(403).json({ success: false, message: 'You are not authorized to track this bus.' });
    }
    const [locations, events] = await Promise.all([
      Transport.getBusLocations(busId), Transport.listTransportEvents(busId),
    ]);
    res.json({ success: true, bus: buses.find((b) => String(b.id) === String(busId)), locations, events });
  } catch (err) { next(err); }
}

module.exports = { index, createBus, updateLocation, createEvent, grantAccess, revokeAccess, apiLocations };
