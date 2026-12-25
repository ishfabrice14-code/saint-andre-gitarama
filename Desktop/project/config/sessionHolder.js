const { AsyncLocalStorage } = require('async_hooks');
const store = new AsyncLocalStorage();

function run(fn) {
  return store.run({}, fn);
}

function setUserId(id) {
  const s = store.getStore();
  if (s) s.userId = id;
}

function getUserId() {
  return store.getStore()?.userId || null;
}

module.exports = { run, setUserId, getUserId };
