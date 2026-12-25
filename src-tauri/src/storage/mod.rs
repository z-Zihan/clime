pub mod config;

use crate::models::{AppFamily, AppLogEntry, LogStats, ResourceSnapshot, SnapshotStats};
use chrono::Utc;
use rusqlite::{params, Connection};
use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

pub struct SnapshotStore {
    conn: Connection,
}

impl SnapshotStore {
    pub fn open(path: &Path) -> Result<Self, StorageError> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             CREATE TABLE IF NOT EXISTS snapshots (
                 id TEXT PRIMARY KEY,
                 created_at_ms INTEGER NOT NULL,
                 trigger_kind TEXT NOT NULL,
                 macro_score INTEGER NOT NULL,
                 payload_json TEXT NOT NULL,
                 approx_bytes INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_snapshots_created_at ON snapshots(created_at_ms DESC);
             CREATE TABLE IF NOT EXISTS app_logs (
                 id TEXT PRIMARY KEY,
                 created_at_ms INTEGER NOT NULL,
                 level TEXT NOT NULL,
                 category TEXT NOT NULL,
                 message TEXT NOT NULL,
                 detail TEXT,
                 approx_bytes INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_app_logs_created_at ON app_logs(created_at_ms DESC);",
        )?;
        Ok(Self { conn })
    }

    pub fn open_in_memory() -> Result<Self, StorageError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS snapshots (
                 id TEXT PRIMARY KEY,
                 created_at_ms INTEGER NOT NULL,
                 trigger_kind TEXT NOT NULL,
                 macro_score INTEGER NOT NULL,
                 payload_json TEXT NOT NULL,
                 approx_bytes INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_snapshots_created_at ON snapshots(created_at_ms DESC);
             CREATE TABLE IF NOT EXISTS app_logs (
                 id TEXT PRIMARY KEY,
                 created_at_ms INTEGER NOT NULL,
                 level TEXT NOT NULL,
                 category TEXT NOT NULL,
                 message TEXT NOT NULL,
                 detail TEXT,
                 approx_bytes INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_app_logs_created_at ON app_logs(created_at_ms DESC);",
        )?;
        Ok(Self { conn })
    }

    pub fn insert(&self, mut snap: ResourceSnapshot) -> Result<ResourceSnapshot, StorageError> {
        let json = serde_json::to_string(&snap)?;
        let approx_bytes = json.len() as u64 + 128;
        snap.approx_bytes = approx_bytes;
        self.conn.execute(
            "INSERT INTO snapshots (id, created_at_ms, trigger_kind, macro_score, payload_json, approx_bytes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                snap.id,
                snap.created_at_ms,
                snap.trigger_kind,
                snap.macro_score,
                json,
                approx_bytes as i64
            ],
        )?;
        Ok(snap)
    }

    pub fn list_recent(&self, limit: usize) -> Result<Vec<ResourceSnapshot>, StorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, created_at_ms, trigger_kind, macro_score, payload_json, approx_bytes
             FROM snapshots
             ORDER BY created_at_ms DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            let id: String = row.get(0)?;
            let created_at_ms: i64 = row.get(1)?;
            let trigger_kind: String = row.get(2)?;
            let macro_score: i64 = row.get(3)?;
            let payload_json: String = row.get(4)?;
            let approx_bytes: i64 = row.get(5)?;
            Ok((id, created_at_ms, trigger_kind, macro_score as u8, payload_json, approx_bytes as u64))
        })?;

        let mut out = Vec::new();
        for item in rows {
            let (id, created_at_ms, trigger_kind, macro_score, payload_json, approx_bytes) = item?;
            if let Ok(mut full) = serde_json::from_str::<ResourceSnapshot>(&payload_json) {
                full.id = id;
                full.created_at_ms = created_at_ms;
                full.trigger_kind = trigger_kind;
                full.macro_score = macro_score;
                full.headroom_pct = 100u8.saturating_sub(macro_score).max(4);
                full.approx_bytes = approx_bytes;
                out.push(full);
            } else {
                // Backward-compatible decode for older rows storing only Vec<AppFamily>
                let top_apps: Vec<AppFamily> = serde_json::from_str(&payload_json).unwrap_or_default();
                out.push(ResourceSnapshot {
                    id,
                    created_at_ms,
                    trigger_kind,
                    macro_score,
                    headroom_pct: 100u8.saturating_sub(macro_score).max(4),
                    temp_c: None,
                    thermal_state: if macro_score >= 75 { "serious" } else if macro_score >= 45 { "fair" } else { "nominal" }.into(),
                    cpu_total_pct: top_apps.first().map(|a: &crate::models::AppFamily| a.cpu_pct).unwrap_or(0.0),
                    memory_pressure_pct: macro_score.saturating_sub(5),
                    swap_used_bytes: 0,
                    disk_io_bytes_per_sec: 0,
                    top_apps,
                    approx_bytes,
                });
            }
        }
        Ok(out)
    }

    pub fn get_by_id(&self, id: &str) -> Result<Option<ResourceSnapshot>, StorageError> {
        let list = self.list_recent(500)?;
        Ok(list.into_iter().find(|s| s.id == id))
    }

    /// Purges all snapshots strictly older than `days` (used for both "Clean > 7d" and automatic retention TTL).
    pub fn purge_older_than_days(&self, days: u32) -> Result<usize, StorageError> {
        let clamped_days = days.max(1) as i64;
        let cutoff_ms = Utc::now().timestamp_millis() - clamped_days * 86_400_000;
        let deleted = self.conn.execute(
            "DELETE FROM snapshots WHERE created_at_ms < ?1",
            params![cutoff_ms],
        )?;
        Ok(deleted)
    }

    /// One-click clear all saved snapshots.
    pub fn clear_all(&self) -> Result<usize, StorageError> {
        let deleted = self.conn.execute("DELETE FROM snapshots", [])?;
        Ok(deleted)
    }

    pub fn stats(&self) -> Result<SnapshotStats, StorageError> {
        let mut stmt = self
            .conn
            .prepare("SELECT COUNT(*), COALESCE(SUM(approx_bytes), 0), MIN(created_at_ms) FROM snapshots")?;
        let (count, bytes, oldest): (i64, i64, Option<i64>) =
            stmt.query_row([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        Ok(SnapshotStats {
            total_count: count.max(0) as usize,
            total_bytes: bytes.max(0) as u64,
            oldest_ms: oldest,
        })
    }

    // =========================================================================
    // Application Diagnostics & Click/Error Logs (SQLite + Auto-Retention)
    // =========================================================================

    pub fn insert_log(&self, entry: AppLogEntry) -> Result<AppLogEntry, StorageError> {
        let approx_bytes = (entry.message.len()
            + entry.category.len()
            + entry.level.len()
            + entry.detail.as_ref().map(|d| d.len()).unwrap_or(0)
            + 96) as i64;
        self.conn.execute(
            "INSERT INTO app_logs (id, created_at_ms, level, category, message, detail, approx_bytes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                entry.id,
                entry.created_at_ms,
                entry.level,
                entry.category,
                entry.message,
                entry.detail,
                approx_bytes
            ],
        )?;
        // Cap total rows at 3,000 so logs can never bloat storage even at 30-day retention
        let _ = self.conn.execute(
            "DELETE FROM app_logs WHERE id NOT IN (
                SELECT id FROM app_logs ORDER BY created_at_ms DESC LIMIT 3000
            )",
            [],
        );
        Ok(entry)
    }

    pub fn list_logs(
        &self,
        limit: usize,
        level_filter: Option<&str>,
    ) -> Result<Vec<AppLogEntry>, StorageError> {
        let mut out = Vec::new();
        if let Some(filter) = level_filter {
            let mut stmt = if filter == "issues" {
                self.conn.prepare(
                    "SELECT id, created_at_ms, level, category, message, detail
                     FROM app_logs
                     WHERE level IN ('warn', 'error')
                     ORDER BY created_at_ms DESC
                     LIMIT ?1",
                )?
            } else {
                self.conn.prepare(
                    "SELECT id, created_at_ms, level, category, message, detail
                     FROM app_logs
                     WHERE level = ?2
                     ORDER BY created_at_ms DESC
                     LIMIT ?1",
                )?
            };
            let mapper = |row: &rusqlite::Row| {
                Ok(AppLogEntry {
                    id: row.get(0)?,
                    created_at_ms: row.get(1)?,
                    level: row.get(2)?,
                    category: row.get(3)?,
                    message: row.get(4)?,
                    detail: row.get(5)?,
                })
            };
            if filter == "issues" {
                for item in stmt.query_map(params![limit as i64], mapper)? {
                    out.push(item?);
                }
            } else {
                for item in stmt.query_map(params![limit as i64, filter], mapper)? {
                    out.push(item?);
                }
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT id, created_at_ms, level, category, message, detail
                 FROM app_logs
                 ORDER BY created_at_ms DESC
                 LIMIT ?1",
            )?;
            for item in stmt.query_map(params![limit as i64], |row| {
                Ok(AppLogEntry {
                    id: row.get(0)?,
                    created_at_ms: row.get(1)?,
                    level: row.get(2)?,
                    category: row.get(3)?,
                    message: row.get(4)?,
                    detail: row.get(5)?,
                })
            })? {
                out.push(item?);
            }
        }
        Ok(out)
    }

    pub fn purge_logs_older_than_days(&self, days: u32) -> Result<usize, StorageError> {
        let clamped_days = days.max(1) as i64;
        let cutoff_ms = Utc::now().timestamp_millis() - clamped_days * 86_400_000;
        let deleted = self.conn.execute(
            "DELETE FROM app_logs WHERE created_at_ms < ?1",
            params![cutoff_ms],
        )?;
        Ok(deleted)
    }

    pub fn clear_all_logs(&self) -> Result<usize, StorageError> {
        let deleted = self.conn.execute("DELETE FROM app_logs", [])?;
        Ok(deleted)
    }

    pub fn log_stats(&self) -> Result<LogStats, StorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN level = 'error' THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN level = 'warn' THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(approx_bytes), 0),
                    MIN(created_at_ms)
             FROM app_logs",
        )?;
        let (count, err_cnt, warn_cnt, bytes, oldest): (i64, i64, i64, i64, Option<i64>) =
            stmt.query_row([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
        Ok(LogStats {
            total_count: count.max(0) as usize,
            error_count: err_cnt.max(0) as usize,
            warn_count: warn_cnt.max(0) as usize,
            total_bytes: bytes.max(0) as u64,
            oldest_ms: oldest,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_snap(id: &str, age_days: i64, score: u8) -> ResourceSnapshot {
        ResourceSnapshot {
            id: id.into(),
            created_at_ms: Utc::now().timestamp_millis() - age_days * 86_400_000,
            trigger_kind: "scheduled".into(),
            macro_score: score,
            headroom_pct: 100 - score,
            temp_c: Some(65.0),
            thermal_state: "serious".into(),
            cpu_total_pct: 55.0,
            memory_pressure_pct: 70,
            swap_used_bytes: 1_000_000_000,
            disk_io_bytes_per_sec: 10_000_000,
            top_apps: vec![AppFamily {
                id: "py".into(),
                name: "Terminal · python3".into(),
                subtitle: "CLI".into(),
                icon_kind: "terminal".into(),
                score,
                cpu_pct: 210.0,
                gpu_pct: 40.0,
                memory_bytes: 3_000_000_000,
                disk_bytes_per_sec: 50_000_000,
                watts_est: 9.5,
                run_time_secs: 1800,
                is_foreground: false,
                is_background_hog: true,
                is_marathon_alert: true,
                is_paused: false,
                is_protected: false,
                can_pause: true,
                process_count: 2,
                exe_path: None,
                trend: vec![60, 75, 85, score],
                children: vec![],
            }],
            approx_bytes: 0,
        }
    }

    #[test]
    fn test_snapshot_insert_retention_7d_cleanup_and_clear_all() {
        let store = SnapshotStore::open_in_memory().unwrap();
        store.insert(dummy_snap("old-10d", 10, 72)).unwrap();
        store.insert(dummy_snap("mid-3d", 3, 54)).unwrap();
        store.insert(dummy_snap("now", 0, 81)).unwrap();

        assert_eq!(store.stats().unwrap().total_count, 3);
        let loaded = store.list_recent(5).unwrap();
        let now_rec = loaded.iter().find(|s| s.id == "now").unwrap();
        assert_eq!(now_rec.temp_c, Some(65.0));
        assert_eq!(now_rec.swap_used_bytes, 1_000_000_000);

        // Clean snapshots older than 7 days
        let removed = store.purge_older_than_days(7).unwrap();
        assert_eq!(removed, 1);
        assert_eq!(store.stats().unwrap().total_count, 2);

        // Clear all snapshots
        let cleared = store.clear_all().unwrap();
        assert_eq!(cleared, 2);
        assert_eq!(store.stats().unwrap().total_count, 0);
    }

    #[test]
    fn test_app_logs_insert_filter_retention_7d_cleanup_and_clear_all() {
        let store = SnapshotStore::open_in_memory().unwrap();
        store
            .insert_log(AppLogEntry {
                id: "log-old".into(),
                created_at_ms: Utc::now().timestamp_millis() - 10 * 86_400_000,
                level: "error".into(),
                category: "ai".into(),
                message: "HTTP timeout".into(),
                detail: Some("DeepSeek request timed out".into()),
            })
            .unwrap();
        store
            .insert_log(AppLogEntry {
                id: "log-click".into(),
                created_at_ms: Utc::now().timestamp_millis() - 60_000,
                level: "action".into(),
                category: "ui_click".into(),
                message: "Clicked Top 1 app in popover".into(),
                detail: None,
            })
            .unwrap();

        let st = store.log_stats().unwrap();
        assert_eq!(st.total_count, 2);
        assert_eq!(st.error_count, 1);

        let issues = store.list_logs(50, Some("issues")).unwrap();
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].id, "log-old");

        let removed = store.purge_logs_older_than_days(7).unwrap();
        assert_eq!(removed, 1);
        assert_eq!(store.log_stats().unwrap().total_count, 1);

        let cleared = store.clear_all_logs().unwrap();
        assert_eq!(cleared, 1);
        assert_eq!(store.log_stats().unwrap().total_count, 0);
    }
}
