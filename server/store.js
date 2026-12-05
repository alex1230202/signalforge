import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
function decode(row) {
    return {
        id: row.id,
        projectId: row.project_id,
        name: row.name,
        notes: row.notes,
        starred: !!row.starred,
        config: JSON.parse(row.config),
        status: row.status,
        progress: row.progress,
        result: row.result ? JSON.parse(row.result) : null,
        error: row.error,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}
export class Store {
    db;
    constructor(path){
        this.db = new DatabaseSync(path);
        const version = Number(this.db.prepare('PRAGMA user_version').get().user_version);
        if (version > 1) {
            this.db.close();
            throw new Error('Database schema is newer than this SignalForge version');
        }
        this.isFresh = !this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='projects'").get();
        this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '', starred INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL,
        status TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0, result TEXT, error TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id, created_at DESC);
      PRAGMA user_version = 1;
    `);
        if (!this.projects().length) this.createProject('通信系统研究', '数字调制、信道建模与可复现实验');
        this.db.prepare("UPDATE runs SET status='queued',progress=0 WHERE status='running'").run();
    }
    projects() {
        return this.db.prepare('SELECT * FROM projects ORDER BY createdAt,id').all();
    }
    project(id) {
        return this.db.prepare('SELECT * FROM projects WHERE id=?').get(id);
    }
    createProject(name, description) {
        const p = {
            id: randomUUID(),
            name,
            description,
            createdAt: new Date().toISOString()
        };
        this.db.prepare('INSERT INTO projects VALUES (?,?,?,?)').run(p.id, p.name, p.description, p.createdAt);
        return p;
    }
    deleteProject(id) {
        if (this.db.prepare('SELECT id FROM runs WHERE project_id=? LIMIT 1').get(id)) throw new Error('请先删除项目中的实验');
        if (this.projects().length <= 1) throw new Error('至少保留一个项目');
        return Number(this.db.prepare('DELETE FROM projects WHERE id=?').run(id).changes) > 0;
    }
    createRun(name, projectId, config, notes) {
        const id = randomUUID(), now = new Date().toISOString();
        this.db.prepare("INSERT INTO runs(id,project_id,name,notes,config,status,created_at,updated_at) VALUES(?,?,?,?,?,'queued',?,?)").run(id, projectId, name, notes, JSON.stringify(config), now, now);
        return this.getRun(id);
    }
    getRun(id) {
        const row = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id);
        return row ? decode(row) : undefined;
    }
    runs() {
        const rows = this.db.prepare("SELECT id,project_id,name,notes,starred,config,status,progress,error,created_at,updated_at,NULL AS result,json_array_length(result,'$.points') AS point_count FROM runs ORDER BY created_at DESC,id DESC LIMIT 500").all();
        return rows.map((row)=>({
                ...decode({
                    ...row,
                    result: null
                }),
                result: null,
                pointCount: row.point_count ?? 0
            }));
    }
    queue() {
        return this.db.prepare("SELECT id FROM runs WHERE status='queued' ORDER BY created_at,id").all().map((v)=>v.id);
    }
    activeCount() {
        return Number(this.db.prepare("SELECT count(*) AS n FROM runs WHERE status IN ('queued','running')").get().n);
    }
    update(id, patch) {
        const map = {
            name: 'name',
            notes: 'notes',
            starred: 'starred',
            status: 'status',
            progress: 'progress',
            result: 'result',
            error: 'error'
        };
        const entries = Object.entries(patch).filter(([, v])=>v !== undefined);
        if (!entries.length) return this.getRun(id);
        const values = entries.map(([k, v])=>k === 'result' ? JSON.stringify(v) : typeof v === 'boolean' ? +v : v);
        this.db.prepare('UPDATE runs SET ' + entries.map(([k])=>map[k] + '=?').join(',') + ',updated_at=? WHERE id=?').run(...values, new Date().toISOString(), id);
        return this.getRun(id);
    }
    deleteRun(id) {
        return Number(this.db.prepare('DELETE FROM runs WHERE id=?').run(id).changes) > 0;
    }
    close() {
        this.db.close();
    }
}
