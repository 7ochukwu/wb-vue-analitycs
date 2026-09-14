import express from 'express';
import axios from 'axios';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

const runCommand = (command, args = []) => new Promise(resolve => {
    const child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', chunk => {
        stdout += chunk.toString();
    });
    child.stderr.on('data', chunk => {
        stderr += chunk.toString();
    });
    child.on('error', error => {
        resolve({ok: false, stdout, stderr: error.message});
    });
    child.on('close', code => {
        resolve({ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim(), code});
    });
});

const getPrinterStatus = async (printer) => {
    const state = await runCommand('/usr/bin/lpstat', ['-p', printer]);
    const queue = await runCommand('/usr/bin/lpstat', ['-o', printer]);

    return {
        name: printer,
        available: state.ok,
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

app.use(express.static(publicPath));
app.use(express.json({limit: '50mb'}));
app.use('/api/print/raw', express.raw({
    type: 'application/octet-stream',
    limit: '50mb',
}));


//app.use(cors()); // Разрешить все запросы CORS

app.get('/api/print/status', async (req, res) => {
    const labelPrinter = await getPrinterStatus(LABEL_PRINTER_NAME);
    const trbxPrinter = await getPrinterStatus(TRBX_PRINTER_NAME);

    return res.json({
        ok: labelPrinter.available,
        printers: {
            label: labelPrinter,
            trbx: trbxPrinter,
        },
    });
});

app.get('/api/print/last-jobs', (req, res) => {
    return res.json({
        jobs: lastPrintJobs,
    });
});

const resolvePrinter = (value) => {
    const printer = String(value || LABEL_PRINTER_NAME).trim();
    const allowedPrinters = new Set([LABEL_PRINTER_NAME, TRBX_PRINTER_NAME]);

    if (!allowedPrinters.has(printer)) {
        return null;
    }

    return printer;
};

const makeSpoolPath = () => path.join(
    os.tmpdir(),
    `print-${Date.now()}-${process.pid}-${Math.random().toString(16).slice(2)}.raw`
);

const joinBuffersWithDelay = (buffers, delayMs = 0) => {
    const delay = Math.max(0, Math.round(Number(delayMs) || 0));
    if (delay === 0 || buffers.length <= 1) {
        return Buffer.concat(buffers);
    }

    const delayCommand = Buffer.from(`\r\nDELAY ${delay}\r\n`, 'ascii');
    const parts = [];

    buffers.forEach((buffer, index) => {
        parts.push(buffer);
        if (index < buffers.length - 1) {
            parts.push(delayCommand);
        }
    });

    return Buffer.concat(parts);
};

const rememberDiagnostics = (printer, buffers) => {
    const documents = buffers.map((buffer, index) => {
        const bitmaps = bitmapDiagnostics(buffer).map((bitmap, bitmapIndex) => ({
            index: bitmapIndex + 1,
            bytes: bitmap.bytes,
            hash: bitmap.hash,
        }));

        return {
            index: index + 1,
            bytes: buffer.length,
            rawHash: createHash('sha256').update(buffer).digest('hex').slice(0, 12),
            bitmapCount: bitmaps.length,
            bitmaps,
        };
    });
    const diagnostics = {
        at: new Date().toISOString(),
        printer,
        bytes: buffers.reduce((sum, buffer) => sum + buffer.length, 0),
        documentCount: documents.length,
        documents,
    };

    lastPrintJobs.unshift(diagnostics);
    lastPrintJobs.splice(10);
    console.log('raw print', diagnostics);

    return diagnostics;
};

const submitSpoolFiles = (printer, spoolPaths, onDone) => {
    const lp = spawn('/usr/bin/lp', ['-d', printer, '-o', 'raw', ...spoolPaths], {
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
        Promise.all(spoolPaths.map(spoolPath => rm(spoolPath, {force: true}))).catch(() => {});
        onDone(error);
    });
    lp.on('close', code => {
        Promise.all(spoolPaths.map(spoolPath => rm(spoolPath, {force: true}))).catch(() => {});
        if (code !== 0) {
            onDone(new Error(stderr || `lp завершился с кодом ${code}`));
            return;
        }

        onDone(null, stdout.trim());
    });
};

app.post('/api/print/raw-batch', async (req, res) => {
    const printer = resolvePrinter(req.body?.printer || req.query.printer);
    if (printer === null) {
        return res.status(400).json({error: 'Недопустимый принтер'});
    }

    const jobs = Array.isArray(req.body?.jobs) ? req.body.jobs : [];
    const buffers = jobs
        .map(job => Buffer.from(String(job ?? ''), 'base64'))
        .filter(buffer => buffer.length > 0);

    if (buffers.length === 0) {
        return res.status(400).json({error: 'Пустые данные печати'});
    }

    const mode = req.body?.mode === 'concat' ? 'concat' : 'files';
    const betweenDelayMs = Math.max(0, Math.min(5000, Math.round(Number(req.body?.betweenDelayMs) || 0)));
    const spoolBuffers = mode === 'concat'
        ? [joinBuffersWithDelay(buffers, betweenDelayMs)]
        : buffers;
    const spoolPaths = spoolBuffers.map(() => makeSpoolPath());

    try {
        await Promise.all(spoolPaths.map((spoolPath, index) => writeFile(spoolPath, spoolBuffers[index])));
    } catch (error) {
        await Promise.all(spoolPaths.map(spoolPath => rm(spoolPath, {force: true}))).catch(() => {});
        return res.status(500).json({error: error.message});
    }

    const diagnostics = rememberDiagnostics(printer, buffers);
    diagnostics.mode = mode;
    diagnostics.betweenDelayMs = betweenDelayMs;
    diagnostics.submittedFileCount = spoolPaths.length;

    submitSpoolFiles(printer, spoolPaths, (error, output = '') => {
        if (error) {
            return res.status(500).json({error: error.message});
        }

        return res.json({
            ok: true,
            printer,
            bytes: diagnostics.bytes,
            documents: diagnostics.documents,
            output,
        });
    });
});

app.post('/api/print/raw', async (req, res) => {
    const printer = resolvePrinter(req.query.printer);
    if (printer === null) {
        return res.status(400).json({error: 'Недопустимый принтер'});
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({error: 'Пустые данные печати'});
    }

    const spoolPath = makeSpoolPath();

    try {
        await writeFile(spoolPath, req.body);
    } catch (error) {
        return res.status(500).json({error: error.message});
    }

    const diagnostics = rememberDiagnostics(printer, [req.body]);

    submitSpoolFiles(printer, [spoolPath], (error, output = '') => {
        if (error) {
            return res.status(500).json({error: error.message});
        }

        return res.json({
            ok: true,
            printer,
            bytes: req.body.length,
            rawHash: diagnostics.documents[0]?.rawHash ?? null,
            bitmaps: diagnostics.documents[0]?.bitmaps ?? [],
            output,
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
