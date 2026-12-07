"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ACTIVITY_IDS = exports.PRIORITY_RANK = exports.PRIORITY_IDS = exports.STATUS_DISPLAY_ORDER = exports.STATUS_IDS = void 0;
exports.STATUS_IDS = {
    'To Do': 1,
    'In Progress': 2,
    'Suspend': 3,
    'Pending': 4,
    'Closed': 5,
    'Rejected': 6,
};
exports.STATUS_DISPLAY_ORDER = [
    'In Progress',
    'To Do',
    'Pending',
    'Suspend',
];
exports.PRIORITY_IDS = {
    Low: 1,
    Normal: 2,
    High: 3,
    Urgent: 4,
    Immediate: 5,
};
exports.PRIORITY_RANK = {
    Immediate: 0,
    Urgent: 1,
    High: 2,
    Normal: 3,
    Low: 4,
};
exports.ACTIVITY_IDS = {
    Design: 8,
    Development: 9,
};
