/**
 * When a photo was taken, from its EXIF data (JPEG, HEIC, WebP). A file's own date says when it was
 * copied, which is no good for telling two rehearsals apart. Null when the photo doesn't say.
 */
export async function photoDate(file: File): Promise<Date | null> {
  const buf = await file.slice(0, 512 * 1024).arrayBuffer();
  const v = new DataView(buf);
  const b = new Uint8Array(buf);
  for (let i = 0; i + 14 < b.length; i++) {
    // "Exif\0\0", then a TIFF header
    if (b[i] !== 0x45 || b[i + 1] !== 0x78 || b[i + 2] !== 0x69 || b[i + 3] !== 0x66 || b[i + 4] || b[i + 5]) continue;
    const found = readTiff(v, i + 6);
    if (found) return found;
  }
  return null;
}

function readTiff(v: DataView, at: number): Date | null {
  try {
    const order = v.getUint16(at);
    if (order !== 0x4949 && order !== 0x4d4d) return null;
    const le = order === 0x4949;
    const entries = (dir: number) => {
      const out = new Map<number, number>();
      const n = v.getUint16(at + dir, le);
      for (let i = 0; i < n; i++) out.set(v.getUint16(at + dir + 2 + 12 * i, le), at + dir + 2 + 12 * i);
      return out;
    };
    const text = (entry: number | undefined) => {
      if (entry === undefined) return "";
      const n = v.getUint32(entry + 4, le);
      const from = n > 4 ? at + v.getUint32(entry + 8, le) : entry + 8;
      let s = "";
      for (let i = 0; i < Math.min(n, 40); i++) s += String.fromCharCode(v.getUint8(from + i));
      return s.replace(/\0.*$/, "");
    };
    const main = entries(v.getUint32(at + 4, le));
    const sub = main.get(0x8769);
    const exif = sub === undefined ? new Map<number, number>() : entries(v.getUint32(sub + 8, le));
    const m = (text(exif.get(0x9003)) || text(exif.get(0x9004)) || text(main.get(0x0132))).match(
      /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/
    );
    if (!m) return null;
    const zone = text(exif.get(0x9011)).match(/^[+-]\d{2}:\d{2}$/)?.[0] ?? "";
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`);
    return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getTime() > Date.now() + 86_400_000 ? null : d;
  } catch {
    // Cut off or damaged
    return null;
  }
}
