import type { ExportLogInfo } from '@shared/types'
import { createWriter } from './exportFormat'

// Below the adapters' 10 000-row cap, so every batch comes back complete
const BATCH = 5000

export interface ExportJob {
  connectionId: string
  database: string | null
  info: Omit<ExportLogInfo, 'filePath'>
  /** SELECT … [WHERE …] [ORDER BY …] without LIMIT — logged so the export can be checked and repeated */
  sql: string
  /** Rows already in memory (selected rows); when absent, rows are fetched with `sql` in batches */
  rows?: { columns: string[]; rows: Record<string, unknown>[] }
}

export interface ExportResult {
  rows: number
  cancelled: boolean
}

const SCOPE_LABEL: Record<ExportLogInfo['scope'], string> = {
  selected: 'selected rows', filter: 'current filter', table: 'entire table',
}

/** Writes the export to `filePath` and records one EXPORT entry in the query log. */
export async function runExport(
  job: ExportJob,
  filePath: string,
  opts: { onProgress?: (done: number) => void; isCancelled?: () => boolean } = {},
): Promise<ExportResult> {
  const { info } = job
  const writer = createWriter(info.format, info.table, info.dbType, `${SCOPE_LABEL[info.scope]}\n-- ${job.sql}`)
  const startedAt = Date.now()
  let done = 0
  let cancelled = false

  const log = (status: 'ok' | 'error' | 'cancelled', error: string | null) =>
    window.api.queryLog.logExport({
      connectionId: job.connectionId,
      database: job.database,
      sql: job.sql,
      sourceLabel: `${info.table} · export ${info.format.toUpperCase()}`,
      durationMs: Date.now() - startedAt,
      rowCount: done,
      status,
      error,
      export: { ...info, filePath },
    }).catch(() => {})

  try {
    if (job.rows) {
      const { columns, rows } = job.rows
      await window.api.files.write(filePath, writer.header(columns) + writer.rows(columns, rows), false)
      done = rows.length
      opts.onProgress?.(done)
    } else {
      for (let offset = 0; ; offset += BATCH) {
        if (opts.isCancelled?.()) { cancelled = true; break }
        const r = await window.api.query.execute(job.connectionId, job.database, `${job.sql} LIMIT ${BATCH} OFFSET ${offset}`, '', undefined, true)
        const chunk = (offset === 0 ? writer.header(r.columns) : '') + writer.rows(r.columns, r.rows)
        await window.api.files.write(filePath, chunk, offset > 0)
        done += r.rows.length
        opts.onProgress?.(done)
        if (r.rows.length < BATCH) break
      }
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    void log('error', message)
    throw e
  }

  void log(cancelled ? 'cancelled' : 'ok', cancelled ? `Cancelled after ${done} rows` : null)
  return { rows: done, cancelled }
}
