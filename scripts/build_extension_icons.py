"""Generate crisp EDA PCB/schematic extension icons without external dependencies."""
from pathlib import Path
import math
import struct
import zlib


REPO_ROOT = Path(__file__).resolve().parents[1]
EXT_ICONS = REPO_ROOT / 'extension/icons'
VSCODE_ICON = REPO_ROOT / 'vscode-extension/icon.png'
VSCODE_MEDIA_ICON = REPO_ROOT / 'vscode-extension/media/icons/icon48.png'


def chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)


def seg_dist(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    if denom <= 1e-12:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def smooth_cov(sdf: float, aa: float) -> float:
    if sdf <= -aa:
        return 1.0
    if sdf >= aa:
        return 0.0
    t = (sdf + aa) / (2.0 * aa)
    return 1.0 - (t * t * (3.0 - 2.0 * t))


def blend(dst, src_rgb, alpha: float):
    if alpha <= 0.0:
        return dst
    if alpha >= 1.0:
        return (src_rgb[0], src_rgb[1], src_rgb[2], 1.0)
    inv = 1.0 - alpha
    out_a = alpha + dst[3] * inv
    if out_a <= 1e-9:
        return (0.0, 0.0, 0.0, 0.0)
    return (
        (src_rgb[0] * alpha + dst[0] * dst[3] * inv) / out_a,
        (src_rgb[1] * alpha + dst[1] * dst[3] * inv) / out_a,
        (src_rgb[2] * alpha + dst[2] * dst[3] * inv) / out_a,
        out_a,
    )


def rounded_rect_sdf(x: float, y: float, half: float, radius: float) -> float:
    qx = abs(x - 0.5) - (half - radius)
    qy = abs(y - 0.5) - (half - radius)
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - radius


def render_icon(size: int) -> bytes:
    # True 90 deg + 45 deg mitered PCB copper routing forming an architectural 'K'
    spine = ((0.30, 0.23), (0.30, 0.77))
    upper_45 = ((0.30, 0.51), (0.56, 0.25))
    upper_run = ((0.56, 0.25), (0.71, 0.25))
    lower_45 = ((0.36, 0.45), (0.62, 0.71))
    lower_run = ((0.62, 0.71), (0.71, 0.71))
    traces = (spine, upper_45, upper_run, lower_45, lower_run)

    # Secondary subtle differential accent trace in upper-left / lower-left PCB field
    accent_traces = (
        ((0.17, 0.36), (0.22, 0.36)),
        ((0.17, 0.64), (0.22, 0.64)),
    )

    # Plated through-hole ENIG gold vias (x, y, outer_r, drill_r)
    vias = (
        (0.30, 0.23, 0.072, 0.030),
        (0.30, 0.77, 0.072, 0.030),
        (0.71, 0.25, 0.076, 0.032),
        (0.71, 0.71, 0.076, 0.032),
    )

    trace_half_w = 0.036 if size >= 32 else 0.044
    aa = max(0.68 / size, 0.0035)
    raw = bytearray()

    for row in range(size):
        raw.append(0)
        y = (row + 0.5) / size
        for col in range(size):
            x = (col + 0.5) / size
            card_sdf = rounded_rect_sdf(x, y, 0.465, 0.21)
            card_cov = smooth_cov(card_sdf, aa)
            if card_cov <= 0.0:
                raw.extend((0, 0, 0, 0))
                continue

            # Rich obsidian/emerald solder-mask gradient
            diag = 0.55 * (1.0 - x) + 0.45 * (1.0 - y)
            glow = max(0.0, 1.0 - math.hypot(x - 0.34, y - 0.30) * 1.35)
            bg_r = 11.0 + 10.0 * diag + 12.0 * glow
            bg_g = 24.0 + 22.0 * diag + 30.0 * glow
            bg_b = 31.0 + 24.0 * diag + 32.0 * glow
            px = (bg_r, bg_g, bg_b, 1.0)

            # Subtle PCB inner rim highlight
            rim_sdf = abs(card_sdf + 0.014) - 0.007
            rim_cov = smooth_cov(rim_sdf, aa) * (0.26 + 0.18 * (1.0 - y))
            if size >= 24 and rim_cov > 0.0:
                px = blend(px, (116.0, 224.0, 196.0), rim_cov)

            # Subtle copper bus stubs on left edge (32px+)
            if size >= 32:
                ad = min(seg_dist(x, y, a[0], a[1], b[0], b[1]) for a, b in accent_traces) - 0.014
                acov = smooth_cov(ad, aa) * 0.28
                if acov > 0.0:
                    px = blend(px, (94.0, 234.0, 212.0), acov)

            # Main 45-degree PCB copper K-traces (luminous emerald-cyan gradient)
            td = min(seg_dist(x, y, a[0], a[1], b[0], b[1]) for a, b in traces) - trace_half_w
            # Soft trace halo
            if size >= 32 and td < 0.055:
                halo = max(0.0, 1.0 - max(0.0, td) / 0.055) ** 2 * 0.22
                px = blend(px, (52.0, 211.0, 153.0), halo)

            tcov = smooth_cov(td, aa)
            if tcov > 0.0:
                tr = 74.0 + 46.0 * (1.0 - y)
                tg = 218.0 + 26.0 * (1.0 - y)
                tb = 186.0 + 34.0 * x
                px = blend(px, (tr, tg, tb), tcov)

            # Plated ENIG gold annular-ring vias with crisp dark drill holes
            for vx, vy, vr, dr in vias:
                vd = math.hypot(x - vx, y - vy)
                pad_cov = smooth_cov(vd - vr, aa)
                if pad_cov > 0.0:
                    # Warm ENIG gold pad with subtle top-left specular
                    spec = max(0.0, 1.0 - math.hypot((x - vx + vr * 0.25) / vr, (y - vy + vr * 0.25) / vr) * 0.7)
                    gr = min(255.0, 234.0 + 21.0 * spec)
                    gg = min(255.0, 184.0 + 38.0 * spec)
                    gb = min(255.0, 72.0 + 52.0 * spec)
                    px = blend(px, (gr, gg, gb), pad_cov)
                if size >= 24:
                    drill_cov = smooth_cov(vd - dr, aa)
                    if drill_cov > 0.0:
                        px = blend(px, (11.0, 21.0, 27.0), drill_cov)

            r = max(0, min(255, round(px[0])))
            g = max(0, min(255, round(px[1])))
            b = max(0, min(255, round(px[2])))
            a = max(0, min(255, round(card_cov * 255.0)))
            raw.extend((r, g, b, a))

    return (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
        + chunk(b'IDAT', zlib.compress(bytes(raw), 9))
        + chunk(b'IEND', b'')
    )


if __name__ == '__main__':
    EXT_ICONS.mkdir(parents=True, exist_ok=True)
    for sz in (16, 32, 48, 128):
        (EXT_ICONS / f'icon{sz}.png').write_bytes(render_icon(sz))
    if VSCODE_ICON.parent.is_dir():
        VSCODE_ICON.write_bytes(render_icon(128))
    if VSCODE_MEDIA_ICON.parent.is_dir():
        VSCODE_MEDIA_ICON.write_bytes((EXT_ICONS / 'icon48.png').read_bytes())
    print('Built precision PCB extension icons: 16, 32, 48, 128 px (+ VS Code icon)')
