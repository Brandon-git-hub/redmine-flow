'use strict';

const STATUS_IDS = {
  'To Do': 1,
  'In Progress': 2,
  'Suspend': 3,
  'Pending': 4,
  'Closed': 5,
  'Rejected': 6,
};

const STATUS_DISPLAY_ORDER = ['In Progress', 'To Do', 'Pending', 'Suspend'];

const PRIORITY_IDS = {
  Low: 1,
  Normal: 2,
  High: 3,
  Urgent: 4,
  Immediate: 5,
};

const PRIORITY_RANK = {
  Immediate: 0,
  Urgent: 1,
  High: 2,
  Normal: 3,
  Low: 4,
};

const ACTIVITY_IDS = {
  Design: 8,
  Development: 9,
};

module.exports = {
  STATUS_IDS,
  STATUS_DISPLAY_ORDER,
  PRIORITY_IDS,
  PRIORITY_RANK,
  ACTIVITY_IDS,
};
