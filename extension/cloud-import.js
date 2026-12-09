/* Browser-side cloud URL importer (Google Drive, Dropbox, direct HTTPS files & ZIP archives).
 * Never stores credentials or contacts third-party proxies; fetches only the user-provided HTTPS URL.
 */
((root) => {
  "use strict";

  const MAX_CLOUD_BYTES = 512 * 1024 * 1024;
  const MAX_ZIP_ENTRIES = 5000;

  function resolveCloudUrl(rawInput) {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) throw Error("Paste a Google Drive, Dropbox, or direct HTTPS file/ZIP link.");
    let parsed;
    try { parsed = new URL(trimmed); } catch { throw Error("Invalid URL. Provide an https:// link."); }
    if (parsed.protocol !== "https:") throw Error("Only https:// links are allowed.");

    const host = parsed.hostname.toLowerCase();
    // 1. Google Drive share links: /file/d/<ID>/view, /open?id=<ID>, /uc?id=<ID>
    if (host === "drive.google.com" || host === "drive.usercontent.google.com" || host === "docs.google.com") {
      const idFromPath = parsed.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/)?.[1];
      const idFromQuery = parsed.searchParams.get("id");
      const fileId = idFromPath || (idFromQuery && /^[A-Za-z0-9_-]{10,}$/.test(idFromQuery) ? idFromQuery : null);
      if (fileId) {
        return {
          provider: "gdrive",
          fetchUrl: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
          fallbackUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
          origin: "https://drive.usercontent.google.com/*",
          fallbackOrigin: "https://drive.google.com/*",
          suggestedName: `${fileId}`
        };
      }
      const folderId = parsed.pathname.match(/\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,})/)?.[1];
      if (folderId) {
        return {
          provider: "gdrive-folder",
          folderId,
          fetchUrl: `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`,
          origin: "https://drive.google.com/*",
          fallbackOrigin: "https://drive.usercontent.google.com/*",
          suggestedName: `gdrive-folder-${folderId}`
        };
      }
    }

    // 2. Dropbox share links (?dl=0 -> ?dl=1)
    if (host === "www.dropbox.com" || host === "dropbox.com") {
      const next = new URL(parsed.href);
      next.searchParams.set("dl", "1");
      return {
        provider: "dropbox",
        fetchUrl: next.href,
        origin: `${next.origin}/*`,
        suggestedName: decodeURIComponent(next.pathname.split("/").pop() || "dropbox-download")
      };
    }

    // 3. GitHub blob links -> raw.githubusercontent.com
    if (host === "github.com") {
      const m = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
      if (m) {
        return {
          provider: "github-raw",
          fetchUrl: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`,
          origin: "https://raw.githubusercontent.com/*",
          suggestedName: decodeURIComponent(m[4].split("/").pop() || "github-file")
        };
      }
    }

    // 4. Direct HTTPS file / ZIP URL
    return {
      provider: "https",
      fetchUrl: parsed.href,
      origin: `${parsed.origin}/*`,
      suggestedName: decodeURIComponent(parsed.pathname.split("/").pop() || "cloud-download")
    };
  }

  function filenameFromDisposition(header, fallback) {
    if (typeof header === "string") {
      const utf8 = header.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
      if (utf8) { try { return decodeURIComponent(utf8[1]).replace(/[\\/:*?"<>|]/g, "_"); } catch {} }
      const basic = header.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
      if (basic) return basic[1].trim().replace(/[\\/:*?"<>|]/g, "_");
    }
    return fallback || "downloaded-file";
  }

  function isZipBytes(u8) {
    return u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 0x03 || u8[2] === 0x05) && (u8[3] === 0x04 || u8[3] === 0x06);
  }

  async function inflateRaw(compressed) {
    if (typeof DecompressionStream === "function") {
      const ds = new DecompressionStream("deflate-raw");
      const writer = ds.writable.getWriter();
      writer.write(compressed);
      writer.close();
      const chunks = [];
      const reader = ds.readable.getReader();
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_CLOUD_BYTES) throw Error("Decompressed ZIP entry exceeds 96 MiB limit.");
        chunks.push(value);
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.byteLength; }
      return out;
    }
    if (typeof require === "function") {
      return new Uint8Array(require("node:zlib").inflateRawSync(compressed));
    }
    throw Error("ZIP decompression is unavailable in this browser.");
  }

  async function extractZipEntries(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // Locate End of Central Directory (EOCD) record (0x06054b50)
    let eocd = -1;
    const minOff = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= minOff; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw Error("Invalid or truncated ZIP archive.");
    const cdCount = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    if (cdCount > MAX_ZIP_ENTRIES) throw Error("ZIP archive exceeds 2000 entries.");
    const decoder = new TextDecoder("utf-8");
    const entries = [];
    let pos = cdOffset, totalUncompressed = 0;
    for (let i = 0; i < cdCount && pos + 46 <= u8.length; i++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const uncompSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOff = dv.getUint32(pos + 42, true);
      const name = decoder.decode(u8.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, "/").replace(/^\/+/, "");
      pos += 46 + nameLen + extraLen + commentLen;
      if (!name || name.endsWith("/") || name.includes("..") || /(?:^|\/)__MACOSX\//.test(name)) continue;
      if (localOff + 30 > u8.length || dv.getUint32(localOff, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = u8.subarray(dataStart, dataStart + compSize);
      totalUncompressed += uncompSize;
      if (totalUncompressed > MAX_CLOUD_BYTES) throw Error("ZIP archive exceeds 96 MiB uncompressed limit.");
      let bytes;
      if (method === 0) bytes = raw.slice();
      else if (method === 8) bytes = await inflateRaw(raw);
      else continue; // skip unsupported compression methods
      entries.push({
        path: name,
        file: {
          name: name.split("/").pop(),
          size: bytes.byteLength,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        }
      });
    }
    return entries;
  }

  function parseGoogleDriveFolderHtml(html) {
    const items = [], seen = new Set();
    // Standard public embeddedfolderview rows contain /file/d/<ID>/view and flip-entry-title
    const entryRe = /href="https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,})\/[^"]*"[^>]*>[\s\S]*?<div[^>]*class="flip-entry-title"[^>]*>([^<]+)<\/div>/gi;
    let m;
    while ((m = entryRe.exec(html)) && items.length < 500) {
      const id = m[1], name = m[2].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').trim();
      if (id && name && !seen.has(id)) { seen.add(id); items.push({ id, name }); }
    }
    if (!items.length) {
      // Fallback: extract bare /file/d/<ID>/view links
      const altRe = /\/file\/d\/([A-Za-z0-9_-]{10,})\/view/gi;
      while ((m = altRe.exec(html)) && items.length < 200) {
        if (!seen.has(m[1])) { seen.add(m[1]); items.push({ id: m[1], name: `file-${m[1]}` }); }
      }
    }
    return items;
  }

  async function fetchCloudEntries(rawUrl, { fetchImpl = root.fetch, requestPermission = null } = {}) {
    const target = resolveCloudUrl(rawUrl);
    if (typeof requestPermission === "function") {
      const origins = [target.origin, ...(target.fallbackOrigin ? [target.fallbackOrigin] : [])];
      await requestPermission(origins);
    }
    const useBackgroundFetch = fetchImpl === root.fetch && typeof root.chrome?.runtime?.sendMessage === "function";
    const decodeBase64 = (b64) => {
      const bin = atob(b64 || "");
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    const doFetch = async (url) => {
      if (useBackgroundFetch) {
        const res = await new Promise((resolve, reject) => {
          root.chrome.runtime.sendMessage({ type: "dashboard-cloud-fetch", url }, (reply) => {
            const err = root.chrome.runtime.lastError;
            if (err) { reject(Error(err.message || "Extension background fetch failed.")); return; }
            if (!reply || reply.ok === false) { reject(Error(reply?.error || "Cloud download failed.")); return; }
            resolve(reply.result || reply);
          });
        });
        const data = res && res.chunked && root.KiCadChunkedReplies?.read
          ? await root.KiCadChunkedReplies.read(res, (msg) => new Promise((resolve, reject) => {
              root.chrome.runtime.sendMessage(msg, (r) => root.chrome.runtime.lastError ? reject(Error(root.chrome.runtime.lastError.message)) : resolve(r?.result || r));
            }))
          : res;
        const bytes = decodeBase64(data.base64);
        if (bytes.byteLength > MAX_CLOUD_BYTES) throw Error("Cloud file exceeds the 512 MiB viewer limit.");
        const cd = data.contentDisposition || "";
        const ct = data.contentType || "";
        return {
          bytes,
          headers: { get: (k) => { const lk = String(k || "").toLowerCase(); return lk === "content-disposition" ? cd : lk === "content-type" ? ct : ""; } }
        };
      }
      const resp = await fetchImpl(url, { credentials: "omit", redirect: "follow" });
      if (!resp.ok) throw Error(`Cloud download failed (HTTP ${resp.status}). Ensure the link is shared publicly ("Anyone with the link").`);
      const buf = await resp.arrayBuffer();
      if (buf.byteLength > MAX_CLOUD_BYTES) throw Error("Cloud file exceeds the 512 MiB viewer limit.");
      return { bytes: new Uint8Array(buf), headers: resp.headers };
    };
    if (target.provider === "gdrive-folder") {
      const folderRes = await doFetch(target.fetchUrl);
      const html = new TextDecoder("utf-8").decode(folderRes.bytes);
      if (/accounts\.google\.com|ServiceLogin|Sign in/i.test(html) && !/flip-entry/i.test(html)) {
        throw Error("This Google Drive folder is private or requires sign-in. Share it as 'Anyone with the link' or download it as a ZIP.");
      }
      const listed = parseGoogleDriveFolderHtml(html);
      if (!listed.length) throw Error("No readable files were found in this public Google Drive folder. Ensure files are shared publicly or share a ZIP link.");
      const entries = [];
      let total = 0;
      for (const item of listed) {
        if (total >= MAX_CLOUD_BYTES) break;
        const dlUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(item.id)}&export=download&confirm=t`;
        try {
          const res = await doFetch(dlUrl);
          if (isZipBytes(res.bytes)) {
            const zEntries = await extractZipEntries(res.bytes);
            entries.push(...zEntries);
          } else {
            const fname = filenameFromDisposition(res.headers?.get?.("content-disposition") || "", item.name);
            total += res.bytes.byteLength;
            entries.push({
              path: fname,
              file: {
                name: fname,
                size: res.bytes.byteLength,
                arrayBuffer: async () => res.bytes.buffer.slice(res.bytes.byteOffset, res.bytes.byteOffset + res.bytes.byteLength)
              }
            });
          }
        } catch {}
      }
      if (!entries.length) throw Error("Could not download files from this Google Drive folder. Check that the folder is publicly shared.");
      return { entries, stripFolder: false, provider: "gdrive-folder" };
    }
    let res;
    try {
      res = await doFetch(target.fetchUrl);
    } catch (err) {
      if (target.fallbackUrl) res = await doFetch(target.fallbackUrl);
      else throw err;
    }
    const contentType = res.headers?.get?.("content-type") || "";
    const disp = res.headers?.get?.("content-disposition") || "";
    // Detect Google Drive sign-in / private HTML interstitial
    if (/text\/html/i.test(contentType) && !/\.html?$/i.test(target.suggestedName)) {
      const preview = new TextDecoder("latin1").decode(res.bytes.subarray(0, Math.min(2048, res.bytes.length)));
      if (/accounts\.google\.com|ServiceLogin|Google Drive - Quota exceeded|Sign in/i.test(preview)) {
        throw Error("This Google Drive file is private or requires sign-in. Share it as 'Anyone with the link' or download it and open locally.");
      }
    }
    if (isZipBytes(res.bytes)) {
      const entries = await extractZipEntries(res.bytes);
      if (!entries.length) throw Error("The downloaded ZIP archive did not contain any readable files.");
      return { entries, stripFolder: true, provider: target.provider };
    }
    const name = filenameFromDisposition(disp, target.suggestedName);
    return {
      entries: [{
        path: name,
        file: {
          name,
          size: res.bytes.byteLength,
          arrayBuffer: async () => res.bytes.buffer.slice(res.bytes.byteOffset, res.bytes.byteOffset + res.bytes.byteLength)
        }
      }],
      stripFolder: false,
      provider: target.provider
    };
  }

  const api = { resolveCloudUrl, filenameFromDisposition, isZipBytes, extractZipEntries, parseGoogleDriveFolderHtml, fetchCloudEntries };
  root.KiCadCloudImport = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
