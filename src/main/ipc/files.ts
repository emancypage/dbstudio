import { ipcMain, dialog, shell, BrowserWindow } from 'electron'
import { writeFile, appendFile } from 'fs/promises'

const FILTERS: Record<string, Electron.FileFilter[]> = {
  csv: [{ name: 'CSV', extensions: ['csv'] }, { name: 'All Files', extensions: ['*'] }],
  sql: [{ name: 'SQL', extensions: ['sql'] }, { name: 'All Files', extensions: ['*'] }],
}

// Only paths the user picked in a save dialog may be written by the renderer
const approvedPaths = new Set<string>()

export function registerFilesHandlers(): void {
  ipcMain.handle('files:saveDialog', async (e, defaultName: string, format: 'csv' | 'sql') => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts = { defaultPath: defaultName, filters: FILTERS[format] ?? FILTERS.csv }
    const result = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (result.canceled || !result.filePath) return null
    approvedPaths.add(result.filePath)
    return result.filePath
  })

  // append=false truncates the file — call it once with the first chunk
  ipcMain.handle('files:write', async (_e, filePath: string, content: string, append: boolean) => {
    if (!approvedPaths.has(filePath)) throw new Error('Write to a path not chosen by the user')
    if (append) await appendFile(filePath, content, 'utf8')
    else await writeFile(filePath, content, 'utf8')
  })

  ipcMain.handle('files:reveal', (_e, filePath: string) => {
    if (approvedPaths.has(filePath)) shell.showItemInFolder(filePath)
  })
}
