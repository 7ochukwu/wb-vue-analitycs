import express from 'express';
import cors from 'cors';
import axios from 'axios';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicPath = path.join(__dirname, '../public');
const port = process.env.PORT || 3000;
const WB_API_URL = 'https://discounts-prices-api.wildberries.ru/api/v2/upload/task';
const WB_API_TOKEN = process.env.WB_API_TOKEN;
const LABEL_PRINTER_NAME = process.env.LABEL_PRINTER_NAME || 'Xprinter_XP_DT426B';
const TRBX_PRINTER_NAME = process.env.TRBX_PRINTER_NAME || 'Xprinter_TRBX_58x40';

const app = express();
const lastPrintJobs = [];
let restartPending = false;

const allowedPrinterNames = () => new Set([LABEL_PRINTER_NAME, TRBX_PRINTER_NAME]);

const runCommand = (command, args = []) => new Promise(resolve => {
    const child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {...process.env, LC_ALL: 'C', LANG: 'C'},
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);

    child.stdout.on('data', chunk => {
        stdout += chunk.toString();
    });
    child.stderr.on('data', chunk => {
        stderr += chunk.toString();
    });
    child.on('error', error => {
        clearTimeout(timer);
        resolve({ok: false, stdout, stderr: error.message});
    });
    child.on('close', code => {
        clearTimeout(timer);
        resolve({ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim(), code});
    });
});

const getDeviceUri = async (printer) => {
    const result = await runCommand('/usr/bin/lpstat', ['-v', printer]);
    if (!result.ok) return '';
    const match = result.stdout.match(/device for .*?:\s*(\S+)/);
    return match ? match[1] : '';
};

const isTcpReachable = (host, port, timeoutMs = 1000) => new Promise(resolve => {
    let socket;
    let settled = false;
    const finish = value => {
        if (settled) return;
        settled = true;
        socket?.destroy();
        resolve(value);
    };

    try {
        socket = net.createConnection({host, port});
    } catch (error) {
        return resolve(false);
    }

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
});

const checkPrinterReachable = async (printer) => {
    const uri = await getDeviceUri(printer);
    if (!uri) return {reachable: false, uri};

    const match = uri.match(/^(?:socket|ipp):\/\/([^/:]+)(?::(\d+))?/i);
    if (!match) return {reachable: true, uri};

    const host = match[1];
    const port = Number(match[2] || (/^ipp:/i.test(uri) ? 631 : 9100));
    return {reachable: await isTcpReachable(host, port), uri};
};

const getPrinterStatus = async (printer) => {
    const state = await runCommand('/usr/bin/lpstat', ['-p', printer]);
    const queue = await runCommand('/usr/bin/lpstat', ['-o', printer]);
    const reach = await checkPrinterReachable(printer);
    const status = !state.ok ? 'unavailable'
        : /\bdisabled\b/i.test(state.stdout) ? 'paused'
        : /\bnow printing\b/i.test(state.stdout) ? 'printing' : 'ready';

    return {
        name: printer,
        available: state.ok,
        reachable: reach.reachable,
        device: reach.uri,
        status,
        state: state.stdout || state.stderr,
        queue: queue.ok ? queue.stdout : '',
    };
};

const bitmapDiagnostics = (buffer) => {
    const marker = Buffer.from('BITMAP ');
    const result = [];
    let offset = 0;

    while ((offset = buffer.indexOf(marker, offset)) !== -1) {
        let cursor = offset;
        let commas = 0;

        while (cursor < buffer.length && commas < 5) {
            if (buffer[cursor] === 44) {
                commas += 1;
            }
            cursor += 1;
        }

        if (commas < 5) break;

        const header = buffer.slice(offset, cursor).toString('ascii');
        const match = header.match(/^BITMAP\s+\d+,\d+,(\d+),(\d+),\d+,$/);
        if (!match) {
            offset = cursor;
            continue;
        }

        const byteLength = Number(match[1]) * Number(match[2]);
        const bitmap = buffer.slice(cursor, cursor + byteLength);
        result.push({
            bytes: bitmap.length,
            hash: createHash('sha256').update(bitmap).digest('hex').slice(0, 12),
        });
        offset = cursor + byteLength;
    }

    return result;
};

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS
    || 'https://rest.well-good.ru,https://local.well-good.ru,https://wb.well-good.ru')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

const isAllowedOrigin = origin => !origin || allowedOrigins.includes(origin)
    || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

app.use(cors({
    origin(origin, callback) {
        return callback(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    maxAge: 86400,
}));

app.use(express.static(publicPath));
app.use(express.json());
app.use('/api/print/raw', express.raw({
    type: 'application/octet-stream',
    limit: '50mb',
}));


app.get('/api/print/status', async (req, res) => {
    const labelPrinter = await getPrinterStatus(LABEL_PRINTER_NAME);
    const trbxPrinter = await getPrinterStatus(TRBX_PRINTER_NAME);

    return res.json({
        ok: labelPrinter.available,
        service: {processId: process.pid},
        printers: {
            label: labelPrinter,
            trbx: trbxPrinter,
        },
    });
});

app.post('/api/print/restart', async (req, res) => {
    if (!isAllowedOrigin(req.get('Origin'))) {
        return res.status(403).json({error: 'Доступ к управлению печатью запрещён'});
    }
    if (restartPending) {
        return res.status(409).json({error: 'Сервис печати уже перезапускается'});
    }
    if (process.platform !== 'darwin' || typeof process.getuid !== 'function') {
        return res.status(501).json({error: 'Перезапуск настроен только для локального сервиса macOS'});
    }

    restartPending = true;
    const service = `gui/${process.getuid()}/ru.well-good.wb-print-service`;
    const registered = await runCommand('/bin/launchctl', ['print', service]);
    if (!registered.ok) {
        restartPending = false;
        return res.status(503).json({error: 'Сервис печати не зарегистрирован в автозапуске ПК'});
    }

    const results = await Promise.all([...allowedPrinterNames()].map(async printer => {
        const enabled = await runCommand('/usr/sbin/cupsenable', [printer]);
        const accepting = await runCommand('/usr/sbin/cupsaccept', [printer]);
        return {printer, enabled, accepting};
    }));
    const failed = results.filter(result => !result.enabled.ok || !result.accepting.ok);
    if (failed.length) {
        restartPending = false;
        return res.status(500).json({
            error: `Не удалось возобновить очереди: ${failed.map(result => result.printer).join(', ')}`,
            details: failed,
        });
    }

    res.once('finish', () => {
        setTimeout(() => {
            const child = spawn('/bin/launchctl', ['kickstart', '-k', service], {detached: true, stdio: 'ignore'});
            child.on('error', error => {
                restartPending = false;
                console.error('Не удалось перезапустить сервис печати:', error.message);
            });
            child.on('close', code => {
                if (code !== 0) restartPending = false;
            });
            child.unref();
        }, 300);
    });
    return res.json({ok: true, previousProcessId: process.pid});
});

app.post('/api/print/queue/clear', async (req, res) => {
    if (!isAllowedOrigin(req.get('Origin'))) {
        return res.status(403).json({error: 'Доступ к управлению печатью запрещён'});
    }
    const printer = String(req.query.printer || req.body?.printer || LABEL_PRINTER_NAME).trim();
    const allowedPrinters = allowedPrinterNames();

    if (!allowedPrinters.has(printer)) {
        return res.status(400).json({error: 'Недопустимый принтер'});
    }

    const before = await getPrinterStatus(printer);
    const cleared = await runCommand('/usr/bin/cancel', ['-a', printer]);
    const after = await getPrinterStatus(printer);

    if (!cleared.ok) {
        return res.status(500).json({
            error: cleared.stderr || cleared.stdout || 'Не удалось очистить очередь печати',
            printer,
            before,
            after,
        });
    }

    lastPrintJobs.length = 0;

    return res.json({
        ok: true,
        printer,
        before,
        after,
    });
});

const collectBitmapHashes = (job) => {
    const hashes = [];
    const documents = Array.isArray(job?.documents) ? job.documents : [];

    if (documents.length > 0) {
        for (const document of documents) {
            for (const bitmap of document?.bitmaps ?? []) {
                if (bitmap?.hash) hashes.push(bitmap.hash);
            }
        }

        return hashes;
    }

    for (const bitmap of job?.bitmaps ?? []) {
        if (bitmap?.hash) hashes.push(bitmap.hash);
    }

    return hashes;
};

app.get('/api/print/last-jobs', (req, res) => {
    const printSessionWindowMs = 5000;
    const jobs = lastPrintJobs.map((job, index) => ({
        ...job,
        jobIndex: index + 1,
        bitmapHashes: collectBitmapHashes(job),
    }));

    const jobTime = (job) => {
        const time = new Date(job?.at ?? 0).getTime();

        return Number.isFinite(time) ? time : 0;
    };

    const enrichedJobs = jobs.map(job => {
        const ownCounts = new Map();
        for (const hash of job.bitmapHashes) {
            ownCounts.set(hash, (ownCounts.get(hash) ?? 0) + 1);
        }

        const nearbyHashes = new Set();
        for (const other of jobs) {
            if (other === job) continue;
            if (Math.abs(jobTime(other) - jobTime(job)) > printSessionWindowMs) continue;
            for (const hash of other.bitmapHashes) nearbyHashes.add(hash);
        }

        const duplicateBitmapHashes = [...new Set(job.bitmapHashes)].filter(hash =>
            (ownCounts.get(hash) ?? 0) > 1 || nearbyHashes.has(hash)
        );

        return {
            ...job,
            uniqueBitmapCount: ownCounts.size,
            duplicateBitmapHashes,
            duplicateBitmaps: duplicateBitmapHashes.length > 0,
        };
    });

    const duplicateHashes = [...new Set(
        enrichedJobs.flatMap(job => job.duplicateBitmapHashes)
    )];

    return res.json({
        printSessionWindowMs,
        duplicateDetected: duplicateHashes.length > 0,
        duplicateHashes,
        jobs: enrichedJobs,
    });
});

const waitForQueueDrain = async (printer, timeoutMs = 20000) => {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
        const queue = await runCommand('/usr/bin/lpstat', ['-o', printer]);
        if (!queue.ok || queue.stdout.trim() === '') {
            return true;
        }

        await new Promise(resolve => setTimeout(resolve, 200));
    }

    return false;
};

app.post('/api/print/raw', async (req, res) => {
    const printer = String(req.query.printer || LABEL_PRINTER_NAME).trim();
    const waitForPrint = req.query.wait === '1' || req.query.wait === 'true';
    const allowedPrinters = allowedPrinterNames();

    if (!allowedPrinters.has(printer)) {
        return res.status(400).json({error: 'Недопустимый принтер'});
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({error: 'Пустые данные печати'});
    }

    const reach = await checkPrinterReachable(printer);
    if (!reach.reachable) {
        return res.status(503).json({
            error: 'Принтер недоступен по сети. Задание можно отправить через роутер.',
            unreachable: true,
            printer,
            device: reach.uri,
        });
    }

    const spoolPath = path.join(
        os.tmpdir(),
        `print-${Date.now()}-${process.pid}-${Math.random().toString(16).slice(2)}.raw`
    );

    try {
        await writeFile(spoolPath, req.body);
    } catch (error) {
        return res.status(500).json({error: error.message});
    }

    const bitmaps = bitmapDiagnostics(req.body).map((bitmap, index) => ({
        index: index + 1,
        bytes: bitmap.bytes,
        hash: bitmap.hash,
    }));
    const diagnostics = {
        at: new Date().toISOString(),
        printer,
        bytes: req.body.length,
        rawHash: createHash('sha256').update(req.body).digest('hex').slice(0, 12),
        bitmapCount: bitmaps.length,
        bitmaps,
    };
    lastPrintJobs.unshift(diagnostics);
    lastPrintJobs.splice(10);
    console.log('raw print', diagnostics);

    const lp = spawn('/usr/bin/lp', ['-d', printer, '-o', 'raw', spoolPath], {
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    lp.stdout.on('data', chunk => {
        stdout += chunk.toString();
    });
    lp.stderr.on('data', chunk => {
        stderr += chunk.toString();
    });
    lp.on('error', error => {
        rm(spoolPath, {force: true}).catch(() => {});
        return res.status(500).json({error: error.message});
    });
    lp.on('close', async code => {
        rm(spoolPath, {force: true}).catch(() => {});
        if (code !== 0) {
            return res.status(500).json({error: stderr || `lp завершился с кодом ${code}`});
        }

        const drained = waitForPrint ? await waitForQueueDrain(printer) : true;

        return res.json({
            ok: true,
            printer,
            bytes: req.body.length,
            rawHash: diagnostics.rawHash,
            bitmaps,
            waited: waitForPrint,
            drained,
            output: stdout.trim(),
        });
    });
});

// Ваш код обработки запросов
app.post('/api/wb/upload-task', async (req, res) => {
    if (!WB_API_TOKEN) {
        return res.status(500).json({error: 'WB_API_TOKEN не задан'});
    }
    const {nmID, price, discount} = req.body || {};
    if (!nmID || price === undefined || discount === undefined) {
        return res.status(400).json({error: 'Поля nmID, price, discount обязательны'});
    }
    try {
        const response = await axios.post(
            WB_API_URL,
            {data: [{nmID: Number(nmID), price: Number(price), discount: Number(discount)}]},
            {headers: {Authorization: WB_API_TOKEN}}
        );
        return res.status(response.status).json(response.data);
    } catch (error) {
        const status = error.response?.status || 500;
        const message = error.response?.data || error.message;
        return res.status(status).json({error: message});
    }
});

app.listen(port, () => {
    console.log(`Сервер запущен на порту ${[port]}`);
});
