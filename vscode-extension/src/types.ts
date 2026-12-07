export interface IdName {
  id: number;
  name: string;
}

export interface RedmineIssue {
  id: number;
  project: IdName;
  tracker: IdName;
  status: IdName;
  priority: IdName;
  author: IdName;
  assigned_to?: IdName;
  category?: IdName;
  subject: string;
  description?: string;
  start_date?: string;
  due_date?: string;
  done_ratio: number;
  created_on: string;
  updated_on: string;
  closed_on?: string;
}

export interface RedmineAttachment {
  id: number;
  filename: string;
  filesize?: number;
  content_type?: string;
  content_url?: string;
  description?: string;
  author?: IdName;
  created_on?: string;
}

export interface RedmineJournalDetail {
  property: string;
  name: string;
  old_value?: string | null;
  new_value?: string | null;
}

export interface RedmineJournal {
  id: number;
  user?: IdName;
  notes?: string;
  created_on: string;
  details?: RedmineJournalDetail[];
}

export interface RedmineChildIssue {
  id: number;
  tracker?: IdName;
  subject: string;
}

export interface RedmineIssueDetail extends RedmineIssue {
  journals?: RedmineJournal[];
  attachments?: RedmineAttachment[];
  children?: RedmineChildIssue[];
}

export interface ProjectMeta {
  id: number;
  name: string;
  identifier: string;
  trackers: IdName[];
  issue_categories: IdName[];
  time_entry_activities: IdName[];
}

export interface ParsedQuickLog {
  hours?: number;
  doneRatio?: number;
  status?: string;
  activity?: string;
  note: string;
}

export interface RedmineConfig {
  url: string;
  apiKey: string;
  projectIdentifier: string;
  userId: number;
  defaultActivity: string;
  pythonPath: string;
  rmflowScriptPath: string;
  weeklyExcludeStatuses: string[];
  outputDir: string;
  templateDir: string;
  weeklyPrefix: string;
  monthlyPrefix: string;
  monthlyGroupPattern: string;
  monthlyMiscCategories: string[];
  monthlyMiscGroup: string;
}

export const STATUS_IDS: Record<string, number> = {
  'To Do': 1,
  'In Progress': 2,
  'Suspend': 3,
  'Pending': 4,
  'Closed': 5,
  'Rejected': 6,
};

export const STATUS_DISPLAY_ORDER = [
  'In Progress',
  'To Do',
  'Pending',
  'Suspend',
] as const;

export const PRIORITY_IDS: Record<string, number> = {
  Low: 1,
  Normal: 2,
  High: 3,
  Urgent: 4,
  Immediate: 5,
};

export const PRIORITY_RANK: Record<string, number> = {
  Immediate: 0,
  Urgent: 1,
  High: 2,
  Normal: 3,
  Low: 4,
};

export const ACTIVITY_IDS: Record<string, number> = {
  Design: 8,
  Development: 9,
};
