const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// --- Multer Setup ---
const uploadsDir = path.join(__dirname, 'public', 'uploads', 'recipes');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, uniqueSuffix + ext);
  }
});

const fileFilter = function (req, file, cb) {
  const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only .jpg, .jpeg, .png, .gif, .webp files are allowed'));
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// --- Routes ---

// GET / — List all recipes (optional ?category=, ?search=, and ?page= filters)
app.get('/', (req, res) => {
  const category = req.query.category || '';
  const search = req.query.search || '';
  const page = req.query.page || '1';
  const result = db.getRecipesPaginated(category, search, page);
  const categories = db.getAllCategories();
  res.render('index', {
    recipes: result.recipes,
    total: result.total,
    page: result.page,
    totalPages: result.totalPages,
    categories,
    selectedCategory: category,
    searchTerm: search
  });
});

// GET /recipes/new — Show create form
app.get('/recipes/new', (req, res) => {
  const categories = db.getAllCategories();
  res.render('new', { categories });
});

// POST /recipes — Create a new recipe
app.post('/recipes', upload.single('image_file'), (req, res) => {
  const { title, ingredients, instructions, category, image_url } = req.body;
  if (!title || !ingredients || !instructions) {
    return res.status(400).send('All fields are required');
  }

  let imagePath = '';

  // Priority: file upload > image URL > none
  if (req.file) {
    imagePath = '/uploads/recipes/' + req.file.filename;
  } else if (image_url && image_url.trim()) {
    imagePath = image_url.trim();
  }

  const rating = req.body.rating;
  const nutrition = {
    calories: req.body.calories,
    protein: req.body.protein,
    carbs: req.body.carbs,
    fat: req.body.fat
  };

  db.createRecipe(title.trim(), ingredients.trim(), instructions.trim(), category, imagePath, rating, nutrition);
  res.redirect('/');
});

// POST /recipes/:id/rate — Set rating (1-5)
app.post('/recipes/:id/rate', (req, res) => {
  const result = db.setRating(Number(req.params.id), req.body.rating);
  if (result === null) return res.status(404).json({ error: 'Recipe not found' });
  res.json(result);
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
app.post('/recipes/:id', upload.single('image_file'), (req, res) => {
  const { title, ingredients, instructions, category, image_url, remove_image } = req.body;
  if (!title || !ingredients || !instructions) {
    return res.status(400).send('All fields are required');
  }

  const recipe = db.getRecipeById(Number(req.params.id));
  if (!recipe) return res.status(404).send('Recipe not found');

  let imagePath = recipe.image_path;

  // Remove current image if checkbox checked
  if (remove_image) {
    if (recipe.image_path && !recipe.image_path.startsWith('http')) {
      const filePath = path.join(__dirname, 'public', recipe.image_path);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    imagePath = '';
  }

  // Priority: file upload > image URL > keep existing (unless removed)
  if (req.file) {
    // Delete old uploaded file if it exists
    if (recipe.image_path && !recipe.image_path.startsWith('http')) {
      const oldPath = path.join(__dirname, 'public', recipe.image_path);
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }
    imagePath = '/uploads/recipes/' + req.file.filename;
  } else if (image_url && image_url.trim() && !remove_image) {
    imagePath = image_url.trim();
  } else if (remove_image) {
    // Already handled above
  }

  const rating = req.body.rating;
  const nutrition = {
    calories: req.body.calories,
    protein: req.body.protein,
    carbs: req.body.carbs,
    fat: req.body.fat
  };

  db.updateRecipe(Number(req.params.id), title.trim(), ingredients.trim(), instructions.trim(), category, imagePath, rating, nutrition);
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
  const recipe = db.getRecipeById(Number(req.params.id));
  if (!recipe) return res.status(404).send('Recipe not found');

  // Delete associated uploaded image file
  if (recipe.image_path && !recipe.image_path.startsWith('http')) {
    const filePath = path.join(__dirname, 'public', recipe.image_path);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  // Clean up meal plan entries for this recipe
  db.deleteMealPlansForRecipe(Number(req.params.id));

  const result = db.deleteRecipe(Number(req.params.id));
  if (result.changes === 0) return res.status(404).send('Recipe not found');
  res.redirect('/');
});

// --- Import multer config (JSON files only) ---
const importUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.json') {
      cb(null, true);
    } else {
      cb(new Error('Only .json files are allowed for import'));
    }
  },
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

// --- Export Routes ---

// GET /export — Export recipes as JSON download
app.get('/export', (req, res) => {
  const category = req.query.category || '';
  const search = req.query.search || '';
  const recipes = db.getAllRecipes(category, search);

  // Sanitize export data (exclude internal fields like timestamps, include friendly fields)
  const exportData = recipes.map(r => ({
    title: r.title,
    ingredients: r.ingredients,
    instructions: r.instructions,
    category: r.category,
    rating: r.rating,
    favorite: !!r.favorite,
    image_path: r.image_path || '',
    calories: r.calories || null,
    protein: r.protein || null,
    carbs: r.carbs || null,
    fat: r.fat || null
  }));

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="recipes-export.json"');
  res.json(exportData);
});

// GET /import — Show import form
app.get('/import', (req, res) => {
  res.render('import', { result: null });
});

// POST /import — Process JSON import file
app.post('/import', importUpload.single('import_file'), (req, res) => {
  if (!req.file) {
    return res.status(400).send('No file uploaded');
  }

  let recipesArray;
  try {
    const raw = req.file.buffer.toString('utf-8');
    recipesArray = JSON.parse(raw);

    // Normalize to array if single object
    if (!Array.isArray(recipesArray)) {
      recipesArray = [recipesArray];
    }
  } catch (err) {
    return res.status(400).send('Invalid JSON file: ' + err.message);
  }

  if (recipesArray.length === 0) {
    return res.status(400).send('JSON file contains no recipes');
  }

  const result = db.bulkCreateRecipes(recipesArray);
  res.render('import', { result });
});

// --- Meal Planner Routes ---

// GET /meal-planner — View weekly meal plan
app.get('/meal-planner', (req, res) => {
  const weekOffset = parseInt(req.query.week) || 0;

  // Get Monday of the current week, offset by weekOffset
  const today = new Date();
  const dayOfWeek = today.getDay(); // 0=Sun, 1=Mon, ...
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset + weekOffset * 7);

  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push({
      date: d.toISOString().split('T')[0],
      label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      dayName: d.toLocaleDateString('en-US', { weekday: 'long' })
    });
  }

  const endDate = days[6].date;
  const startDate = days[0].date;
  const plan = db.getWeekPlan(startDate, endDate);
  const recipes = db.getAllRecipesSimple();
  const mealSlots = db.MEAL_SLOTS;
  const dailyCalories = db.getDailyCalories(startDate, endDate);

  // Build week label
  const weekLabel = days[0].label + ' — ' + days[6].label;

  res.render('meal-planner', {
    days,
    plan,
    recipes,
    mealSlots,
    weekLabel,
    weekOffset,
    dailyCalories
  });
});

// POST /meal-planner/add — Add recipe to a slot
app.post('/meal-planner/add', (req, res) => {
  const recipeId = parseInt(req.body.recipe_id);
  const date = req.body.date;
  const mealSlot = req.body.meal_slot;

  if (!recipeId || !date || !mealSlot) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const result = db.addToMealPlan(recipeId, date, mealSlot);
  if (!result) {
    return res.status(400).json({ error: 'Could not add to plan' });
  }

  res.json({ success: true, id: result.id });
});

// POST /meal-planner/remove — Remove recipe from a slot
app.post('/meal-planner/remove', (req, res) => {
  const id = parseInt(req.body.id);
  if (!id) return res.status(400).json({ error: 'Missing id' });

  const removed = db.removeFromMealPlan(id);
  if (!removed) return res.status(404).json({ error: 'Entry not found' });

  res.json({ success: true });
});

// GET /meal-planner/export — Export this week's meal plan as JSON download
app.get('/meal-planner/export', (req, res) => {
  const weekOffset = parseInt(req.query.week) || 0;

  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset + weekOffset * 7);

  const startDate = monday.toISOString().split('T')[0];
  const endDateObj = new Date(monday);
  endDateObj.setDate(monday.getDate() + 6);
  const endDate = endDateObj.toISOString().split('T')[0];

  const entries = db.exportWeekPlan(startDate, endDate);

  const exportData = {
    version: 1,
    exported_at: new Date().toISOString(),
    week_start: startDate,
    week_end: endDate,
    week_offset: weekOffset,
    entries
  };

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="meal-plan-week-${startDate}.json"`);
  res.json(exportData);
});

// Configure multer for JSON import (reuse existing memory storage approach)
const mealPlanImportUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.json') {
      cb(null, true);
    } else {
      cb(new Error('Only .json files are allowed'));
    }
  },
  limits: { fileSize: 10 * 1024 * 1024 }
});

// POST /meal-planner/import — Import meal plan from JSON file
app.post('/meal-planner/import', mealPlanImportUpload.single('import_file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  let importData;
  try {
    const raw = req.file.buffer.toString('utf-8');
    importData = JSON.parse(raw);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid JSON file: ' + err.message });
  }

  // Support both the full export format and a simple array of entries
  let entries;
  if (Array.isArray(importData)) {
    entries = importData;
  } else if (importData.entries && Array.isArray(importData.entries)) {
    entries = importData.entries;
  } else {
    return res.status(400).json({ error: 'JSON must be an array of entries or an object with an "entries" array' });
  }

  if (entries.length === 0) {
    return res.status(400).json({ error: 'No entries found in the file' });
  }

  const result = db.importWeekPlan(entries);
  res.json({ success: true, imported: result.imported, errors: result.errors });
});

// POST /meal-planner/copy — Copy this week's plan to another week
app.post('/meal-planner/copy', (req, res) => {
  const sourceWeekOffset = parseInt(req.body.source_week) || 0;
  const targetWeekOffset = parseInt(req.body.target_week) || 0;

  if (sourceWeekOffset === targetWeekOffset) {
    return res.status(400).json({ error: 'Source and target weeks must be different' });
  }

  // Calculate source week dates
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const sourceMonday = new Date(today);
  sourceMonday.setDate(today.getDate() + mondayOffset + sourceWeekOffset * 7);
  const sourceStart = sourceMonday.toISOString().split('T')[0];
  const sourceEndDate = new Date(sourceMonday);
  sourceEndDate.setDate(sourceMonday.getDate() + 6);
  const sourceEnd = sourceEndDate.toISOString().split('T')[0];

  const targetMonday = new Date(today);
  targetMonday.setDate(today.getDate() + mondayOffset + targetWeekOffset * 7);
  const targetStart = targetMonday.toISOString().split('T')[0];

  const result = db.copyWeekPlan(sourceStart, sourceEnd, targetStart);
  res.json({ success: true, copied: result.copied });
});

// GET /meal-planner/shopping-list — Generate shopping list from the week's plan
app.get('/meal-planner/shopping-list', (req, res) => {
  const weekOffset = parseInt(req.query.week) || 0;

  // Calculate week dates (same logic as meal planner)
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset + weekOffset * 7);

  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(d.toISOString().split('T')[0]);
  }
  const startDate = days[0];
  const endDate = days[6];

  const weekLabel = days[0] + ' — ' + days[6];

  // Get all recipes in the plan with their ingredients
  const recipes = db.getWeekRecipeIngredients(startDate, endDate);

  // Get the plan structure for grouping
  const plan = db.getWeekPlan(startDate, endDate);

  // Build an ingredient list from all planned recipes
  const ingredientMap = {}; // normalized text -> { texts: [original], recipes: Set }
  const recipeIngredientMap = {}; // recipe_id -> [ingredient objects]

  for (const recipe of recipes) {
    const lines = recipe.ingredients.split('\n').map(l => l.trim()).filter(l => l);
    const recipeIngredients = [];

    for (const line of lines) {
      const normalized = line.toLowerCase().replace(/^[\d\/\s\.]+\s*(cup|cups|tbsp|tsp|tablespoon|tablespoons|teaspoon|teaspoons|oz|ounce|ounces|lb|lbs|pound|pounds|g|kg|ml|l|piece|pieces|clove|cloves|slice|slices|can|cans|package|packages|bunch|pinch|dash|to taste)?\s*/i, '').trim();

      if (!ingredientMap[normalized]) {
        ingredientMap[normalized] = {
          display: line,
          recipes: []
        };
      }
      if (!ingredientMap[normalized].recipes.find(r => r.id === recipe.id)) {
        ingredientMap[normalized].recipes.push({ id: recipe.id, title: recipe.title });
      }

      recipeIngredients.push({
        original: line,
        recipeId: recipe.id
      });
    }

    recipeIngredientMap[recipe.id] = recipeIngredients;
  }

  // Sort ingredients alphabetically
  const aggregated = Object.entries(ingredientMap)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([normalized, data]) => ({
      normalized,
      display: data.display,
      recipes: data.recipes
    }));

  res.render('shopping-list', {
    recipes,
    aggregated,
    plan,
    weekLabel,
    weekOffset,
    days
  });
});

// Multer error handling middleware
app.use(function (err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      // Determine which limit was hit based on the field name
      const isImport = req.file && req.file.fieldname === 'import_file';
      const limit = isImport ? '10MB' : '5MB';
      return res.status(400).send(`File too large. Maximum size is ${limit}.`);
    }
    return res.status(400).send('File upload error: ' + err.message);
  }
  if (err.message && (err.message.includes('Only .jpg') || err.message.includes('Only .json') || err.message.includes('Only'))) {
    return res.status(400).send(err.message);
  }
  next(err);
});
app.use(function (err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).send('File too large. Maximum size is 5MB.');
    }
    return res.status(400).send('File upload error: ' + err.message);
  }
  if (err.message && err.message.includes('Only .jpg')) {
    return res.status(400).send(err.message);
  }
  next(err);
});

// Start server
app.listen(PORT, () => {
  console.log(`Recipe Book app running at http://localhost:${PORT}`);
});
