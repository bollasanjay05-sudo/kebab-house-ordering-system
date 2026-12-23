CREATE TABLE IF NOT EXISTS staff_login_attempts (bucket TEXT NOT NULL, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(bucket,window_start));
