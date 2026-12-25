const { query } = require('../config/database');
const NotificationService = require('../services/NotificationService');

const SCHOOL_LOCATION = {
  name: 'SAINT ANDRÉ GITARAMA',
  lat: Number(process.env.SCHOOL_LAT) || -2.0685,
  lng: Number(process.env.SCHOOL_LNG) || 29.7485,
};

async function listBuses(user) {
  const staff = ['super_admin', 'school_admin', 'admin', 'transport_manager', 'head_teacher'].includes(user.role);
  const [buses] = await query(
    `SELECT b.*,
            (SELECT bl.latitude FROM bus_locations bl WHERE bl.bus_id = b.id ORDER BY bl.recorded_at DESC, bl.id DESC LIMIT 1) AS latitude,
            (SELECT bl.longitude FROM bus_locations bl WHERE bl.bus_id = b.id ORDER BY bl.recorded_at DESC, bl.id DESC LIMIT 1) AS longitude,
            (SELECT bl.speed FROM bus_locations bl WHERE bl.bus_id = b.id ORDER BY bl.recorded_at DESC, bl.id DESC LIMIT 1) AS speed,
            (SELECT bl.heading FROM bus_locations bl WHERE bl.bus_id = b.id ORDER BY bl.recorded_at DESC, bl.id DESC LIMIT 1) AS heading,
            (SELECT bl.recorded_at FROM bus_locations bl WHERE bl.bus_id = b.id ORDER BY bl.recorded_at DESC, bl.id DESC LIMIT 1) AS last_updated,
            (SELECT te.estimated_arrival FROM transport_events te WHERE te.bus_id = b.id AND te.estimated_arrival IS NOT NULL ORDER BY te.created_at DESC LIMIT 1) AS estimated_arrival
     FROM school_buses b
     ${staff ? '' : 'JOIN bus_parent_access bpa ON bpa.bus_id = b.id AND bpa.parent_user_id = ?'}
     WHERE b.is_active = 1 ORDER BY b.route_name`,
    staff ? [] : [user.id]
  );
  return buses;
}

async function createBus(data) {
  const [r] = await query(
    'INSERT INTO school_buses (plate_number, route_name, driver_name, driver_phone, capacity) VALUES (?, ?, ?, ?, ?)',
    [data.plate_number.toUpperCase(), data.route_name, data.driver_name || null, data.driver_phone || null, Number(data.capacity) || 40]
  );
  return r.insertId;
}

async function updateBusLocation(busId, { latitude, longitude, speed = null, heading = null, recordedAt = null }) {
  const lat = Number(latitude), lng = Number(longitude);
  if (Number.isNaN(lat) || lat < -90 || lat > 90) throw new Error('Invalid latitude.');
  if (Number.isNaN(lng) || lng < -180 || lng > 180) throw new Error('Invalid longitude.');
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  const when = recordedAt ? new Date(recordedAt) : new Date();
  await query(
    `INSERT INTO bus_locations (bus_id, latitude, longitude, speed, heading, recorded_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [busId, lat, lng, speed, heading, fmt(when)]
  );
}

async function createTransportEvent({ busId, eventType, location = '', scheduledTime = null, actualTime = null, estimatedArrival = null, note = '', createdBy = null }) {
  if (!['departure', 'arrival', 'delay', 'route_update'].includes(eventType)) throw new Error('Invalid transport event type.');
  const [r] = await query(
    `INSERT INTO transport_events (bus_id, event_type, location, scheduled_time, actual_time, estimated_arrival, note, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [busId, eventType, location || null, scheduledTime || null, actualTime || new Date(), estimatedArrival || null, note || null, createdBy]
  );
  const [bus] = await query('SELECT * FROM school_buses WHERE id = ?', [busId]);
  const [authorized] = await query('SELECT parent_user_id FROM bus_parent_access WHERE bus_id = ?', [busId]);
  const labels = { departure: 'Bus Departure', arrival: 'Bus Arrival', delay: 'Bus Delay', route_update: 'Bus Route Update' };
  const msg = `SAINT ANDRÉ GITARAMA: ${labels[eventType]} — ${bus[0].route_name} (${bus[0].plate_number})${location ? ' at ' + location : ''}${estimatedArrival ? '. Estimated arrival: ' + new Date(estimatedArrival).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}.`;
  for (const p of authorized) {
    await NotificationService.notify({
      userId: p.parent_user_id, eventType: `transport_${eventType}`,
      title: labels[eventType], body: msg, metadata: { bus_id: busId, transport_event_id: r.insertId },
    });
  }
  return r.insertId;
}

async function listTransportEvents(busId = null) {
  const [rows] = await query(
    `SELECT te.*, b.plate_number, b.route_name, u.full_name AS created_by_name
     FROM transport_events te JOIN school_buses b ON b.id = te.bus_id
     LEFT JOIN users u ON u.id = te.created_by
     ${busId ? 'WHERE te.bus_id = ?' : ''} ORDER BY te.created_at DESC LIMIT 60`,
    busId ? [busId] : []
  );
  return rows;
}

async function getBusLocations(busId) {
  const [rows] = await query(
    'SELECT * FROM bus_locations WHERE bus_id = ? ORDER BY recorded_at DESC LIMIT 60', [busId]
  );
  return rows;
}

async function grantParentAccess(busId, parentUserId) {
  const [r] = await query(
    `INSERT INTO bus_parent_access (bus_id, parent_user_id, consent_verified_at)
     VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE consent_verified_at = NOW()`,
    [busId, parentUserId]
  );
  return r.affectedRows > 0;
}

async function revokeParentAccess(busId, parentUserId) {
  const [r] = await query('DELETE FROM bus_parent_access WHERE bus_id = ? AND parent_user_id = ?', [busId, parentUserId]);
  return r.affectedRows > 0;
}

module.exports = {
  SCHOOL_LOCATION, listBuses, createBus, updateBusLocation, createTransportEvent,
  listTransportEvents, getBusLocations, grantParentAccess, revokeParentAccess,
};
