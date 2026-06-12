const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'recipes.db'));

db.pragma('journal_mode = WAL');  db.exec(`
  CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    ingredients TEXT NOT NULL,
    instructions TEXT NOT NULL,
    category TEXT DEFAULT 'Other',
    favorite INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Add category column if upgrading from older version
const tableInfo = db.prepare("PRAGMA table_info('recipes')").all();
const hasCategory = tableInfo.some(col => col.name === 'category');
if (!hasCategory) {
  db.exec("ALTER TABLE recipes ADD COLUMN category TEXT DEFAULT 'Other'");
}
const hasFavorite = tableInfo.some(col => col.name === 'favorite');
if (!hasFavorite) {
  db.exec("ALTER TABLE recipes ADD COLUMN favorite INTEGER DEFAULT 0");
}

// Ensure default values for any NULLs
db.exec("UPDATE recipes SET category = 'Other' WHERE category IS NULL");
db.exec("UPDATE recipes SET favorite = 0 WHERE favorite IS NULL");

const CATEGORIES = ['Breakfast', 'Lunch', 'Dinner', 'Dessert', 'Snacks', 'Other'];

function getAllRecipes(category, search) {
  let sql = 'SELECT * FROM recipes';
  const conditions = [];
  const params = [];

  if (category && CATEGORIES.includes(category)) {
    conditions.push('category = ?');
    params.push(category);
  }

  if (search && search.trim()) {
    conditions.push('(title LIKE ? OR ingredients LIKE ?)');
    const like = '%' + search.trim() + '%';
    params.push(like, like);
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }

  sql += ' ORDER BY created_at DESC';
  return db.prepare(sql).all(...params);
}

function getRecipeById(id) {
  return db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
}

function getAllCategories() {
  return CATEGORIES;
}

function createRecipe(title, ingredients, instructions, category) {
  const stmt = db.prepare(
    'INSERT INTO recipes (title, ingredients, instructions, category) VALUES (?, ?, ?, ?)'
  );
  const result = stmt.run(title, ingredients, instructions, category || 'Other');
  return result.lastInsertRowid;
}

function updateRecipe(id, title, ingredients, instructions, category) {
  const stmt = db.prepare(
    'UPDATE recipes SET title = ?, ingredients = ?, instructions = ?, category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  );
  return stmt.run(title, ingredients, instructions, category || 'Other', id);
}

function deleteRecipe(id) {
  return db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
}

function toggleFavorite(id) {
  const info = db.prepare(
    'UPDATE recipes SET favorite = CASE WHEN favorite THEN 0 ELSE 1 END, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(id);
  if (info.changes === 0) return null;
  const recipe = getRecipeById(id);
  return { favorite: recipe.favorite };
}

module.exports = {
  getAllRecipes,
  getRecipeById,
  getAllCategories,
  createRecipe,
  updateRecipe,
  deleteRecipe,
  toggleFavorite,
};
