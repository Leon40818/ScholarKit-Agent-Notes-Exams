import { loadAllProgress, replaceAllProgress, type ProgressSnapshot } from './db';

interface FileHandleLike {
  name: string;
  createWritable(): Promise<{ write(data: Blob | string): Promise<void>; close(): Promise<void> }>;
  getFile(): Promise<File>;
}

let boundFileHandle: FileHandleLike | null = null;

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export function getBoundFileName(): string | null {
  return boundFileHandle?.name ?? null;
}

export async function bindAndSaveProgressFile(): Promise<{ ok: boolean; fileName?: string; message: string }> {
  const snapshot = await loadAllProgress();
  const payload = JSON.stringify(snapshot, null, 2);

  if (supportsFileSystemAccess()) {
    try {
      const picker = (window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<FileHandleLike>;
      }).showSaveFilePicker;
      const handle = await picker({
        suggestedName: `scholarkit-progress-${new Date().toISOString().slice(0, 10)}.json`,
        types: [
          {
            description: 'ScholarKit Progress JSON',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(payload);
      await writable.close();
      boundFileHandle = handle;
      return { ok: true, fileName: handle.name, message: `已绑定并保存至 ${handle.name}` };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, message: '已取消保存' };
      }
    }
  }

  // Fallback Blob download
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `scholarkit-progress-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, message: '已导出 JSON 进度快照' };
}

export async function syncToBoundFile(): Promise<boolean> {
  if (!boundFileHandle) return false;
  try {
    const snapshot = await loadAllProgress();
    const writable = await boundFileHandle.createWritable();
    await writable.write(JSON.stringify(snapshot, null, 2));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function importProgressFromFile(file: File): Promise<{ ok: boolean; message: string }> {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as ProgressSnapshot;
    if (
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.conceptProgress) ||
      !Array.isArray(parsed.fsrsCards)
    ) {
      return { ok: false, message: '文件格式不匹配 ScholarKit v1 进度快照' };
    }
    await replaceAllProgress(parsed);
    const colSuffix =
      parsed.collections && parsed.collections.length > 0
        ? `、${parsed.collections.length} 个收藏夹`
        : '';
    return {
      ok: true,
      message: `已导入 ${parsed.conceptProgress.length} 条知识点进度、${parsed.fsrsCards.length} 张记忆卡${colSuffix}`,
    };
  } catch {
    return { ok: false, message: 'JSON 解析失败，请检查文件是否损坏' };
  }
}
