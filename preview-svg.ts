const dataFile = "contributions.json";
const previewFile = "grid.svg";

const previewWeeks = 52;
const cellSize = 14;
const cellGap = 2;
const cellRadius = 2;
const cornerRadius = 24;
const color1 = "#11262D";
const color2 = "#DFFF00";

const glassBlur = 3;
const glassRefraction = 40;
const glassBezel = 20;
const glassSaturate = 1.5;
const glassTint = "#ffffff";
const glassTintOpacity = 0.12;
const rimOpacity = 0.55;
const rimGlowOpacity = 0.35;
const rimGlowWidth = 10;

const waveInterval = 6;
const waveDuration = 3;
const waveSigmaLeft = 90;
const waveSigmaRight = 30;

// Stats panel, drawn below the grid when the data has stats
const statsGap = 16; // space between grid and stats panels
const statsHeight = 7 * (cellSize + cellGap) - cellGap; // equal to grid height so both panels share one glass filter
const statsPad = 28; // left and right inner padding
const statsColWidth = 140; // width per stat column (2 columns)
const statsRowGap = 36; // baseline distance between the 2 stat rows
const statsLangGap = 32; // space between stats and languages
const valueSize = 22;
const valueWeight = 600;
const labelSize = 13;
const langBarHeight = 8;
const langLegendCols = 4;
const langLegendRowGap = 22;
const langPctDigits = 0; // decimals in legend percentages
const langTextSize = 12;
const langDot = 4; // legend dot radius
const langColors = [
    "#0072BD",
    "#D95319",
    "#EDB120",
    "#7E2F8E",
    "#77AC30",
    "#4DBEEE",
    "#A2142F",
    "#FFD60A",
    "#6582FD",
    "#FF453A",
    "#00A3A3",
    "#CB845D",
]; // gem12, in language rank order
const statsBg = color1;
const statsRefract = false; // refraction blurs text everywhere outside the sweep band
const valueColor = color2;
const textColor = "#E6ECEE";
const mutedColor = "#8FA3A9";
const fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const compactFrom = 10000; // numbers at or above this render as 12.3K
const statLabels = { stars: "Stars", commits: "Commits", prs: "PRs", contributedTo: "Contributed to" } as const;

export type Day = { date: string; weekday: number; count: number; level: number };
export type Stats = { stars: number; commits: number; prs: number; contributedTo: number };
export type Language = { name: string; size: number; share: number };
export type PreviewData = { weeks: Day[][]; stats?: Stats; languages?: Language[] };

function mix(a: string, b: string, t: number): string {
    const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    const [r, g, bl] = ca.map((v, i) => Math.round(v + (cb[i] - v) * t));
    return `rgb(${r}, ${g}, ${bl})`;
}

function gaussAlpha(d: number, sigma: number): number {
    const floor = Math.exp(-4.5);
    const g = Math.exp(-(d * d) / (2 * sigma ** 2));
    return 1 - Math.max(0, g - floor) / (1 - floor);
}

function glassMap(w: number, h: number, radius: number, bezel: number): Uint8Array {
    const rgb = new Uint8Array(w * h * 3);
    const hx = w / 2;
    const hy = h / 2;
    const r = Math.min(radius, hx, hy);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const px = x + 0.5 - hx;
            const py = y + 0.5 - hy;
            const qx = Math.abs(px) - (hx - r);
            const qy = Math.abs(py) - (hy - r);
            let sd: number, nx: number, ny: number;
            if (qx > 0 && qy > 0) {
                const l = Math.hypot(qx, qy);
                sd = l - r;
                nx = (qx / l) * Math.sign(px);
                ny = (qy / l) * Math.sign(py);
            } else if (qx > qy) {
                sd = qx - r;
                nx = Math.sign(px);
                ny = 0;
            } else {
                sd = qy - r;
                nx = 0;
                ny = Math.sign(py);
            }
            const t = Math.max(0, 1 + sd / bezel);
            const m = t * t;
            const i = (y * w + x) * 3;
            rgb[i] = Math.round(128 - nx * m * 127);
            rgb[i + 1] = Math.round(128 - ny * m * 127);
            rgb[i + 2] = 128;
        }
    }
    return rgb;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
    const body = new Uint8Array(4 + data.length);
    body.set(new TextEncoder().encode(type), 0);
    body.set(data, 4);
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    chunk.set(body, 4);
    view.setUint32(8 + data.length, crc32(body));
    return chunk;
}

async function encodePng(w: number, h: number, rgb: Uint8Array): Promise<string> {
    const raw = new Uint8Array(h * (w * 3 + 1));
    for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
    const idat = new Uint8Array(await new Response(stream).arrayBuffer());
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, w);
    view.setUint32(4, h);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const parts = [
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", idat),
        pngChunk("IEND", new Uint8Array()),
    ];
    const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) {
        png.set(p, offset);
        offset += p.length;
    }
    let binary = "";
    for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
    return btoa(binary);
}

function bandStops(): { width: number; stops: string[] } {
    const width = 3 * waveSigmaLeft + 3 * waveSigmaRight;
    const stops = Array.from({ length: 25 }, (_, i) => {
        const sigma = i < 12 ? waveSigmaLeft : waveSigmaRight;
        const d = (i / 12 - 1) * 3 * sigma;
        const offset = (3 * waveSigmaLeft + d) / width;
        const opacity = 1 - gaussAlpha(d, sigma);
        return `<stop offset="${offset.toFixed(4)}" stop-color="#000" stop-opacity="${opacity.toFixed(3)}"/>`;
    });
    return { width, stops };
}

function escapeXml(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatCount(n: number): string {
    return n >= compactFrom
        ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)
        : n.toLocaleString("en-US");
}

function gridCells(weeks: Day[][]): string[] {
    const recent = weeks.slice(-previewWeeks);
    const offset = previewWeeks - recent.length;
    const step = cellSize + cellGap;
    return recent.flatMap((week, w) =>
        week.map((day) => {
            const x = (w + offset) * step;
            const y = day.weekday * step;
            const fill = mix(color1, color2, day.level / 4);
            return `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="${cellRadius}" fill="${fill}"/>`;
        })
    );
}

// left: 2x2 stat values with labels; right: stacked language bar with a legend below
function statsContent(width: number, stats: Stats, languages: Language[]): string[] {
    const font = `font-family="${fontFamily}"`;
    const row1 = Math.round((statsHeight - statsRowGap) / 2 + valueSize * 0.36);
    const entries = Object.entries(statLabels) as [keyof Stats, string][];
    const statTexts = entries.map(([key, label], i) => {
        const x = statsPad + (i % 2) * statsColWidth;
        const y = row1 + Math.floor(i / 2) * statsRowGap;
        return `<text x="${x}" y="${y}" ${font}><tspan font-size="${valueSize}" font-weight="${valueWeight}" fill="${valueColor}">${
            formatCount(stats[key])
        }</tspan><tspan dx="8" font-size="${labelSize}" fill="${mutedColor}">${label}</tspan></text>`;
    });

    const langX = statsPad + 2 * statsColWidth + statsLangGap;
    const langW = width - statsPad - langX;
    const barY = row1 - Math.round(valueSize * 0.36) - langBarHeight / 2;
    let cursor = langX;
    const segments = languages.map((lang, i) => {
        const w = lang.share * langW;
        const rect = `<rect x="${cursor.toFixed(2)}" y="${barY}" width="${
            w.toFixed(2)
        }" height="${langBarHeight}" fill="${langColors[i % langColors.length]}"/>`;
        cursor += w;
        return rect;
    });
    const colW = langW / langLegendCols;
    const legendRows = Math.ceil(languages.length / langLegendCols);
    const legend = languages.map((lang, i) => {
        const x = langX + (i % langLegendCols) * colW;
        // last legend row shares its baseline with the second stat row
        const y = row1 + statsRowGap - (legendRows - 1 - Math.floor(i / langLegendCols)) * langLegendRowGap;
        return [
            `<circle cx="${(x + langDot).toFixed(2)}" cy="${y - langTextSize * 0.35}" r="${langDot}" fill="${
                langColors[i % langColors.length]
            }"/>`,
            `<text x="${
                (x + langDot * 2 + 6).toFixed(2)
            }" y="${y}" font-size="${langTextSize}" ${font}><tspan fill="${textColor}">${
                escapeXml(lang.name)
            }</tspan><tspan dx="5" fill="${mutedColor}">${(lang.share * 100).toFixed(langPctDigits)}%</tspan></text>`,
        ].join("");
    });
    return [
        `<rect width="${width}" height="${statsHeight}" fill="${statsBg}"/>`,
        ...statTexts,
        `<clipPath id="langbar"><rect x="${langX}" y="${barY}" width="${langW}" height="${langBarHeight}" rx="${
            langBarHeight / 2
        }"/></clipPath>`,
        `<g clip-path="url(#langbar)">`,
        ...segments,
        `</g>`,
        ...legend,
    ];
}

// clip, refraction filter and sweep mask for one panel size; panels of equal size share them
async function glassDefs(id: string, width: number, height: number): Promise<string[]> {
    const map = await encodePng(width, height, glassMap(width, height, cornerRadius, glassBezel));
    const band = bandStops();
    const from = -3 * waveSigmaRight - 3 * waveSigmaLeft;
    const sweepEnd = (waveDuration / waveInterval).toFixed(4);
    return [
        `<clipPath id="c${id}"><rect width="${width}" height="${height}" rx="${cornerRadius}"/></clipPath>`,
        `<filter id="liquid${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB">`,
        `<feGaussianBlur in="SourceGraphic" stdDeviation="${glassBlur}" result="blur"/>`,
        `<feImage href="data:image/png;base64,${map}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" result="map"/>`,
        `<feDisplacementMap in="blur" in2="map" scale="${glassRefraction}" xChannelSelector="R" yChannelSelector="G" result="bent"/>`,
        `<feColorMatrix in="bent" type="saturate" values="${glassSaturate}"/>`,
        `</filter>`,
        `<linearGradient id="band${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${band.width}" y2="0">`,
        ...band.stops,
        `</linearGradient>`,
        `<mask id="m${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">`,
        `<rect width="${width}" height="${height}" fill="#fff"/>`,
        `<rect width="${band.width}" height="${height}" fill="url(#band${id})">`,
        `<animateTransform attributeName="transform" type="translate" values="${from} 0; ${width} 0; ${width} 0" keyTimes="0; ${sweepEnd}; 1" calcMode="spline" keySplines="0.45 0 0.55 1; 0 0 1 1" dur="${waveInterval}s" repeatCount="indefinite"/>`,
        `</rect>`,
        `</mask>`,
    ];
}

function glassPanel(id: string, content: string, width: number, height: number, y: number, refract: boolean): string[] {
    return [
        `<g transform="translate(0 ${y})" clip-path="url(#c${id})">`,
        `<use href="#${content}"/>`,
        `<g mask="url(#m${id})">`,
        ...(refract ? [`<use href="#${content}" filter="url(#liquid${id})"/>`] : []),
        `<rect width="${width}" height="${height}" fill="${glassTint}" fill-opacity="${glassTintOpacity}"/>`,
        `<rect width="${width}" height="${height}" rx="${cornerRadius}" fill="none" stroke="#fff" stroke-opacity="${rimGlowOpacity}" stroke-width="${rimGlowWidth}" filter="url(#glow)"/>`,
        `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${
            cornerRadius - 0.5
        }" fill="none" stroke="#fff" stroke-opacity="${rimOpacity}"/>`,
        `</g>`,
        `</g>`,
    ];
}

export async function buildPreview(data: PreviewData): Promise<string> {
    const step = cellSize + cellGap;
    const width = previewWeeks * step - cellGap;
    const gridHeight = 7 * step - cellGap;
    const withStats = data.stats !== undefined;
    const height = withStats ? gridHeight + statsGap + statsHeight : gridHeight;
    const statsId = statsHeight === gridHeight ? "g" : "s";

    const defs = [...await glassDefs("g", width, gridHeight)];
    if (withStats && statsId === "s") defs.push(...await glassDefs("s", width, statsHeight));
    const body = glassPanel("g", "cells", width, gridHeight, 0, true);
    if (data.stats) body.push(...glassPanel(statsId, "stats", width, statsHeight, gridHeight + statsGap, statsRefract));

    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
        `<defs>`,
        `<g id="cells">`,
        ...gridCells(data.weeks),
        `</g>`,
        ...(data.stats ? [`<g id="stats">`, ...statsContent(width, data.stats, data.languages ?? []), `</g>`] : []),
        `<filter id="glow" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="${
            rimGlowWidth / 2
        }"/></filter>`,
        ...defs,
        `</defs>`,
        ...body,
        `</svg>`,
    ].join("\n");
}

if (import.meta.main) {
    const data = JSON.parse(await Deno.readTextFile(dataFile)) as PreviewData;
    await Deno.writeTextFile(previewFile, (await buildPreview(data)) + "\n");
    console.log(`Wrote ${previewFile} from ${dataFile}`);
}
