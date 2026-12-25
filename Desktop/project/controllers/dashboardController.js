const Dashboard = require('../models/Dashboard');
const Notification = require('../models/Notification');
const Transport = require('../models/Transport');
const { formatMoney, formatDate } = require('../models/helpers');

const ROLE_GROUP = {
  super_admin: 'admin',
  school_admin: 'admin',
  admin: 'admin',
  head_teacher: 'admin',
  teacher: 'teacher',
  accountant: 'accountant',
  transport_manager: 'transport',
  student: 'student',
  parent: 'parent',
};

const TITLES = {
  admin: 'School Overview',
  teacher: 'Teacher Workspace',
  accountant: 'Finance Overview',
  transport: 'Transport Overview',
  student: 'My Learning Dashboard',
  parent: 'Parent Portal',
};

const SUBTITLES = {
  admin: 'Live summary of academics, attendance, finance and operations',
  teacher: 'Your classes, subjects, marks and attendance at a glance',
  accountant: 'Collections, outstanding balances and payment activity',
  transport: 'Fleet status, bus routes and daily gate activity',
  student: 'Your attendance, results, fees and school updates',
  parent: 'Linked children, academic progress and fee balances',
};

const toLabels = (rows, key = 'label') => JSON.stringify(rows.map((d) => d[key]));
const toValues = (rows, key) => JSON.stringify(rows.map((d) => d[key]));

async function index(req, res, next) {
  try {
    const user = req.session.user;
    const view = ROLE_GROUP[user.role] || 'admin';
    const data = {};

    const roleData = view === 'admin' ? Dashboard.getAdminData()
      : view === 'teacher' ? Dashboard.getTeacherData(user.id)
      : view === 'accountant' ? Dashboard.getAccountantData()
      : view === 'transport' ? Dashboard.getTransportData()
      : view === 'student' ? Dashboard.getStudentData(user.id)
      : Dashboard.getParentData(user.id);
    const [result, notifications, notificationRecipients, mapBuses] = await Promise.all([
      roleData,
      Notification.listForUser(user.id, { pageSize: 4 }),
      Notification.getRecipients(user.id),
      process.env.GOOGLE_MAPS_API_KEY ? Transport.listBuses(user) : Promise.resolve([]),
    ]);
    data[view] = result;
    data.recentNotifications = notifications.rows;
    data.notificationRecipients = notificationRecipients;
    data.mapBuses = mapBuses;

    // All chart slots are always defined so the shared footer script never sees undefined.
    const chartData = {
      attendanceLabels: '[]',
      attendanceValues: '[]',
      performanceLabels: '[]',
      performanceValues: '[]',
      collectionLabels: '[]',
      collectionValues: '[]',
      progressLabels: '[]',
      progressValues: '[]',
      methodsLabels: '[]',
      methodsValues: '[]',
      gateLabels: '[]',
      gateValues: '[]',
    };

    if (view === 'admin') {
      const d = data.admin;
      chartData.attendanceLabels = toLabels(d.attendanceChart);
      chartData.attendanceValues = toValues(d.attendanceChart, 'count');
      chartData.performanceLabels = toLabels(d.performanceChart);
      chartData.performanceValues = toValues(d.performanceChart, 'average');
      chartData.collectionLabels = toLabels(d.monthlyCollections);
      chartData.collectionValues = toValues(d.monthlyCollections, 'total');
    } else if (view === 'teacher') {
      const d = data.teacher;
      chartData.attendanceLabels = toLabels(d.attendanceChart);
      chartData.attendanceValues = toValues(d.attendanceChart, 'count');
      chartData.performanceLabels = toLabels(d.performanceChart);
      chartData.performanceValues = toValues(d.performanceChart, 'average');
    } else if (view === 'accountant') {
      const d = data.accountant;
      chartData.collectionLabels = toLabels(d.monthlyCollections);
      chartData.collectionValues = toValues(d.monthlyCollections, 'total');
      chartData.methodsLabels = toLabels(d.methodsChart);
      chartData.methodsValues = toValues(d.methodsChart, 'total');
    } else if (view === 'transport') {
      chartData.gateLabels = toLabels(data.transport.gateChart);
      chartData.gateValues = toValues(data.transport.gateChart, 'count');
    } else if (view === 'student') {
      const d = data.student;
      chartData.attendanceLabels = toLabels(d.attendanceChart || []);
      chartData.attendanceValues = toValues(d.attendanceChart || [], 'count');
      chartData.progressLabels = toLabels(d.subjectChart || []);
      chartData.progressValues = toValues(d.subjectChart || [], 'average');
    } else if (view === 'parent') {
      const d = data.parent;
      chartData.attendanceLabels = toLabels(d.attendanceChart);
      chartData.attendanceValues = toValues(d.attendanceChart, 'count');
      chartData.progressLabels = toLabels(d.performanceChart);
      chartData.progressValues = toValues(d.performanceChart, 'average');
    }

    res.render('dashboard/index', {
      title: 'Dashboard',
      activeNav: 'dashboard',
      view,
      heading: TITLES[view],
      subtitle: SUBTITLES[view],
      chartData,
      formatMoney,
      formatDate,
      ...data,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { index };
