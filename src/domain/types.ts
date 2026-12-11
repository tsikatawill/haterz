export type Uuid = string;
export type Iso = string;

export const COLOURS = ['red', 'orange', 'amber', 'green', 'teal', 'blue', 'purple', 'grey'] as const;
export type Colour = (typeof COLOURS)[number];
export type PersonStatus = 'active' | 'archived';
export type TargetType = 'person' | 'group' | 'everyone';
export type Outcome = 'completed' | 'ended_early';

export interface Person {
  id: Uuid;
  label: string;
  emoji: string | null;
  colour: Colour;
  status: PersonStatus;
  archived_at: Iso | null;
  created_at: Iso;
  updated_at: Iso;
}

export interface Point {
  id: Uuid;
  person_id: Uuid;
  text: string;
  seq: number;
  created_at: Iso;
  updated_at: Iso;
}

export interface Group {
  id: Uuid;
  name: string;
  person_ids: Uuid[];
  created_at: Iso;
  updated_at: Iso;
}

export interface SessionRecord {
  id: Uuid;
  seq: number;
  started_at: Iso;
  local_date: string;
  target_type: TargetType;
  group_id: Uuid | null;
  person_ids: Uuid[];
  planned_seconds: number;
  elapsed_seconds: number;
  outcome: Outcome;
}

export interface Settings {
  ambient_sound: boolean;
  last_duration_seconds: number;
  storage_banner_dismissed: boolean;
}

export interface State {
  schema_version: 1;
  state_id: Uuid | null;
  rev: number;
  next_seq: number;
  persons: Person[];
  points: Point[];
  groups: Group[];
  sessions: SessionRecord[];
  settings: Settings;
}

export interface Checkpoint {
  session_id: Uuid;
  started_at: Iso;
  local_date: string;
  target_type: TargetType;
  group_id: Uuid | null;
  person_ids: Uuid[];
  planned_seconds: number;
  elapsed_ms: number;
  status: 'running' | 'paused';
  updated_at: Iso;
}

export const DATA_KEY = 'haterz:data';
export const CHECKPOINT_KEY = 'haterz:checkpoint';
export const STATE_LOCK = 'haterz:state';
export const SESSION_LOCK = 'haterz:session';

export const LIMITS = {
  persons: 100,
  pointsPerPerson: 50,
  groups: 20,
  sessions: 1000,
  labelMax: 40,
  nameMax: 40,
  pointMax: 500,
  groupMembers: 100,
  budget: 2_400_000,
} as const;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  ambient_sound: false,
  last_duration_seconds: 300,
  storage_banner_dismissed: false,
});

export function emptyState(): State {
  return {
    schema_version: 1,
    state_id: null,
    rev: 0,
    next_seq: 1,
    persons: [],
    points: [],
    groups: [],
    sessions: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}
