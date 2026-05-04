const express = require('express');
const fs = require('fs');
const path = require('path');
const hbs = require('hbs');
const MySQL = require('./utilsMySQL');

const app = express();
const port = 3000;

// Detectar si estem al Proxmox (si és pm2)
const isProxmox = !!process.env.PM2_HOME;

// Iniciar connexió MySQL
const db = new MySQL();
if (!isProxmox) {
  db.init({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: 'aitor_bbdd',
    database: 'sakila' 
  });
} else {
  db.init({
    host: '127.0.0.1',
    port: 3306,
    user: 'super',
    password: '1234',
    database: 'sakila' 
  });
}

// Static files
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));

// Disable cache
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

// Handlebars
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'hbs');

// Registrar "Helpers .hbs"
hbs.registerHelper('eq', (a, b) => a == b);
hbs.registerHelper('gt', (a, b) => a > b);

// Partials de Handlebars
hbs.registerPartials(path.join(__dirname, 'views', 'partials'));

// --- RUTAS ---

// A) Ruta / (pàgina principal)
app.get('/', async (req, res) => {
  try {
    const moviesRows = await db.query(`
      SELECT f.film_id, f.title, f.release_year, 
             GROUP_CONCAT(CONCAT(a.first_name, ' ', a.last_name) SEPARATOR ', ') as actors
      FROM film f
      LEFT JOIN film_actor fa ON f.film_id = fa.film_id
      LEFT JOIN actor a ON fa.actor_id = a.actor_id
      GROUP BY f.film_id, f.title, f.release_year
      ORDER BY f.film_id LIMIT 5
    `);
    
    const categoriesRows = await db.query(`
      SELECT category_id, name FROM category ORDER BY category_id LIMIT 5
    `);

    const moviesJson = db.table_to_json(moviesRows, { film_id: 'number', title: 'string', release_year: 'string', actors: 'string' });
    const categoriesJson = db.table_to_json(categoriesRows, { category_id: 'number', name: 'string' });
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('index', { movies: moviesJson, categories: categoriesJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// B) Ruta /movies
app.get('/movies', async (req, res) => {
  try {
    const moviesRows = await db.query(`
      SELECT f.film_id, f.title, f.release_year, f.description,
             GROUP_CONCAT(CONCAT(a.first_name, ' ', a.last_name) SEPARATOR ', ') as actors
      FROM film f
      LEFT JOIN film_actor fa ON f.film_id = fa.film_id
      LEFT JOIN actor a ON fa.actor_id = a.actor_id
      GROUP BY f.film_id, f.title, f.release_year, f.description
      ORDER BY f.film_id LIMIT 15
    `);

    const moviesJson = db.table_to_json(moviesRows, { film_id: 'number', title: 'string', release_year: 'string', description: 'string', actors: 'string' });
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('movies', { movies: moviesJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// C) Ruta /customers
app.get('/customers', async (req, res) => {
  try {
    // Usamos SUBSTRING_INDEX para coger solo los 5 primeros alquileres separados por un delimitador
    const customersRows = await db.query(`
      SELECT c.customer_id, c.first_name, c.last_name,
             SUBSTRING_INDEX(GROUP_CONCAT(f.title ORDER BY r.rental_date ASC SEPARATOR ' | '), ' | ', 5) as rentals
      FROM customer c
      LEFT JOIN rental r ON c.customer_id = r.customer_id
      LEFT JOIN inventory i ON r.inventory_id = i.inventory_id
      LEFT JOIN film f ON i.film_id = f.film_id
      GROUP BY c.customer_id, c.first_name, c.last_name
      ORDER BY c.customer_id LIMIT 25
    `);

    const customersJson = db.table_to_json(customersRows, { customer_id: 'number', first_name: 'string', last_name: 'string', rentals: 'string' });
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('customers', { customers: customersJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// D) Ruta /movie/:id (detall d'una pel·lícula)
app.get('/movie/:id', async (req, res) => {
  try {
    const movieRows = await db.query(`
      SELECT f.film_id, f.title, f.description, f.release_year, f.language_id,
             f.length, f.rating, l.name AS language_name
      FROM film f
      LEFT JOIN language l ON f.language_id = l.language_id
      WHERE f.film_id = ?
    `, [req.params.id]);

    if (movieRows.length === 0) {
      return res.status(404).send('Pel·lícula no trobada');
    }

    const movieJson = db.table_to_json(movieRows, {
      film_id: 'number', title: 'string', description: 'string',
      release_year: 'string', language_id: 'number', length: 'number',
      rating: 'string', language_name: 'string'
    })[0];
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('movie', { movie: movieJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// E) Ruta /movieAdd (formulari per afegir pel·lícula)
app.get('/movieAdd', async (req, res) => {
  try {
    const languagesRows = await db.query(`SELECT language_id, name FROM language ORDER BY language_id`);
    const languagesJson = db.table_to_json(languagesRows, { language_id: 'number', name: 'string' });
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('movieAdd', { languages: languagesJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// F) Ruta /movieEdit/:id (formulari per editar pel·lícula)
app.get('/movieEdit/:id', async (req, res) => {
  try {
    const movieRows = await db.query(`
      SELECT film_id, title, description, release_year, language_id
      FROM film WHERE film_id = ?
    `, [req.params.id]);

    if (movieRows.length === 0) {
      return res.status(404).send('Pel·lícula no trobada');
    }

    const languagesRows = await db.query(`SELECT language_id, name FROM language ORDER BY language_id`);

    const movieJson = db.table_to_json(movieRows, {
      film_id: 'number', title: 'string', description: 'string',
      release_year: 'string', language_id: 'number'
    })[0];
    const languagesJson = db.table_to_json(languagesRows, { language_id: 'number', name: 'string' });
    const commonData = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'common.json'), 'utf8'));

    res.render('movieEdit', { movie: movieJson, languages: languagesJson, common: commonData });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error consultant la base de dades');
  }
});

// --- POST ---

// G) Afegir pel·lícula
app.post('/afegirPeli', async (req, res) => {
  try {
    const { title, description, release_year, language_id } = req.body;
    const year = (release_year && release_year.trim() !== '') ? Number(release_year) : null;
    const desc = (description && description.trim() !== '') ? description : null;

    const result = await db.query(
      `INSERT INTO film (title, description, release_year, language_id) VALUES (?, ?, ?, ?)`,
      [title, desc, year, Number(language_id)]
    );

    res.redirect('/movie/' + result.insertId);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error afegint la pel·lícula');
  }
});

// H) Editar pel·lícula
app.post('/editarPeli', async (req, res) => {
  try {
    const { film_id, title, description, release_year, language_id } = req.body;
    const year = (release_year && release_year.trim() !== '') ? Number(release_year) : null;
    const desc = (description && description.trim() !== '') ? description : null;

    await db.query(
      `UPDATE film SET title = ?, description = ?, release_year = ?, language_id = ? WHERE film_id = ?`,
      [title, desc, year, Number(language_id), Number(film_id)]
    );

    res.redirect('/movie/' + film_id);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error editant la pel·lícula');
  }
});

// I) Esborrar pel·lícula
// Esborrat pràctic: s'eliminen primer les relacions a film_actor i film_category
// (que el propi enunciat diu d'ignorar al crear). Si la pel·lícula té 'inventory',
// no es pot esborrar.
app.post('/esborrarPeli', async (req, res) => {
  try {
    const film_id = Number(req.body.film_id);

    const inv = await db.query(`SELECT COUNT(*) AS cnt FROM inventory WHERE film_id = ?`, [film_id]);
    if (inv[0].cnt > 0) {
      return res.status(400).send('No es pot esborrar: la pel·lícula té inventari associat.');
    }

    await db.query(`DELETE FROM film_actor WHERE film_id = ?`, [film_id]);
    await db.query(`DELETE FROM film_category WHERE film_id = ?`, [film_id]);
    await db.query(`DELETE FROM film WHERE film_id = ?`, [film_id]);

    res.redirect('/movies');
  } catch (err) {
    console.error(err);
    res.status(500).send('Error esborrant la pel·lícula');
  }
});

// Start server
const httpServer = app.listen(port, () => {
  console.log(`http://localhost:${port}`);
  console.log(`http://localhost:${port}/movies`);
  console.log(`http://localhost:${port}/customers`);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  await db.end();
  httpServer.close();
  process.exit(0);
});