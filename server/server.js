const express = require('express');
const axios = require('axios');
//const cors = require('cors');
const path = require('path')

const publicPath = path.join(__dirname, '../public')
const port = process.env.PORT || 3000
const WB_API_URL = 'https://discounts-prices-api.wildberries.ru/api/v2/upload/task';
const WB_API_TOKEN = process.env.WB_API_TOKEN;

const app = express();

app.use(express.static(publicPath))
app.use(express.json());


//app.use(cors()); // Разрешить все запросы CORS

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
