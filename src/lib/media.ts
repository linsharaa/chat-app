import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { ChatMediaDoc, MediaMeta } from '../types/chat';

const MAX_DATA_URL_CHARS = 900_000;
const MAX_RAW_FILE_BYTES = 520 * 1024;
const mediaCache = new Map<string, string>();

export interface PreparedMedia {
  dataUrl: string;
  meta: MediaMeta;
}

export function compressImageFile(file: Blob, fileName = 'image.webp'): Promise<PreparedMedia> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1440;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('无法处理图片'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const mime = 'image/webp';
      let quality = 0.82;
      let dataUrl = canvas.toDataURL(mime, quality);
      while (dataUrl.length > MAX_DATA_URL_CHARS && quality > 0.32) {
        quality -= 0.12;
        dataUrl = canvas.toDataURL(mime, quality);
      }

      if (dataUrl.length > MAX_DATA_URL_CHARS) {
        // Fallback downscale
        const scale = 0.65;
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      }

      if (dataUrl.length > MAX_DATA_URL_CHARS) {
        reject(new Error('图片压缩后仍超过限制，请选择更小的图片'));
        return;
      }

      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      const safeName = (fileName.replace(/\.[^.]+$/, '').slice(0, 154) || 'image') + '.webp';
      resolve({
        dataUrl,
        meta: {
          fileName: safeName,
          mimeType: dataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : mime,
          sizeBytes: approxBytes,
          width: canvas.width,
          height: canvas.height,
        },
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取该图片文件'));
    };
    img.src = objectUrl;
  });
}

export function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(blob);
  });
}

export async function prepareFileAttachment(file: File): Promise<PreparedMedia> {
  if (file.type.startsWith('image/')) {
    return compressImageFile(file, file.name || 'image.webp');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('单个普通文件上限为 500 KB（图片会自动压缩发送）');
  }
  const dataUrl = await readBlobAsDataUrl(file);
  if (dataUrl.length > MAX_DATA_URL_CHARS) {
    throw new Error('文件体积超过单条附件上限（500 KB）');
  }
  return {
    dataUrl,
    meta: {
      fileName: (file.name || 'attachment').slice(0, 160),
      mimeType: (file.type || 'application/octet-stream').slice(0, 100),
      sizeBytes: file.size,
    },
  };
}

export async function uploadMediaBlob(
  convId: string,
  mediaId: string,
  uploaderId: string,
  prepared: PreparedMedia
): Promise<void> {
  const path = `conversations/${convId}/media/${mediaId}`;
  try {
    await setDoc(doc(db, 'conversations', convId, 'media', mediaId), {
      uploaderId,
      fileName: prepared.meta.fileName,
      mimeType: prepared.meta.mimeType,
      sizeBytes: prepared.meta.sizeBytes,
      dataUrl: prepared.dataUrl,
      createdAt: serverTimestamp(),
    });
    mediaCache.set(`${convId}/${mediaId}`, prepared.dataUrl);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchMediaDataUrl(convId: string, mediaId: string): Promise<string | null> {
  const key = `${convId}/${mediaId}`;
  const cached = mediaCache.get(key);
  if (cached) return cached;

  const path = `conversations/${convId}/media/${mediaId}`;
  try {
    const snap = await getDoc(doc(db, 'conversations', convId, 'media', mediaId));
    if (!snap.exists()) return null;
    const data = snap.data() as ChatMediaDoc;
    if (data.dataUrl) {
      mediaCache.set(key, data.dataUrl);
      return data.dataUrl;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function cacheMediaLocally(convId: string, mediaId: string, dataUrl: string): void {
  mediaCache.set(`${convId}/${mediaId}`, dataUrl);
}
