export type SessionRow = {
  coach?: {message:string;easy:boolean;mode:string;reviewed:string}|null;
  stravaActivity?: StravaActivityRow;
  training_paused?: boolean;
  id: string;
  user_id?: string;
  plan_id?: string | null;
  date: string;
  sport: string | null;
  title: string | null;
  duration: number | null;
  details: string | null;
  structured_workout?: string | null;
  strava_id?: string | null;
};

export type CompletedSessionRow = {
  session_id?: string | null;
  completed_at?: string | null;
  id?: string;
  user_id?: string;
  date: string;
  session_title: string;
  status: 'done' | 'skipped' | string | null;
};

export type StravaActivityRow = {
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  average_watts?: number | null;
  weighted_average_watts?: number | null;
  total_elevation_gain?: number | null;
  trainer?: boolean | null;
  manual?: boolean | null;
  id?: string;
  user_id?: string;
  strava_id?: number | string | null;
  name?: string | null;
  sport_type?: string | null;
  start_date?: string | null;
  start_date_local?: string | null;
  moving_time?: number | null;
  distance?: number | null;
};

export type PlanRow = {
  coaching?: {strategy:string;enabled:boolean;personalized:number;requested:number}|null;
  id: string;
  user_id?: string;
  race_type?: string | null;
  race_date?: string | null;
  plan?: any;
};

export type RootTabParamList = {
  Today: undefined;
  Schedule: { date: string; stamp: number } | undefined;
  Fitness: undefined;
  Settings: undefined;
};
