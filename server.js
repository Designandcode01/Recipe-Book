const express = require('express');
const path = require('path');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Routes

// GET / — List all recipes (optional ?category= and ?search= filters)
app.get('/', (req, res) => {
  const category = req.query.category || '';
  const search = req.query.search || '';
  const recipes = db.getAllRecipes(category, search);
  const categories = db.getAllCategories();
  res.render('index', { recipes, categories, selectedCategory: category, searchTerm: search });
});

// GET /recipes/new — Show create form
app.get('/recipes/new', (req, res) => {
  const categories = db.getAllCategories();
  res.render('new', { categories });
});

// POST /recipes — Create a new recipe
app.post('/recipes', (req, res) => {
  const { title, ingredients, instructions, category } = req.body;
  if (!title || !ingredients || !instructions) {
    return res.status(400).send('All fields are required');
  }
  db.createRecipe(title.trim(), ingredients.trim(), instructions.trim(), category);
  res.redirect('/');
});

// GET /recipes/:id — View a single recipe
app.get('/recipes/:id', (req, res) => {
  const recipe = db.getRecipeById(Number(req.params.id));
  if (!recipe) return res.status(404).send('Recipe not found');
  res.render('show', { recipe });
});

// GET /recipes/:id/edit — Show edit form
app.get('/recipes/:id/edit', (req, res) => {
  const recipe = db.getRecipeById(Number(req.params.id));
  if (!recipe) return res.status(404).send('Recipe not found');
  const categories = db.getAllCategories();
  res.render('edit', { recipe, categories });
});

// POST /recipes/:id — Update a recipe
app.post('/recipes/:id', (req, res) => {
  const { title, ingredients, instructions, category } = req.body;
  if (!title || !ingredients || !instructions) {
    return res.status(400).send('All fields are required');
  }
  const result = db.updateRecipe(Number(req.params.id), title.trim(), ingredients.trim(), instructions.trim(), category);
  if (result.changes === 0) return res.status(404).send('Recipe not found');
  res.redirect(`/recipes/${req.params.id}`);
});

// POST /recipes/:id/favorite — Toggle favorite status
app.post('/recipes/:id/favorite', (req, res) => {
  const result = db.toggleFavorite(Number(req.params.id));
  if (result === null) return res.status(404).json({ error: 'Recipe not found' });
  res.json(result);
});

// POST /recipes/:id/delete — Delete a recipe
app.post('/recipes/:id/delete', (req, res) => {
  const result = db.deleteRecipe(Number(req.params.id));
  if (result.changes === 0) return res.status(404).send('Recipe not found');
  res.redirect('/');
});

// Start server
app.listen(PORT, () => {
  console.log(`Recipe Book app running at http://localhost:${PORT}`);
});
