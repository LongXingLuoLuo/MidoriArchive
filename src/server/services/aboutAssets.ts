import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const maxBytes = 5 * 1024 * 1024;
const maxRequestBytes = 6 * 1024 * 1024;
const types = {
  "image/png": ["png", "image/png"],
  "image/jpeg": ["jpg", "image/jpeg"],
  "image/webp": ["webp", "image/webp"],
  "image/gif": ["gif", "image/gif"],
  "image/avif": ["avif", "image/avif"],
} as const;
const filenamePattern = /^[a-f0-9-]+\.(png|jpe?g|webp|gif|avif)$/;

export class AboutAssetError extends Error {
  constructor(public status: 400 | 404 | 413, message: string) { super(message); }
}

export async function parseAboutAssetForm(request: Request): ReturnType<Response["formData"]> {
  const declared = request.headers.get("content-length");
  if (declared && /^\d+$/.test(declared) && Number(declared) > maxRequestBytes) {
    if (request.body) void request.body.cancel().catch(() => {});
    throw new AboutAssetError(413, "上传请求不能超过 6MB");
  }
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxRequestBytes) {
          void reader.cancel().catch(() => {});
          throw new AboutAssetError(413, "上传请求不能超过 6MB");
        }
        chunks.push(Uint8Array.from(value).buffer);
      }
    } finally {
      reader.releaseLock();
    }
  }
  try {
    return await new Response(new Blob(chunks), {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    throw new AboutAssetError(400, "无效的上传请求");
  }
}

function matchesSignature(type: string, data: Uint8Array): boolean {
  const b = Buffer.from(data);
  switch (type) {
    case "image/png": return b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/jpeg": return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/gif": return b.length >= 6 && ["GIF87a", "GIF89a"].includes(b.toString("ascii", 0, 6));
    case "image/webp": return b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
    case "image/avif": {
      if (b.length < 16 || b.toString("ascii", 4, 8) !== "ftyp") return false;
      const boxSize = b.readUInt32BE(0);
      if (boxSize < 16 || boxSize > b.length || boxSize % 4 !== 0) return false;
      for (let i = 8; i + 4 <= boxSize; i += 4) {
        if (i !== 12 && ["avif", "avis"].includes(b.toString("ascii", i, i + 4))) return true;
      }
      return false;
    }
    default: return false;
  }
}

export async function saveAboutAsset(file: File, dataDir = process.env.DATA_DIR ?? "./data"): Promise<string> {
  const info = types[file.type as keyof typeof types];
  if (!info) throw new AboutAssetError(400, "不支持的图片类型");
  if (file.size > maxBytes) throw new AboutAssetError(413, "图片不能超过 5MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesSignature(file.type, bytes)) throw new AboutAssetError(400, "图片文件内容无效");
  const dir = join(dataDir, "site-assets");
  await mkdir(dir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${info[0]}`;
  await writeFile(join(dir, filename), bytes, { flag: "wx" });
  return `/api/media/assets/${filename}`;
}

export async function readAboutAsset(filename: string, dataDir = process.env.DATA_DIR ?? "./data"): Promise<{ bytes: Buffer; contentType: string }> {
  if (!filenamePattern.test(filename)) throw new AboutAssetError(400, "无效的文件名");
  const extension = filename.slice(filename.lastIndexOf(".") + 1);
  const contentType = extension === "jpg" || extension === "jpeg" ? "image/jpeg" : `image/${extension}`;
  try {
    return { bytes: await readFile(join(dataDir, "site-assets", filename)), contentType };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AboutAssetError(404, "图片不存在");
    throw error;
  }
}
