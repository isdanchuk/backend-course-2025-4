// main.js
const fs = require('fs');
const http = require('http');
const { program } = require('commander');
const { XMLBuilder } = require('fast-xml-parser');
const path = require('path');

// Налаштування Commander
program
  .requiredOption('-i, --input <path>', 'Path to input JSON file')
  .requiredOption('-h, --host <host>', 'Server host')
  .requiredOption('-p, --port <port>', 'Server port');

program.parse(process.argv);

const options = program.opts();
const inputPath = options.input;
const host = options.host;
const port = Number(options.port);

// Додаткова перевірка обовʼязкових параметрів (на випадок, якщо хтось змінить .requiredOption)
if (!inputPath || !host || !port) {
  console.error('Missing required command line options (-i, -h, -p)');
  process.exit(1);
}

// Перевірка наявності файлу
if (!fs.existsSync(inputPath)) {
  console.error('Cannot find input file');
  process.exit(1);
}

// Створення XML builder
const xmlBuilder = new XMLBuilder({
  ignoreAttributes: false,
  format: true, // щоб XML був читабельним
});

//Обробка кожного HTTP-запиту
const server = http.createServer(async (req, res) => {
  try {
    // Парсимо URL і query-параметри
    const requestUrl = new URL(req.url, `http://${host}:${port}`);
    const searchParams = requestUrl.searchParams;

    const includeDate = searchParams.get('date') === 'true';
    const airtimeMinParam = searchParams.get('airtime_min');

    let airtimeMin = null;
    if (airtimeMinParam !== null) {
      airtimeMin = Number(airtimeMinParam);
      if (Number.isNaN(airtimeMin)) {
        airtimeMin = null;
      }
    }

    //  Читання JSON-файлу (асинхронно)
    // Читання NDJSON (кожен рядок — окремий JSON)
// НЕ використовуємо JSON.parse(file) — бо це не масив!
const fileContent = await fs.promises.readFile(inputPath, 'utf8');

let flights;
try {
  flights = fileContent
    .trim()                   // забираємо зайві переносити
    .split('\n')              // кожен рядок
    .map(line => JSON.parse(line));  // парсимо об’єкт
} catch (err) {
  console.error('Invalid NDJSON format:', err.message);
  res.statusCode = 500;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Internal server error: invalid JSON (NDJSON issue)');
  return;
}

    if (!Array.isArray(flights)) {
      console.error('JSON root is not an array');
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal server error: JSON root is not an array');
      return;
    }

    //  Фільтрація за airtime_min
    let filteredFlights = flights;

    if (airtimeMin !== null) {
      filteredFlights = flights.filter((flight) => {
        const airTimeNumber = Number(flight.AIR_TIME);
        return !Number.isNaN(airTimeNumber) && airTimeNumber > airtimeMin;
      });
    }

    // Формування даних для XML
    const xmlFlights = filteredFlights.map((flight) => {
      const item = {};

      // Якщо ?date=true – додаємо дату
      if (includeDate) {
        item.date = flight.FL_DATE;
      }

      // AIR_TIME та DISTANCE – завжди включаємо в результат,
      // щоб бути корисними незалежно від параметрів
      item.air_time = flight.AIR_TIME;
      item.distance = flight.DISTANCE;

      return item;
    });

    const xmlObject = {
      flights: {
        flight: xmlFlights,
      },
    };

    const xmlString = xmlBuilder.build(xmlObject);

    //  Запис XML у файл (writeFile)
    // Це більше для виконання вимоги "readFile та writeFile" в лабораторній
    const outputFileName = path.join(__dirname, 'last-response.xml');
    fs.promises
      .writeFile(outputFileName, xmlString, 'utf8')
      .catch((err) => {
        console.error('Error writing XML to file:', err.message);
      });

    // Відповідь клієнту
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.end(xmlString);
  } catch (err) {
    // Спеціальна обробка помилки "файл не знайдено"
    if (err.code === 'ENOENT') {
      console.error('Cannot find input file');
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal server error: input file not found');
      process.exit(1); // завершення програми
    } else {
      console.error('Unexpected error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal server error');
    }
  }
});

//  Запуск сервера
server.listen(port, host, () => {
  console.log(`Server is running at http://${host}:${port}/`);
});






// Просто всі записи (без фільтрації й без дати):
// http://localhost:3000/
//
// Фільтрувати за AIR_TIME > 300 без дати:
// http://localhost:3000/?airtime_min=300
//
// Фільтрувати за AIR_TIME > 300 і показувати дату:
// http://localhost:3000/?airtime_min=300&date=true
