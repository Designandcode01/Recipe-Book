import Database, { type Database as DatabaseType, type RunResult } from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// --- Interfaces ---

export interface Recipe {
  id: number;
  title: string;
  ingredients: string;
  instructions: string;
  category: string;
  favorite: number;
  image_path: string | null;
  rating: number;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  created_at: string;
  updated_at: string;
}

export interface NutritionInfo {
  calories?: string | number | null;
  protein?: string | number | null;
  carbs?: string | number | null;
  fat?: string | number | null;
}

export interface PaginatedResult {
  recipes: Recipe[];
  total: number;
  page: number;
  totalPages: number;
  perPage: number;
}

export interface BulkCreateResult {
  imported: number;
  errors: string[];
}

export interface MealPlanEntry {
  id: number;
  recipe_id: number;
  date: string;
  meal_slot: string;
  title: string;
  image_path: string | null;
}

export interface MealPlanRow {
  id: number;
  date: string;
  meal_slot: string;
  recipe_id: number;
  title: string;
  image_path: string | null;
}

export interface WeekPlan {
  [date: string]: {
    [mealSlot: string]: {
      id: number;
      recipe_id: number;
      title: string;
      image_path: string | null;
    };
  };
}

export interface DailyCalories {
  [date: string]: number;
}

export interface SimpleRecipe {
  id: number;
  title: string;
  category: string;
}

export interface CopyWeekResult {
  copied: number;
}

export interface ImportWeekPlanResult {
  imported: number;
  errors: string[];
}

export interface ExportEntry {
  date: string;
  meal_slot: string;
  recipe_id: number;
  title: string;
  category: string;
  image_path: string | null;
}

export interface ImportEntry {
  recipe_id: number | string;
  date: string;
  meal_slot: string;
}

export interface RecipeIngredient {
  id: number;
  title: string;
  ingredients: string;
  category: string;
}

export interface MealPlanAddResult {
  id: number | bigint;
}

export interface ToggleFavoriteResult {
  favorite: number;
}

export interface SetRatingResult {
  rating: number;
}

interface RowCountResult {
  total: number;
}

// --- Database Setup ---

// Use cwd() so it works from both project root (dev) and dist/ (production)
let dbPath = path.join(__dirname, 'recipes.db');
// When compiled to dist/, __dirname is dist/ - check if db exists there
if (!fs.existsSync(dbPath)) {
  // Try project root (one level up from dist/)
  dbPath = path.join(__dirname, '..', 'recipes.db');
}
const db: DatabaseType = new Database(dbPath);

db.pragma('journal_mode = WAL');

db.exec(`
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
const tableInfo: Array<{ name: string }> = db.prepare("PRAGMA table_info('recipes')").all() as Array<{ name: string }>;
const hasCategory = tableInfo.some(col => col.name === 'category');
if (!hasCategory) {
  db.exec("ALTER TABLE recipes ADD COLUMN category TEXT DEFAULT 'Other'");
}
const hasFavorite = tableInfo.some(col => col.name === 'favorite');
if (!hasFavorite) {
  db.exec("ALTER TABLE recipes ADD COLUMN favorite INTEGER DEFAULT 0");
}
const hasImagePath = tableInfo.some(col => col.name === 'image_path');
if (!hasImagePath) {
  db.exec("ALTER TABLE recipes ADD COLUMN image_path TEXT");
}
const hasRating = tableInfo.some(col => col.name === 'rating');
if (!hasRating) {
  db.exec("ALTER TABLE recipes ADD COLUMN rating INTEGER DEFAULT 0");
}

const hasCalories = tableInfo.some(col => col.name === 'calories');
if (!hasCalories) {
  db.exec("ALTER TABLE recipes ADD COLUMN calories INTEGER DEFAULT NULL");
}
const hasProtein = tableInfo.some(col => col.name === 'protein');
if (!hasProtein) {
  db.exec("ALTER TABLE recipes ADD COLUMN protein REAL DEFAULT NULL");
}
const hasCarbs = tableInfo.some(col => col.name === 'carbs');
if (!hasCarbs) {
  db.exec("ALTER TABLE recipes ADD COLUMN carbs REAL DEFAULT NULL");
}
const hasFat = tableInfo.some(col => col.name === 'fat');
if (!hasFat) {
  db.exec("ALTER TABLE recipes ADD COLUMN fat REAL DEFAULT NULL");
}

// Ensure default values for any NULLs
db.exec("UPDATE recipes SET category = 'Other' WHERE category IS NULL");
db.exec("UPDATE recipes SET favorite = 0 WHERE favorite IS NULL");
db.exec("UPDATE recipes SET rating = 0 WHERE rating IS NULL");

db.pragma('foreign_keys = ON');

// Meal planner table
db.exec(`
  CREATE TABLE IF NOT EXISTS meal_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    meal_slot TEXT NOT NULL CHECK(meal_slot IN ('breakfast', 'lunch', 'dinner', 'snacks')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(recipe_id, date, meal_slot),
    FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
  )
`);

const CATEGORIES: string[] = ['Breakfast', 'Lunch', 'Dinner', 'Dessert', 'Snacks', 'Other'];

const PER_PAGE: number = 12;

function buildFilterConditions(
  category: string,
  search: string,
  conditions: string[],
  params: (string | number)[]
): void {
  if (category && typeof category === 'string' && CATEGORIES.includes(category)) {
    conditions.push('category = ?');
    params.push(category);
  }

  if (search && typeof search === 'string' && search.trim()) {
    conditions.push('(title LIKE ? OR ingredients LIKE ?)');
    const like = '%' + search.trim() + '%';
    params.push(like, like);
  }
}

function getAllRecipes(category: string, search: string): Recipe[] {
  let sql = 'SELECT * FROM recipes';
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  buildFilterConditions(category, search, conditions, params);

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }

  sql += ' ORDER BY created_at DESC';
  return db.prepare(sql).all(...params) as Recipe[];
}

function getRecipesPaginated(
  category: string,
  search: string,
  page: string
): PaginatedResult {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  buildFilterConditions(category, search, conditions, params);

  let countSql = 'SELECT COUNT(*) as total FROM recipes';
  if (conditions.length > 0) {
    countSql += ' WHERE ' + conditions.join(' AND ');
  }
  const { total } = db.prepare(countSql).get(...params) as RowCountResult;
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));

  // Clamp page to valid range
  const currentPage = Math.max(1, Math.min(totalPages, parseInt(page) || 1));
  const offset = (currentPage - 1) * PER_PAGE;

  // Fetch current page
  let dataSql = 'SELECT * FROM recipes';
  const dataParams: (string | number)[] = [];
  const dataConditions: string[] = [];
  buildFilterConditions(category, search, dataConditions, dataParams);
  if (dataConditions.length > 0) {
    dataSql += ' WHERE ' + dataConditions.join(' AND ');
  }
  dataSql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  dataParams.push(PER_PAGE, offset);
  const recipes = db.prepare(dataSql).all(...dataParams) as Recipe[];

  return {
    recipes,
    total,
    page: currentPage,
    totalPages,
    perPage: PER_PAGE
  };
}

function getRecipeById(id: number): Recipe | undefined {
  return db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as Recipe | undefined;
}

function getAllCategories(): string[] {
  return CATEGORIES;
}

function createRecipe(
  title: string,
  ingredients: string,
  instructions: string,
  category: string,
  imagePath: string,
  rating: string | number | undefined,
  nutrition: NutritionInfo | undefined
): number | bigint {
  const ratingInt = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  const cal = nutrition && nutrition.calories !== '' && nutrition.calories != null ? Number(nutrition.calories) || 0 : null;
  const pro = nutrition && nutrition.protein !== '' && nutrition.protein != null ? Number(nutrition.protein) || 0 : null;
  const car = nutrition && nutrition.carbs !== '' && nutrition.carbs != null ? Number(nutrition.carbs) || 0 : null;
  const fat = nutrition && nutrition.fat !== '' && nutrition.fat != null ? Number(nutrition.fat) || 0 : null;
  const stmt = db.prepare(
    'INSERT INTO recipes (title, ingredients, instructions, category, image_path, rating, calories, protein, carbs, fat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const result = stmt.run(title, ingredients, instructions, category || 'Other', imagePath || null, ratingInt, cal, pro, car, fat);
  return result.lastInsertRowid;
}

function updateRecipe(
  id: number,
  title: string,
  ingredients: string,
  instructions: string,
  category: string,
  imagePath: string | null,
  rating: string | number | undefined,
  nutrition: NutritionInfo | undefined
): RunResult {
  const ratingInt = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  const cal = nutrition && nutrition.calories !== '' && nutrition.calories != null ? Number(nutrition.calories) || 0 : null;
  const pro = nutrition && nutrition.protein !== '' && nutrition.protein != null ? Number(nutrition.protein) || 0 : null;
  const car = nutrition && nutrition.carbs !== '' && nutrition.carbs != null ? Number(nutrition.carbs) || 0 : null;
  const fat = nutrition && nutrition.fat !== '' && nutrition.fat != null ? Number(nutrition.fat) || 0 : null;
  const stmt = db.prepare(
    'UPDATE recipes SET title = ?, ingredients = ?, instructions = ?, category = ?, image_path = ?, rating = ?, calories = ?, protein = ?, carbs = ?, fat = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  );
  return stmt.run(title, ingredients, instructions, category || 'Other', imagePath || null, ratingInt, cal, pro, car, fat, id);
}

function deleteRecipe(id: number): RunResult {
  return db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
}

function toggleFavorite(id: number): ToggleFavoriteResult | null {
  const info = db.prepare(
    'UPDATE recipes SET favorite = CASE WHEN favorite THEN 0 ELSE 1 END, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(id);
  if (info.changes === 0) return null;
  const recipe = getRecipeById(id);
  return { favorite: recipe!.favorite };
}

function setRating(id: number, rating: string | number | undefined): SetRatingResult | null {
  const ratingInt = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  const info = db.prepare(
    'UPDATE recipes SET rating = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(ratingInt, id);
  if (info.changes === 0) return null;
  return { rating: ratingInt };
}

function bulkCreateRecipes(recipesArray: Record<string, unknown>[]): BulkCreateResult {
  const insert = db.transaction((recipes: Record<string, unknown>[]) => {
    const stmt = db.prepare(
      'INSERT INTO recipes (title, ingredients, instructions, category, image_path, rating, calories, protein, carbs, fat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const results: BulkCreateResult = { imported: 0, errors: [] };

    for (const recipe of recipes) {
      const title = ((recipe.title as string) || '').trim();
      const ingredients = ((recipe.ingredients as string) || '').trim();
      const instructions = ((recipe.instructions as string) || '').trim();

      if (!title || !ingredients || !instructions) {
        results.errors.push(`Skipped "${title || 'untitled'}": title, ingredients, and instructions are required`);
        continue;
      }

      const category = recipe.category as string || 'Other';
      const imagePath = (recipe.image_path as string) || (recipe.imageUrl as string) || null;
      const rating = Math.max(0, Math.min(5, Math.round(Number(recipe.rating) || 0)));
      const cal = recipe.calories != null ? Number(recipe.calories) || 0 : null;
      const pro = recipe.protein != null ? Number(recipe.protein) || 0 : null;
      const car = recipe.carbs != null ? Number(recipe.carbs) || 0 : null;
      const fat = recipe.fat != null ? Number(recipe.fat) || 0 : null;

      stmt.run(title, ingredients, instructions, category, imagePath, rating, cal, pro, car, fat);
      results.imported++;
    }

    return results;
  });

  return insert(recipesArray);
}

// === Meal Planner Functions ===

const MEAL_SLOTS: string[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

function getWeekPlan(startDate: string, endDate: string): WeekPlan {
  const rows = db.prepare(
    `SELECT mp.id, mp.date, mp.meal_slot, mp.recipe_id, r.title, r.image_path
     FROM meal_plans mp
     JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.date >= ? AND mp.date <= ?
     ORDER BY mp.date, mp.meal_slot`
  ).all(startDate, endDate) as MealPlanRow[];

  const plan: WeekPlan = {};
  for (const row of rows) {
    if (!plan[row.date]) plan[row.date] = {};
    plan[row.date][row.meal_slot] = {
      id: row.id,
      recipe_id: row.recipe_id,
      title: row.title,
      image_path: row.image_path
    };
  }
  return plan;
}

function addToMealPlan(
  recipeId: number,
  date: string,
  mealSlot: string
): MealPlanAddResult | null {
  if (!MEAL_SLOTS.includes(mealSlot)) return null;
  const stmt = db.prepare(
    'INSERT OR REPLACE INTO meal_plans (recipe_id, date, meal_slot) VALUES (?, ?, ?)'
  );
  const info = stmt.run(recipeId, date, mealSlot);
  return { id: info.lastInsertRowid };
}

function removeFromMealPlan(id: number): boolean {
  const info = db.prepare('DELETE FROM meal_plans WHERE id = ?').run(id);
  return info.changes > 0;
}

function getMealPlansForRecipe(recipeId: number): Array<{ id: number; date: string; meal_slot: string }> {
  return db.prepare('SELECT id, date, meal_slot FROM meal_plans WHERE recipe_id = ?').all(recipeId) as Array<{ id: number; date: string; meal_slot: string }>;
}

function deleteMealPlansForRecipe(recipeId: number): void {
  db.prepare('DELETE FROM meal_plans WHERE recipe_id = ?').run(recipeId);
}

function getAllRecipesSimple(): SimpleRecipe[] {
  return db.prepare('SELECT id, title, category FROM recipes ORDER BY title ASC').all() as SimpleRecipe[];
}

function copyWeekPlan(
  sourceStartDate: string,
  sourceEndDate: string,
  targetStartDate: string
): CopyWeekResult {
  const dayOffset = (new Date(targetStartDate).getTime() - new Date(sourceStartDate).getTime()) / (1000 * 60 * 60 * 24);
  if (dayOffset === 0) return { copied: 0 };

  const entries = db.prepare(
    'SELECT recipe_id, date, meal_slot FROM meal_plans WHERE date >= ? AND date <= ?'
  ).all(sourceStartDate, sourceEndDate) as Array<{ recipe_id: number; date: string; meal_slot: string }>;

  if (entries.length === 0) return { copied: 0 };

  const insert = db.transaction((rows: Array<{ recipe_id: number; date: string; meal_slot: string }>) => {
    const stmt = db.prepare(
      'INSERT OR REPLACE INTO meal_plans (recipe_id, date, meal_slot) VALUES (?, ?, ?)'
    );
    let count = 0;
    for (const row of rows) {
      const oldDate = new Date(row.date);
      const newDate = new Date(oldDate);
      newDate.setDate(oldDate.getDate() + dayOffset);
      const newDateStr = newDate.toISOString().split('T')[0];
      stmt.run(row.recipe_id, newDateStr, row.meal_slot);
      count++;
    }
    return count;
  });

  const copied = insert(entries);
  return { copied };
}

function getDailyCalories(startDate: string, endDate: string): DailyCalories {
  const rows = db.prepare(
    `SELECT mp.date, COALESCE(SUM(r.calories), 0) as total_calories
     FROM meal_plans mp
     JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.date >= ? AND mp.date <= ?
     GROUP BY mp.date
     ORDER BY mp.date`
  ).all(startDate, endDate) as Array<{ date: string; total_calories: number }>;

  const result: DailyCalories = {};
  for (const row of rows) {
    result[row.date] = row.total_calories;
  }
  return result;
}

function exportWeekPlan(startDate: string, endDate: string): ExportEntry[] {
  return db.prepare(
    `SELECT mp.date, mp.meal_slot, r.id as recipe_id, r.title, r.category, r.image_path
     FROM meal_plans mp
     JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.date >= ? AND mp.date <= ?
     ORDER BY mp.date, mp.meal_slot`
  ).all(startDate, endDate) as ExportEntry[];
}

function importWeekPlan(entries: ImportEntry[]): ImportWeekPlanResult {
  if (!Array.isArray(entries) || entries.length === 0) return { imported: 0, errors: [] };

  const result: ImportWeekPlanResult = { imported: 0, errors: [] };
  const insert = db.transaction((rows: ImportEntry[]) => {
    const stmt = db.prepare(
      'INSERT OR REPLACE INTO meal_plans (recipe_id, date, meal_slot) VALUES (?, ?, ?)'
    );
    for (const row of rows) {
      const recipeId = parseInt(String(row.recipe_id));
      const date = row.date;
      const mealSlot = row.meal_slot;

      if (!recipeId || !date || !mealSlot) {
        result.errors.push(`Skipped entry: missing recipe_id, date, or meal_slot`);
        continue;
      }

      if (!MEAL_SLOTS.includes(mealSlot)) {
        result.errors.push(`Skipped entry: invalid meal_slot "${mealSlot}"`);
        continue;
      }

      // Verify the recipe still exists
      const recipe = db.prepare('SELECT id FROM recipes WHERE id = ?').get(recipeId);
      if (!recipe) {
        result.errors.push(`Skipped entry: recipe with id ${recipeId} not found`);
        continue;
      }

      stmt.run(recipeId, date, mealSlot);
      result.imported++;
    }
  });

  insert(entries);
  return result;
}

function getWeekRecipeIngredients(startDate: string, endDate: string): RecipeIngredient[] {
  return db.prepare(
    `SELECT DISTINCT r.id, r.title, r.ingredients, r.category
     FROM meal_plans mp
     JOIN recipes r ON mp.recipe_id = r.id
     WHERE mp.date >= ? AND mp.date <= ?
     ORDER BY r.title ASC`
  ).all(startDate, endDate) as RecipeIngredient[];
}

export {
  getAllRecipes,
  getRecipesPaginated,
  getRecipeById,
  getAllCategories,
  createRecipe,
  updateRecipe,
  deleteRecipe,
  toggleFavorite,
  setRating,
  bulkCreateRecipes,
  getWeekPlan,
  addToMealPlan,
  removeFromMealPlan,
  getMealPlansForRecipe,
  deleteMealPlansForRecipe,
  getAllRecipesSimple,
  getWeekRecipeIngredients,
  getDailyCalories,
  copyWeekPlan,
  exportWeekPlan,
  importWeekPlan,
  MEAL_SLOTS,
};
