export type SaveStatus = { state: 'idle' | 'saving' | 'saved' | 'error'; pending: number; error?: string };
type Job<T> = { key: string; scope: string; revision: number; payload: T; actorId?: string };

const TAB_CONFLICT_ERROR = 'คิวถูกแก้จากอีกแท็บ กรุณาเก็บสำเนาคะแนนและใช้สมุดคะแนนแท็บเดียว';

const defaultReadActorId = (): string | null => {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem('krujames_admin_session_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as { uid?: string; user?: string; expiresAt?: number };
      if (!parsed.expiresAt || Date.now() <= parsed.expiresAt) {
        if (parsed.uid) return `teacher:${parsed.uid}`;
        if (parsed.user) return `teacher:${parsed.user}`;
      }
    }
  } catch {
    // ignore storage errors
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const rawStudent = sessionStorage.getItem('current_student');
      if (rawStudent) {
        const parsed = JSON.parse(rawStudent) as { id?: string };
        if (parsed.id) return `student:${parsed.id}`;
      }
    }
  } catch {
    // ignore
  }
  return null;
};

/**
 * Serial-per-scope, durable, coalescing writes.
 * - Rolls back in-memory queue if storage persist throws (e.g. QuotaExceededError).
 * - Avoids head-of-line blocking across scopes (one failing classroom does not stall others).
 * - Tags queued jobs with actorId so queued edits never replay under a different teacher/student.
 */
export class PersistentSaveQueue<T> {
  private jobs: Job<T>[] = [];
  private stagedJobs: Job<T>[] = [];
  private listeners = new Set<() => void>();
  private states = new Map<string, SaveStatus>();
  private running: Promise<void> | null = null;
  private revision = 0;
  private loadError?: string;
  private persisted = '[]';
  private storage: Pick<Storage, 'getItem' | 'setItem'>;
  private storageKey: string;
  private send: (payload: T) => Promise<void>;
  private getActorId: () => string | null;

  constructor(
    storage: Pick<Storage, 'getItem' | 'setItem'>,
    storageKey: string,
    send: (payload: T) => Promise<void>,
    getActorId: () => string | null = defaultReadActorId,
  ) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.send = send;
    this.getActorId = getActorId;
    try {
      const raw = storage.getItem(storageKey);
      this.persisted = raw ?? '[]';
      const jobs = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(jobs) || jobs.some((j) => !j || typeof j.key !== 'string' || typeof j.scope !== 'string' || !Number.isFinite(j.revision))) {
        throw new Error('คิวบันทึกเสียหาย กรุณาสำรองข้อมูลก่อนแก้ไข');
      }
      this.jobs = jobs;
      this.revision = Math.max(0, ...jobs.map((j) => j.revision));
    } catch (error) {
      this.loadError = String(error);
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  status(scope: string): SaveStatus {
    const persistedKeys = new Set(this.jobs.filter((j) => j.scope === scope).map((j) => j.key));
    const stagedCount = this.stagedJobs.filter((j) => j.scope === scope && !persistedKeys.has(j.key)).length;
    const pending = persistedKeys.size + stagedCount;
    if (this.loadError) return { state: 'error', pending, error: this.loadError };
    return { ...(this.states.get(scope) ?? { state: pending ? 'error' : 'idle' }), pending };
  }

  private emit() { this.listeners.forEach((listener) => listener()); }

  private mergeJobInto(list: Job<T>[], job: Job<T>): Job<T>[] {
    const next = [...list];
    const index = next.findIndex((j) => j.key === job.key);
    if (index < 0) next.push(job);
    else next[index] = job;
    return next;
  }

  private write(jobs: Job<T>[]) {
    if (this.loadError) throw new Error(this.loadError);
    if ((this.storage.getItem(this.storageKey) ?? '[]') !== this.persisted) {
      throw new Error(TAB_CONFLICT_ERROR);
    }
    const serialized = JSON.stringify(jobs);
    this.storage.setItem(this.storageKey, serialized);
    this.persisted = serialized;
  }

  private isTabOrCorruptError(error: unknown): boolean {
    const message = String(error);
    return Boolean(this.loadError) || message.includes('อีกแท็บ');
  }

  enqueue(key: string, scope: string, payload: T) {
    const actorId = this.getActorId() ?? undefined;
    const job: Job<T> = {
      key,
      scope,
      payload: JSON.parse(JSON.stringify(payload)) as T,
      revision: ++this.revision,
      ...(actorId ? { actorId } : {}),
    };
    const previousJobs = this.jobs;
    const nextJobs = this.mergeJobInto(previousJobs, job);
    this.states.set(scope, { state: 'saving', pending: 0 });
    try {
      this.write(nextJobs);
      this.jobs = nextJobs;
      this.stagedJobs = this.stagedJobs.filter((j) => j.key !== key);
    } catch (error) {
      // Rollback in-memory persisted queue so a failing/oversized write never poisons valid queued jobs
      this.jobs = previousJobs;
      if (!this.isTabOrCorruptError(error)) {
        this.stagedJobs = this.mergeJobInto(this.stagedJobs, job);
      }
      this.states.set(scope, { state: 'error', pending: 0, error: `เก็บคิวในเครื่องไม่สำเร็จ: ${String(error)}` });
      this.emit();
      return;
    }
    this.emit();
    void this.retry();
  }

  retry(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.drain().finally(() => { this.running = null; });
    return this.running;
  }

  private flushStagedJobs(): boolean {
    if (this.stagedJobs.length === 0) return true;
    const remainingStaged: Job<T>[] = [];
    for (const staged of this.stagedJobs) {
      const candidate = this.mergeJobInto(this.jobs, staged);
      try {
        this.write(candidate);
        this.jobs = candidate;
      } catch (error) {
        if (this.isTabOrCorruptError(error)) {
          this.states.set(staged.scope, { state: 'error', pending: 0, error: String(error) });
          return false;
        }
        remainingStaged.push(staged);
        this.states.set(staged.scope, { state: 'error', pending: 0, error: `เก็บคิวในเครื่องไม่สำเร็จ: ${String(error)}` });
      }
    }
    this.stagedJobs = remainingStaged;
    return true;
  }

  private async drain() {
    if (!this.flushStagedJobs()) {
      this.emit();
      return;
    }

    const attempted = new Set<string>();
    const blockedScopes = new Set<string>();

    while (this.jobs.length) {
      const job = this.jobs.find((candidate) => (
        !attempted.has(`${candidate.key}:${candidate.revision}`)
        && !blockedScopes.has(candidate.scope)
      ));
      if (!job) break;

      const token = `${job.key}:${job.revision}`;
      attempted.add(token);

      const currentActor = this.getActorId();
      if (job.actorId && currentActor && job.actorId !== currentActor) {
        blockedScopes.add(job.scope);
        this.states.set(job.scope, {
          state: 'error',
          pending: 0,
          error: 'คิวบันทึกนี้เป็นของบัญชีผู้ใช้คนก่อน จึงไม่ส่งซ้ำภายใต้บัญชีปัจจุบัน',
        });
        this.emit();
        continue;
      }

      this.states.set(job.scope, { state: 'saving', pending: 0 });
      this.emit();

      try {
        this.write(this.jobs);
      } catch (error) {
        this.jobs.forEach((pending) => {
          this.states.set(pending.scope, { state: 'error', pending: 0, error: String(error) });
        });
        this.emit();
        return;
      }

      try {
        await this.send(job.payload);
        const remaining = this.jobs.filter((j) => j.key !== job.key || j.revision !== job.revision);
        // Persist acknowledgement before showing saved. Retrying a write is safe.
        this.write(remaining);
        this.jobs = remaining;
        const stillPendingInScope = this.jobs.some((j) => j.scope === job.scope)
          || this.stagedJobs.some((j) => j.scope === job.scope);
        if (!stillPendingInScope) {
          this.states.set(job.scope, { state: 'saved', pending: 0 });
        }
        this.emit();
      } catch (error) {
        // Isolate failure to this scope so other classrooms/scopes are not head-of-line blocked
        blockedScopes.add(job.scope);
        this.states.set(job.scope, { state: 'error', pending: 0, error: String(error) });
        this.emit();
      }
    }
  }
}
