import express from 'express';
import axios from 'axios';
import { spawn } from 'node:child_process';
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

app.use(express.static(publicPath));
app.use(express.json());
app.use('/api/print/raw', express.raw({
    type: 'application/octet-stream',
    limit: '50mb',
}));


//app.use(cors()); // Разрешить все запросы CORS

app.get('/api/print/status', (req, res) => {
    return res.json({
        ok: true,
        labelPrinter: LABEL_PRINTER_NAME,
        trbxPrinter: TRBX_PRINTER_NAME,
    });
});

app.post('/api/print/raw', (req, res) => {
    const printer = String(req.query.printer || LABEL_PRINTER_NAME).trim();
    const allowedPrinters = new Set([LABEL_PRINTER_NAME, TRBX_PRINTER_NAME]);

    if (!allowedPrinters.has(printer)) {
        return res.status(400).json({error: 'Недопустимый принтер'});
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({error: 'Пустые данные печати'});
    }

    const lp = spawn('/usr/bin/lp', ['-d', printer, '-o', 'raw'], {
        stdio: ['pipe', 'pipe', 'pipe'],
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
        return res.status(500).json({error: error.message});
    });
    lp.on('close', code => {
        if (code !== 0) {
            return res.status(500).json({error: stderr || `lp завершился с кодом ${code}`});
        }

        return res.json({
            ok: true,
            printer,
            bytes: req.body.length,
            output: stdout.trim(),
        });
    });

    lp.stdin.end(req.body);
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
